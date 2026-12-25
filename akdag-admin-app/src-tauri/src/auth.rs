use crate::config::{SUPABASE_ANON_KEY, SUPABASE_URL};
use crate::state::{tr_lower, AdminSession, AppState};
use chrono::Utc;
use serde::Serialize;
use tauri::State;

#[derive(Debug, Clone, Serialize)]
pub struct SessionInfo {
    pub user_id: String,
    pub email: String,
    pub display_name: String,
}

fn resolve_admin_email(identifier: &str) -> Option<String> {
    let lower = tr_lower(identifier).trim().to_string();
    if lower.is_empty() || lower.len() > 200 {
        return None;
    }
    match lower.as_str() {
        "mustafaakdag" | "mustafa akdag" | "mustafa akdağ" | "mustafaakdag@akdagelektronik.com.tr" => {
            Some("mustafaakdag@akdagelektronik.com.tr".to_string())
        }
        _ => {
            let ascii = identifier.trim().to_ascii_lowercase();
            if ascii.contains('@') && ascii.contains('.') && !ascii.contains(' ') {
                Some(ascii)
            } else {
                None
            }
        }
    }
}

fn display_name_for_email(email: &str) -> String {
    if email.starts_with("mustafaakdag@") {
        "Mustafa Akdağ".to_string()
    } else if email.starts_with("ahmetakdag") {
        "Ahmet Akdağ".to_string()
    } else {
        email.split('@').next().unwrap_or("Yönetici").to_string()
    }
}

async fn verify_site_admin(state: &AppState, access_token: &str, user_id: &str) -> Result<bool, String> {
    let url = format!(
        "{}/rest/v1/site_admins?user_id=eq.{}&select=user_id",
        SUPABASE_URL, user_id
    );
    let resp = state
        .http
        .get(&url)
        .header("apikey", SUPABASE_ANON_KEY)
        .header("Authorization", format!("Bearer {}", access_token))
        .send()
        .await
        .map_err(|e| format!("Yetki kontrolü başarısız: {}", e))?;

    if !resp.status().is_success() {
        return Ok(false);
    }

    let rows: Vec<serde_json::Value> = resp.json().await.unwrap_or_default();
    Ok(!rows.is_empty())
}

#[tauri::command]
pub async fn admin_login(
    state: State<'_, AppState>,
    identifier: String,
    password: String,
) -> Result<SessionInfo, String> {
    let email = resolve_admin_email(&identifier)
        .ok_or_else(|| "Kullanıcı adı/e-posta veya şifre hatalı.".to_string())?;
    if password.is_empty() || password.len() > 200 {
        return Err("Lütfen şifrenizi giriniz.".to_string());
    }

    let url = format!("{}/auth/v1/token?grant_type=password", SUPABASE_URL);
    let resp = state
        .http
        .post(&url)
        .header("apikey", SUPABASE_ANON_KEY)
        .header("Content-Type", "application/json")
        .json(&serde_json::json!({ "email": email, "password": password }))
        .send()
        .await
        .map_err(|e| format!("Sunucuya bağlanılamadı: {}", e))?;

    if !resp.status().is_success() {
        return Err("Kullanıcı adı/e-posta veya şifre hatalı.".to_string());
    }

    let body: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Giriş yanıtı okunamadı: {}", e))?;

    let access_token = body
        .get("access_token")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Oturum anahtarı alınamadı.".to_string())?
        .to_string();
    let refresh_token = body
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Yenileme anahtarı alınamadı.".to_string())?
        .to_string();
    let expires_in = body.get("expires_in").and_then(|v| v.as_i64()).unwrap_or(3600);
    let user_id = body
        .get("user")
        .and_then(|u| u.get("id"))
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Kullanıcı kimliği alınamadı.".to_string())?
        .to_string();
    let user_email = body
        .get("user")
        .and_then(|u| u.get("email"))
        .and_then(|v| v.as_str())
        .unwrap_or(&email)
        .to_string();

    if !verify_site_admin(&state, &access_token, &user_id).await? {
        return Err("Bu hesap yönetici yetkisine sahip değildir.".to_string());
    }

    let display_name = display_name_for_email(&user_email);
    let session = AdminSession {
        access_token,
        refresh_token,
        expires_at: Utc::now().timestamp() + expires_in,
        user_id: user_id.clone(),
        email: user_email.clone(),
        display_name: display_name.clone(),
    };

    {
        let mut guard = state.session.write().await;
        *guard = Some(session.clone());
    }
    state.save_session_disk(Some(&session));

    Ok(SessionInfo {
        user_id,
        email: user_email,
        display_name,
    })
}

#[tauri::command]
pub async fn admin_restore_session(state: State<'_, AppState>) -> Result<Option<SessionInfo>, String> {
    let has_saved = { state.session.read().await.is_some() };
    if !has_saved {
        return Ok(None);
    }

    match state.ensure_valid_session().await {
        Ok(session) => {
            // Ağ varsa site_admins teyit et; yoksa önbellekteki oturumu koru
            if let Ok(is_admin) = verify_site_admin(&state, &session.access_token, &session.user_id).await {
                if !is_admin {
                    let mut guard = state.session.write().await;
                    *guard = None;
                    state.save_session_disk(None);
                    return Ok(None);
                }
            }
            Ok(Some(SessionInfo {
                user_id: session.user_id,
                email: session.email,
                display_name: session.display_name,
            }))
        }
        Err(_) => Ok(None),
    }
}

#[tauri::command]
pub async fn admin_logout(state: State<'_, AppState>) -> Result<(), String> {
    let mut guard = state.session.write().await;
    *guard = None;
    state.save_session_disk(None);
    Ok(())
}
