use crate::config::{SUPABASE_ANON_KEY, SUPABASE_URL};
use crate::state::{normalize_search, AppState};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use tauri::State;

#[derive(Debug, Clone, Deserialize)]
struct RawCariRow {
    pub sirket_kodu: String,
    pub cari_kodu: String,
    #[serde(default)]
    pub unvan: String,
    #[serde(default)]
    pub yetkili: Option<String>,
    #[serde(default)]
    pub telefon1: Option<String>,
    #[serde(default)]
    pub cep_telefonu: Option<String>,
    #[serde(default)]
    pub il: Option<String>,
    #[serde(default)]
    pub aktif_bakiye: f64,
    #[serde(default)]
    pub aktif_borc: f64,
    #[serde(default)]
    pub aktif_alacak: f64,
    #[serde(default)]
    pub vadesi_gecmis_tutar: f64,
    #[serde(default)]
    pub son_islem_tarihi: Option<String>,
    #[serde(default)]
    pub aktif_yil: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CariRow {
    pub sirket_kodu: String,
    pub cari_kodu: String,
    pub ticari_unvan: String,
    #[serde(default)]
    pub adi_soyadi: Option<String>,
    #[serde(default)]
    pub telefon: Option<String>,
    #[serde(default)]
    pub il: Option<String>,
    #[serde(default)]
    pub bakiye: f64,
    #[serde(default)]
    pub toplam_borc: f64,
    #[serde(default)]
    pub toplam_alacak: f64,
    #[serde(default)]
    pub vadesi_gecmis_tutar: f64,
    #[serde(default)]
    pub son_islem_tarihi: Option<String>,
    #[serde(default)]
    pub aktif_yil: Option<i64>,
}

impl From<RawCariRow> for CariRow {
    fn from(r: RawCariRow) -> Self {
        let telefon = r
            .cep_telefonu
            .filter(|s| !s.trim().is_empty())
            .or_else(|| r.telefon1.filter(|s| !s.trim().is_empty()));
        Self {
            sirket_kodu: r.sirket_kodu,
            cari_kodu: r.cari_kodu,
            ticari_unvan: r.unvan,
            adi_soyadi: r.yetkili,
            telefon,
            il: r.il,
            bakiye: r.aktif_bakiye,
            toplam_borc: r.aktif_borc,
            toplam_alacak: r.aktif_alacak,
            vadesi_gecmis_tutar: r.vadesi_gecmis_tutar,
            son_islem_tarihi: r.son_islem_tarihi,
            aktif_yil: r.aktif_yil,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct CariListResponse {
    pub items: Vec<CariRow>,
    pub toplam_alacak: f64,
    pub toplam_borc: f64,
    pub net_durum: f64,
    pub acik_sayisi: usize,
    pub vadesi_gecmis_sayisi: usize,
    pub total_count: usize,
    pub last_sync_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CariHareketRow {
    #[serde(default)]
    pub tarih: Option<String>,
    #[serde(default)]
    pub evrak_no: Option<String>,
    #[serde(default)]
    pub islem_turu: Option<String>,
    #[serde(default)]
    pub aciklama: Option<String>,
    #[serde(default)]
    pub odeme_kanali: Option<String>,
    #[serde(default)]
    pub borc: f64,
    #[serde(default)]
    pub alacak: f64,
    #[serde(default)]
    pub doviz_birimi: Option<String>,
    #[serde(default)]
    pub kaynak: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CariCekRow {
    #[serde(default)]
    pub evrak_no: Option<String>,
    #[serde(default, rename(serialize = "turu", deserialize = "evrak_turu"))]
    pub turu: Option<String>,
    #[serde(default)]
    pub vade_tarihi: Option<String>,
    #[serde(default)]
    pub kalan_tutar: f64,
    #[serde(default, rename(serialize = "durum", deserialize = "evrak_durumu"))]
    pub durum: Option<String>,
    #[serde(default)]
    pub acik_mi: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CariUrunRow {
    #[serde(default)]
    pub tarih: Option<String>,
    #[serde(default)]
    pub fatura_no: Option<String>,
    #[serde(default)]
    pub fatura_turu: Option<String>,
    #[serde(default)]
    pub stok_kodu: Option<String>,
    #[serde(default)]
    pub urun_adi: String,
    #[serde(default)]
    pub miktar: f64,
    #[serde(default)]
    pub birim: Option<String>,
    #[serde(default)]
    pub birim_fiyat_tl: f64,
    #[serde(default)]
    pub kdvli_toplam_tl: f64,
    #[serde(default)]
    pub birim_fiyat_doviz: f64,
    #[serde(default)]
    pub doviz_birimi: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CariDetailResponse {
    pub cari: CariRow,
    pub hareketler: Vec<CariHareketRow>,
    pub cek_senet: Vec<CariCekRow>,
    pub urunler: Vec<CariUrunRow>,
}

#[tauri::command]
pub async fn get_cari_list(
    state: State<'_, AppState>,
    sirket_kodu: String,
    filter: Option<String>,
    search: Option<String>,
) -> Result<CariListResponse, String> {
    let session = state.ensure_valid_session().await?;
    let sk = if sirket_kodu.trim().is_empty() { "22" } else { sirket_kodu.trim() };
    let sk_enc = urlencoding_simple(sk);
    let flt = filter.unwrap_or_else(|| "acik".to_string());
    let q_norm = normalize_search(&search.unwrap_or_default());

    let url = format!(
        "{}/rest/v1/cari_hesaplar?select=sirket_kodu,cari_kodu,unvan,yetkili,telefon1,cep_telefonu,il,aktif_bakiye,aktif_borc,aktif_alacak,vadesi_gecmis_tutar,son_islem_tarihi,aktif_yil&sirket_kodu=eq.{}&order=aktif_bakiye.desc",
        SUPABASE_URL, sk_enc
    );

    let mut all: Vec<CariRow> = Vec::new();
    let mut from: usize = 0;
    loop {
        let resp = state
            .http
            .get(&url)
            .header("apikey", SUPABASE_ANON_KEY)
            .header("Authorization", format!("Bearer {}", session.access_token))
            .header("Range", format!("{}-{}", from, from + 999))
            .send()
            .await
            .map_err(|e| format!("Cari listesi alınamadı: {}", e))?;

        if !resp.status().is_success() {
            let txt = resp.text().await.unwrap_or_default();
            return Err(format!("Cari hatası: {}", txt));
        }

        let batch: Vec<RawCariRow> = resp
            .json()
            .await
            .map_err(|e| format!("Cari verisi çözümlenemedi: {}", e))?;
        let n = batch.len();
        all.extend(batch.into_iter().map(CariRow::from));
        if n < 1000 {
            break;
        }
        from += 1000;
    }

    // Son senkron zamanı
    let sync_url = format!(
        "{}/rest/v1/cari_senkron_durumu?select=son_senkron_tarihi&sirket_kodu=eq.{}&limit=1",
        SUPABASE_URL, sk_enc
    );
    let last_sync_at = if let Ok(r) = state
        .http
        .get(&sync_url)
        .header("apikey", SUPABASE_ANON_KEY)
        .header("Authorization", format!("Bearer {}", session.access_token))
        .send()
        .await
    {
        r.json::<Vec<serde_json::Value>>()
            .await
            .ok()
            .and_then(|rows| {
                rows.first()
                    .and_then(|x| x.get("son_senkron_tarihi"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string())
            })
    } else {
        None
    };

    let mut toplam_alacak = 0.0;
    let mut toplam_borc = 0.0;
    let mut acik_sayisi = 0usize;
    let mut vadesi_gecmis_sayisi = 0usize;

    for c in &all {
        if c.bakiye > 0.5 {
            toplam_alacak += c.bakiye;
            acik_sayisi += 1;
        } else if c.bakiye < -0.5 {
            toplam_borc += c.bakiye.abs();
            acik_sayisi += 1;
        }
        if c.vadesi_gecmis_tutar > 0.5 {
            vadesi_gecmis_sayisi += 1;
        }
    }

    let mut filtered: Vec<CariRow> = all
        .into_iter()
        .filter(|c| match flt.as_str() {
            "acik" => c.bakiye.abs() > 0.5,
            "alacak" => c.bakiye > 0.5,
            "borc" => c.bakiye < -0.5,
            "vadesi_gecmis" => c.vadesi_gecmis_tutar > 0.5,
            _ => true,
        })
        .filter(|c| {
            if q_norm.is_empty() {
                return true;
            }
            let hay = normalize_search(&format!(
                "{} {} {} {} {}",
                c.ticari_unvan,
                c.adi_soyadi.as_deref().unwrap_or(""),
                c.cari_kodu,
                c.telefon.as_deref().unwrap_or(""),
                c.il.as_deref().unwrap_or("")
            ));
            hay.contains(&q_norm)
        })
        .collect();

    if flt == "borc" {
        filtered.sort_by(|a, b| a.bakiye.partial_cmp(&b.bakiye).unwrap_or(std::cmp::Ordering::Equal));
    }

    let total_count = filtered.len();
    filtered.truncate(120);

    Ok(CariListResponse {
        items: filtered,
        toplam_alacak,
        toplam_borc,
        net_durum: toplam_alacak - toplam_borc,
        acik_sayisi,
        vadesi_gecmis_sayisi,
        total_count,
        last_sync_at,
    })
}

#[tauri::command]
pub async fn get_cari_detail(
    state: State<'_, AppState>,
    sirket_kodu: String,
    cari_kodu: String,
) -> Result<CariDetailResponse, String> {
    let session = state.ensure_valid_session().await?;
    let sk = urlencoding_simple(&sirket_kodu);
    let ck = urlencoding_simple(&cari_kodu);

    let cari_url = format!(
        "{}/rest/v1/cari_hesaplar?select=sirket_kodu,cari_kodu,unvan,yetkili,telefon1,cep_telefonu,il,aktif_bakiye,aktif_borc,aktif_alacak,vadesi_gecmis_tutar,son_islem_tarihi,aktif_yil&sirket_kodu=eq.{}&cari_kodu=eq.{}&limit=1",
        SUPABASE_URL, sk, ck
    );
    let hr_url = format!(
        "{}/rest/v1/cari_ekstre_hareketleri?select=tarih,evrak_no,islem_turu,aciklama,odeme_kanali,borc,alacak,doviz_birimi,kaynak&sirket_kodu=eq.{}&cari_kodu=eq.{}&order=tarih.desc&limit=80",
        SUPABASE_URL, sk, ck
    );
    let cek_url = format!(
        "{}/rest/v1/cari_cek_senet?select=evrak_no,evrak_turu,vade_tarihi,kalan_tutar,evrak_durumu,acik_mi&sirket_kodu=eq.{}&cari_kodu=eq.{}&acik_mi=eq.true&order=vade_tarihi.asc&limit=30",
        SUPABASE_URL, sk, ck
    );
    let urun_url = format!(
        "{}/rest/v1/cari_fatura_kalemleri?select=tarih,fatura_no,fatura_turu,stok_kodu,urun_adi,miktar,birim,birim_fiyat_tl,kdvli_toplam_tl,birim_fiyat_doviz,doviz_birimi&sirket_kodu=eq.{}&cari_kodu=eq.{}&order=tarih.desc&limit=80",
        SUPABASE_URL, sk, ck
    );

    let (c_res, h_res, k_res, u_res) = tokio::join!(
        state
            .http
            .get(&cari_url)
            .header("apikey", SUPABASE_ANON_KEY)
            .header("Authorization", format!("Bearer {}", session.access_token))
            .send(),
        state
            .http
            .get(&hr_url)
            .header("apikey", SUPABASE_ANON_KEY)
            .header("Authorization", format!("Bearer {}", session.access_token))
            .send(),
        state
            .http
            .get(&cek_url)
            .header("apikey", SUPABASE_ANON_KEY)
            .header("Authorization", format!("Bearer {}", session.access_token))
            .send(),
        state
            .http
            .get(&urun_url)
            .header("apikey", SUPABASE_ANON_KEY)
            .header("Authorization", format!("Bearer {}", session.access_token))
            .send()
    );

    let c_resp = c_res.map_err(|e| format!("Cari okunamadı: {}", e))?;
    if !c_resp.status().is_success() {
        let txt = c_resp.text().await.unwrap_or_default();
        return Err(format!("Cari detay hatası: {}", txt));
    }
    let cari_rows: Vec<RawCariRow> = c_resp
        .json()
        .await
        .map_err(|e| format!("Cari detay çözümlenemedi: {}", e))?;
    let cari = cari_rows
        .into_iter()
        .next()
        .map(CariRow::from)
        .ok_or_else(|| "Cari kart bulunamadı.".to_string())?;

    let hareketler: Vec<CariHareketRow> = match h_res {
        Ok(r) => r.json().await.unwrap_or_default(),
        Err(_) => vec![],
    };
    let cek_senet: Vec<CariCekRow> = match k_res {
        Ok(r) => r.json().await.unwrap_or_default(),
        Err(_) => vec![],
    };
    let urunler: Vec<CariUrunRow> = match u_res {
        Ok(r) => r.json().await.unwrap_or_default(),
        Err(_) => vec![],
    };

    Ok(CariDetailResponse {
        cari,
        hareketler,
        cek_senet,
        urunler,
    })
}

pub async fn insert_cari_hareket_internal(
    state: &AppState,
    token: &str,
    sirket_kodu: &str,
    cari_kodu: &str,
    hareket_tipi: &str,
    tutar: f64,
    evrak_no: Option<&str>,
    odeme_kanali: Option<&str>,
    aciklama: Option<&str>,
) -> Result<(), String> {
    let (kod, label, is_borc, default_kanal) = match hareket_tipi {
        "nakit_tahsilat" => (3, "Nakit Tahsilat", false, "Nakit Kasa"),
        "banka_tahsilat" => (4, "Banka / Havale Tahsilatı", false, "Banka Havale"),
        "pos_tahsilat" => (6, "Kredi Kartı / POS", false, "POS"),
        "nakit_odeme" => (3, "Nakit Ödeme", true, "Nakit Kasa"),
        "banka_odeme" => (4, "Banka / Havale Ödeme", true, "Banka Havale"),
        "borc_dekontu" => (13, "Borç Dekontu", true, "Mobil POS"),
        "alacak_dekontu" => (13, "Alacak Dekontu", false, "Mobil POS"),
        _ => return Err("Geçersiz işlem türü.".to_string()),
    };

    let clean_tutar = (tutar * 100.0).round() / 100.0;
    if clean_tutar <= 0.0 {
        return Err("Tutar 0'dan büyük olmalıdır.".to_string());
    }

    let sk_enc = urlencoding_simple(sirket_kodu);
    let ck_enc = urlencoding_simple(cari_kodu);

    // Cari aktif yılı + mevcut toplamları oku
    let c_url = format!(
        "{}/rest/v1/cari_hesaplar?select=aktif_yil,aktif_borc,aktif_alacak,aktif_bakiye&sirket_kodu=eq.{}&cari_kodu=eq.{}&limit=1",
        SUPABASE_URL, sk_enc, ck_enc
    );
    let c_resp = state
        .http
        .get(&c_url)
        .header("apikey", SUPABASE_ANON_KEY)
        .header("Authorization", format!("Bearer {}", token))
        .send()
        .await
        .map_err(|e| format!("Cari okunamadı: {}", e))?;
    if !c_resp.status().is_success() {
        let txt = c_resp.text().await.unwrap_or_default();
        return Err(format!("Cari okuma hatası: {}", txt));
    }
    let c_rows: Vec<serde_json::Value> = c_resp.json().await.unwrap_or_default();

    let c_info = c_rows
        .first()
        .ok_or_else(|| "Cari kart bulunamadı.".to_string())?;
    let yil = c_info.get("aktif_yil").and_then(|v| v.as_i64()).unwrap_or(2026);
    let cur_borc = c_info.get("aktif_borc").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let cur_alacak = c_info.get("aktif_alacak").and_then(|v| v.as_f64()).unwrap_or(0.0);

    // Bir sonraki negatif kaynak_blkodu (Wolvox pozitif kayıtlarıyla asla çakışmaz!)
    let min_url = format!(
        "{}/rest/v1/cari_ekstre_hareketleri?select=kaynak_blkodu&sirket_kodu=eq.{}&yil=eq.{}&kaynak_blkodu=lt.0&order=kaynak_blkodu.asc&limit=1",
        SUPABASE_URL, sk_enc, yil
    );
    let min_rows: Vec<serde_json::Value> = state
        .http
        .get(&min_url)
        .header("apikey", SUPABASE_ANON_KEY)
        .header("Authorization", format!("Bearer {}", token))
        .send()
        .await
        .map_err(|e| format!("Evrak sırası alınamadı: {}", e))?
        .json()
        .await
        .unwrap_or_default();

    let min_id = min_rows
        .first()
        .and_then(|r| r.get("kaynak_blkodu"))
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let next_neg = min_id.min(0) - 1;
    let now_iso = Utc::now().to_rfc3339();
    let final_evrak = evrak_no
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("MOB-{}", next_neg.abs()));

    let ins_url = format!("{}/rest/v1/cari_ekstre_hareketleri", SUPABASE_URL);
    let resp = state
        .http
        .post(&ins_url)
        .header("apikey", SUPABASE_ANON_KEY)
        .header("Authorization", format!("Bearer {}", token))
        .header("Content-Type", "application/json")
        .json(&serde_json::json!({
            "sirket_kodu": sirket_kodu,
            "yil": yil,
            "kaynak_blkodu": next_neg,
            "cari_kodu": cari_kodu,
            "tarih": now_iso,
            "vade_tarihi": now_iso,
            "evrak_no": final_evrak,
            "islem_turu_kodu": kod,
            "islem_turu": label,
            "aciklama": aciklama.filter(|s| !s.trim().is_empty()).unwrap_or(label),
            "odeme_kanali": odeme_kanali.filter(|s| !s.trim().is_empty()).unwrap_or(default_kanal),
            "borc": if is_borc { clean_tutar } else { 0.0 },
            "alacak": if is_borc { 0.0 } else { clean_tutar },
            "doviz_borc": 0.0,
            "doviz_alacak": 0.0,
            "doviz_birimi": "TRY",
            "entegrasyon": "WEB_MANUEL",
            "devir_mi": false,
            "kaynak": "web_manuel"
        }))
        .send()
        .await
        .map_err(|e| format!("Hareket eklenemedi: {}", e))?;

    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("Hareket kayıt hatası: {}", txt));
    }

    // Cari özet bakiyesini güncelle
    let new_borc = cur_borc + if is_borc { clean_tutar } else { 0.0 };
    let new_alacak = cur_alacak + if is_borc { 0.0 } else { clean_tutar };
    let new_bakiye = ((new_borc - new_alacak) * 100.0).round() / 100.0;

    let upd_url = format!(
        "{}/rest/v1/cari_hesaplar?sirket_kodu=eq.{}&cari_kodu=eq.{}",
        SUPABASE_URL, sk_enc, ck_enc
    );
    let upd_resp = state
        .http
        .patch(&upd_url)
        .header("apikey", SUPABASE_ANON_KEY)
        .header("Authorization", format!("Bearer {}", token))
        .header("Content-Type", "application/json")
        .json(&serde_json::json!({
            "aktif_borc": (new_borc * 100.0).round() / 100.0,
            "aktif_alacak": (new_alacak * 100.0).round() / 100.0,
            "aktif_bakiye": new_bakiye,
            "son_islem_tarihi": now_iso,
        }))
        .send()
        .await
        .map_err(|e| format!("Cari bakiye güncellenemedi: {}", e))?;

    if !upd_resp.status().is_success() {
        let txt = upd_resp.text().await.unwrap_or_default();
        return Err(format!("Cari bakiye güncelleme hatası: {}", txt));
    }

    Ok(())
}

#[tauri::command]
pub async fn add_cari_hareket(
    state: State<'_, AppState>,
    sirket_kodu: String,
    cari_kodu: String,
    hareket_tipi: String,
    tutar: f64,
    aciklama: Option<String>,
) -> Result<(), String> {
    let session = state.ensure_valid_session().await?;
    insert_cari_hareket_internal(
        &state,
        &session.access_token,
        &sirket_kodu,
        &cari_kodu,
        &hareket_tipi,
        tutar,
        None,
        None,
        aciklama.as_deref(),
    )
    .await
}

fn urlencoding_simple(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}
