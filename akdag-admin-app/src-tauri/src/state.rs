use crate::config::{SITE_BASE_URL, SUPABASE_ANON_KEY, SUPABASE_URL};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::time::Duration;
use tokio::sync::RwLock;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminSession {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_at: i64,
    pub user_id: String,
    pub email: String,
    pub display_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Product {
    pub id: String,
    #[serde(default)]
    pub slug: Option<String>,
    #[serde(default)]
    pub ad: String,
    #[serde(default)]
    pub marka: Option<String>,
    #[serde(default)]
    pub kategori: Option<String>,
    #[serde(default)]
    pub model_kodu: Option<String>,
    #[serde(default)]
    pub barkod: Option<String>,
    #[serde(default)]
    pub raf_kodu: Option<String>,
    #[serde(default)]
    pub fotograflar: Option<Vec<String>>,
    #[serde(default)]
    pub fiyat: Option<f64>,
    #[serde(default)]
    pub bayi_fiyati: Option<f64>,
    #[serde(default)]
    pub para_birimi: Option<String>,
    #[serde(default)]
    pub bayi_para_birimi: Option<String>,
    #[serde(default)]
    pub stok_adedi: Option<i64>,
    #[serde(default)]
    pub kritik_stok: Option<i64>,
    #[serde(default)]
    pub stok_durumu: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KurData {
    #[serde(rename = "USD")]
    pub usd: f64,
    #[serde(rename = "EUR")]
    pub eur: f64,
    pub guncelleme: String,
    pub fallback: bool,
}

pub struct AppState {
    pub http: reqwest::Client,
    pub session: RwLock<Option<AdminSession>>,
    pub catalog: RwLock<Vec<Product>>,
    pub kur_cache: RwLock<Option<(KurData, i64)>>,
    pub data_dir: PathBuf,
}

impl AppState {
    pub fn new(data_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&data_dir);
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        let initial_session: Option<AdminSession> = fs::read_to_string(data_dir.join("session.json"))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok());

        let initial_catalog: Vec<Product> = fs::read_to_string(data_dir.join("catalog_cache.json"))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();

        Self {
            http,
            session: RwLock::new(initial_session),
            catalog: RwLock::new(initial_catalog),
            kur_cache: RwLock::new(None),
            data_dir,
        }
    }

    pub fn save_session_disk(&self, session: Option<&AdminSession>) {
        let path = self.data_dir.join("session.json");
        match session {
            Some(s) => {
                if let Ok(json) = serde_json::to_string(s) {
                    let _ = fs::write(path, json);
                }
            }
            None => {
                let _ = fs::remove_file(path);
            }
        }
    }

    pub fn save_catalog_disk(&self, items: &[Product]) {
        let path = self.data_dir.join("catalog_cache.json");
        if let Ok(json) = serde_json::to_string(items) {
            let _ = fs::write(path, json);
        }
    }

    /// Süresi dolmak üzereyse refresh_token ile sessizce yeniler ve geçerli access_token + user_id döner.
    pub async fn ensure_valid_session(&self) -> Result<AdminSession, String> {
        let current = {
            let guard = self.session.read().await;
            guard.clone()
        }
        .ok_or_else(|| "Oturum açık değil. Lütfen giriş yapın.".to_string())?;

        let now = Utc::now().timestamp();
        if current.expires_at > now + 90 {
            return Ok(current);
        }

        // Token yenile
        let refresh_url = format!("{}/auth/v1/token?grant_type=refresh_token", SUPABASE_URL);
        let resp = self
            .http
            .post(&refresh_url)
            .header("apikey", SUPABASE_ANON_KEY)
            .header("Content-Type", "application/json")
            .json(&serde_json::json!({ "refresh_token": current.refresh_token }))
            .send()
            .await
            .map_err(|e| format!("Oturum yenilenemedi: {}", e))?;

        if !resp.status().is_success() {
            let mut guard = self.session.write().await;
            *guard = None;
            self.save_session_disk(None);
            return Err("Oturum süresi doldu. Lütfen tekrar giriş yapın.".to_string());
        }

        let body: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Oturum yanıtı okunamadı: {}", e))?;

        let access_token = body
            .get("access_token")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "Yeni token alınamadı.".to_string())?
            .to_string();
        let refresh_token = body
            .get("refresh_token")
            .and_then(|v| v.as_str())
            .unwrap_or(&current.refresh_token)
            .to_string();
        let expires_in = body.get("expires_in").and_then(|v| v.as_i64()).unwrap_or(3600);

        let updated = AdminSession {
            access_token,
            refresh_token,
            expires_at: Utc::now().timestamp() + expires_in,
            user_id: current.user_id,
            email: current.email,
            display_name: current.display_name,
        };

        {
            let mut guard = self.session.write().await;
            *guard = Some(updated.clone());
        }
        self.save_session_disk(Some(&updated));
        Ok(updated)
    }

    /// Ana web sitesinin ürün önbelleğini arka planda yeniler (hata olsa bile işlemi bozmaz).
    pub async fn ping_revalidate(&self, token: &str) {
        let url = format!("{}/api/revalidate", SITE_BASE_URL);
        let _ = self
            .http
            .post(&url)
            .header("Authorization", format!("Bearer {}", token))
            .header("Content-Type", "application/json")
            .json(&serde_json::json!({ "path": "/" }))
            .send()
            .await;
    }
}

pub fn tr_lower(input: &str) -> String {
    input
        .chars()
        .map(|c| match c {
            'İ' => 'i',
            'I' => 'ı',
            'Ş' => 'ş',
            'Ğ' => 'ğ',
            'Ü' => 'ü',
            'Ö' => 'ö',
            'Ç' => 'ç',
            _ => c.to_ascii_lowercase(),
        })
        .collect()
}

pub fn normalize_search(input: &str) -> String {
    tr_lower(input)
        .replace('ğ', "g")
        .replace('ü', "u")
        .replace('ş', "s")
        .replace('ı', "i")
        .replace('ö', "o")
        .replace('ç', "c")
        .trim()
        .to_string()
}

pub fn normalize_code(input: &str) -> String {
    input.trim().to_ascii_uppercase()
}
