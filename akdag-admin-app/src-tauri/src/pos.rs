use crate::cari::insert_cari_hareket_internal;
use crate::catalog::apply_stock_rpc;
use crate::config::{SUPABASE_ANON_KEY, SUPABASE_URL};
use crate::state::AppState;
use chrono::{DateTime, FixedOffset, Utc};
use serde::{Deserialize, Serialize};
use tauri::State;

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct SaleItemInput {
    pub urun_id: String,
    pub ad: String,
    pub adet: i64,
    pub birim_fiyat: f64,
    #[serde(default)]
    pub barkod: Option<String>,
    #[serde(default)]
    pub marka: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct OdemeParca {
    pub tip: String, // nakit | kart_pos | havale | cari
    pub tutar: f64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PosSalePayload {
    pub kalemler: Vec<SaleItemInput>,
    pub iskonto: f64,
    pub odeme_tipi: String, // nakit | kart_pos | havale | cari | karma
    #[serde(default)]
    pub odeme_detay: Option<Vec<OdemeParca>>,
    pub nakit_alinan: Option<f64>,
    pub musteri_adi: Option<String>,
    pub musteri_telefon: Option<String>,
    pub fiyat_profili: String, // liste | bayi
    pub notlar: Option<String>,
    pub cari_sirket_kodu: Option<String>,
    pub cari_kodu: Option<String>,
    pub cari_pesinat: Option<f64>,
    pub cari_pesinat_kanali: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PosSaleResult {
    pub satis_no: String,
    pub ara_toplam: f64,
    pub iskonto: f64,
    pub toplam_tutar: f64,
    pub para_ustu: Option<f64>,
    pub odeme_tipi: String,
    pub odeme_detay: Vec<OdemeParca>,
    pub created_at: String,
    pub cari_warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SalesRow {
    pub id: String,
    pub satis_no: String,
    pub toplam_tutar: f64,
    pub odeme_tipi: String,
    #[serde(default)]
    pub odeme_detay: serde_json::Value,
    #[serde(default)]
    pub musteri_adi: Option<String>,
    pub durum: String,
    pub created_at: String,
    #[serde(default)]
    pub kalemler: serde_json::Value,
}

#[derive(Debug, Clone, Serialize)]
pub struct TodaySalesSummary {
    pub count: usize,
    pub total: f64,
    pub nakit: f64,
    pub kart_pos: f64,
    pub havale: f64,
    pub cari: f64,
    pub rows: Vec<SalesRow>,
}

fn generate_satis_no() -> String {
    let tz = FixedOffset::east_opt(3 * 3600).unwrap();
    let now = Utc::now().with_timezone(&tz);
    let date = now.format("%Y%m%d").to_string();
    let suffix = (now.timestamp_subsec_millis() * 9 + (now.timestamp() as u32 % 97)) % 9000 + 1000;
    format!("MGS-{}-{}", date, suffix)
}

#[tauri::command]
pub async fn complete_pos_sale(
    state: State<'_, AppState>,
    payload: PosSalePayload,
) -> Result<PosSaleResult, String> {
    if payload.kalemler.is_empty() {
        return Err("Sepet boş.".to_string());
    }
    let session = state.ensure_valid_session().await?;

    let ara_toplam: f64 = payload
        .kalemler
        .iter()
        .map(|k| (k.birim_fiyat * k.adet as f64).round())
        .sum();
    let iskonto = payload.iskonto.max(0.0).min(ara_toplam).round();
    let toplam_tutar = (ara_toplam - iskonto).max(0.0).round();

    // Ödeme kanallarını doğrula (tekil veya parçalı)
    let odeme_detay_vec: Vec<OdemeParca> = if payload.odeme_tipi == "karma" {
        let parts = payload.odeme_detay.clone().unwrap_or_default();
        if parts.len() < 2 {
            return Err("Parçalı ödeme için en az 2 ödeme kanalı giriniz.".to_string());
        }
        let mut clean_parts = Vec::new();
        let mut sum = 0.0;
        for p in parts {
            let t = p.tutar.round();
            if t <= 0.0 {
                return Err("Tüm ödeme kalemleri 0'dan büyük olmalıdır.".to_string());
            }
            if !matches!(p.tip.as_str(), "nakit" | "kart_pos" | "havale" | "cari") {
                return Err(format!("Geçersiz ödeme kanalı: {}", p.tip));
            }
            sum += t;
            clean_parts.push(OdemeParca {
                tip: p.tip,
                tutar: t,
            });
        }
        if (sum - toplam_tutar).abs() > 1.0 {
            return Err(format!(
                "Parçalı ödeme toplamı ({:.0} ₺) sepet toplamına ({:.0} ₺) eşit olmalıdır.",
                sum, toplam_tutar
            ));
        }
        clean_parts
    } else {
        vec![OdemeParca {
            tip: payload.odeme_tipi.clone(),
            tutar: toplam_tutar,
        }]
    };

    let nakit_pay: f64 = odeme_detay_vec
        .iter()
        .filter(|p| p.tip == "nakit")
        .map(|p| p.tutar)
        .sum();
    let para_ustu = if nakit_pay > 0.0 {
        payload
            .nakit_alinan
            .map(|alinan| (alinan - nakit_pay).max(0.0).round())
    } else {
        None
    };

    let cari_leg_amount: f64 = odeme_detay_vec
        .iter()
        .filter(|p| p.tip == "cari")
        .map(|p| p.tutar)
        .sum();
    if cari_leg_amount > 0.01
        && payload
            .cari_kodu
            .as_deref()
            .map(|s| s.trim().is_empty())
            .unwrap_or(true)
    {
        return Err("Veresiye / cari ödeme için cari hesap seçiniz.".to_string());
    }

    let satis_no = generate_satis_no();
    let mut decremented: Vec<(String, i64, i64, String)> = Vec::new();

    // 1. Atomik stok düşümü (hata olursa geri al)
    for k in &payload.kalemler {
        if k.adet <= 0 {
            continue;
        }
        match apply_stock_rpc(
            &state,
            &session.access_token,
            &session.user_id,
            &k.urun_id,
            -k.adet,
            "magaza_elden",
            Some(&satis_no),
            Some(&format!("Mobil POS Satış: {}", satis_no)),
        )
        .await
        {
            Ok((_eski, yeni, durum)) => {
                decremented.push((k.urun_id.clone(), k.adet, yeni, durum));
            }
            Err(err) => {
                // Önceki düşümleri geri al
                for (uid, qty, _, _) in &decremented {
                    let _ = apply_stock_rpc(
                        &state,
                        &session.access_token,
                        &session.user_id,
                        uid,
                        *qty,
                        "iade_iptal",
                        Some(&satis_no),
                        Some("Satış hatası stok geri alma"),
                    )
                    .await;
                }
                return Err(format!("{} için stok düşülemedi: {}", k.ad, err));
            }
        }
    }

    let kalemler_json: Vec<serde_json::Value> = payload
        .kalemler
        .iter()
        .map(|k| {
            serde_json::json!({
                "urun_id": k.urun_id,
                "ad": k.ad,
                "barkod": k.barkod,
                "marka": k.marka,
                "adet": k.adet,
                "birim_fiyat": k.birim_fiyat.round(),
                "satir_toplam": (k.birim_fiyat * k.adet as f64).round()
            })
        })
        .collect();

    let odeme_detay = serde_json::to_value(&odeme_detay_vec).unwrap_or_else(|_| serde_json::json!([]));

    let created_at = Utc::now().to_rfc3339();
    let sale_url = format!("{}/rest/v1/magaza_satislari", SUPABASE_URL);
    let sale_body = serde_json::json!({
        "satis_no": satis_no,
        "kalemler": kalemler_json,
        "ara_toplam": ara_toplam,
        "iskonto": iskonto,
        "toplam_tutar": toplam_tutar,
        "odeme_tipi": payload.odeme_tipi,
        "odeme_detay": odeme_detay,
        "nakit_alinan": payload.nakit_alinan,
        "para_ustu": para_ustu,
        "musteri_adi": payload.musteri_adi.as_deref().filter(|s| !s.trim().is_empty()),
        "musteri_telefon": payload.musteri_telefon.as_deref().filter(|s| !s.trim().is_empty()),
        "fiyat_profili": payload.fiyat_profili,
        "notlar": payload.notlar.as_deref().filter(|s| !s.trim().is_empty()),
        "durum": "tamamlandi",
        "personel_id": session.user_id,
    });

    let resp = state
        .http
        .post(&sale_url)
        .header("apikey", SUPABASE_ANON_KEY)
        .header("Authorization", format!("Bearer {}", session.access_token))
        .header("Content-Type", "application/json")
        .json(&sale_body)
        .send()
        .await
        .map_err(|e| format!("Satış kaydedilemedi: {}", e))?;

    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        // Stok geri al
        for (uid, qty, _, _) in &decremented {
            let _ = apply_stock_rpc(
                &state,
                &session.access_token,
                &session.user_id,
                uid,
                *qty,
                "iade_iptal",
                Some(&satis_no),
                Some("Satış kayıt hatası stok geri alma"),
            )
            .await;
        }
        return Err(format!("Satış kaydı oluşturulamadı: {}", txt));
    }

    // 2. Veresiye / Cari seçildiyse Akdağ Cari ekstresine borç + varsa peşinat hareketi yaz
    let mut cari_warnings: Vec<String> = Vec::new();
    if cari_leg_amount > 0.01 {
        if let Some(cari_kodu) = payload.cari_kodu.as_deref().filter(|s| !s.trim().is_empty()) {
            let sirket = payload.cari_sirket_kodu.as_deref().unwrap_or("22");
            let ozet = format!(
                "Mobil POS Veresiye Satış ({})",
                payload
                    .kalemler
                    .iter()
                    .take(2)
                    .map(|k| format!("{}x {}", k.adet, k.ad))
                    .collect::<Vec<_>>()
                    .join(", ")
            );
            let borc_tutar = if payload.odeme_tipi == "cari" {
                toplam_tutar
            } else {
                cari_leg_amount
            };
            if let Err(e) = insert_cari_hareket_internal(
                &state,
                &session.access_token,
                sirket,
                cari_kodu,
                "borc_dekontu",
                borc_tutar,
                Some(&satis_no),
                Some("POS Veresiye"),
                Some(&ozet),
            )
            .await
            {
                cari_warnings.push(format!("Cari borç kaydı yazılamadı: {}", e));
            }

            if payload.odeme_tipi == "cari" {
                let pesinat = payload.cari_pesinat.unwrap_or(0.0).max(0.0).min(toplam_tutar);
                if pesinat > 0.0 {
                    let p_tip = payload.cari_pesinat_kanali.as_deref().unwrap_or("nakit_tahsilat");
                    if let Err(e) = insert_cari_hareket_internal(
                        &state,
                        &session.access_token,
                        sirket,
                        cari_kodu,
                        p_tip,
                        pesinat,
                        Some(&format!("{}-PSN", satis_no)),
                        None,
                        Some(&format!("{} Peşinat Tahsilatı (Mobil POS)", satis_no)),
                    )
                    .await
                    {
                        cari_warnings.push(format!("Peşinat tahsilatı yazılamadı: {}", e));
                    }
                }
            }
        }
    }
    let cari_warning = if cari_warnings.is_empty() {
        None
    } else {
        Some(cari_warnings.join(" | "))
    };

    // 3. Yerel Rust katalog önbelleğini anında güncelle
    {
        let mut guard = state.catalog.write().await;
        for (uid, _, yeni, durum) in &decremented {
            if let Some(p) = guard.iter_mut().find(|p| p.id == *uid) {
                p.stok_adedi = Some(*yeni);
                p.stok_durumu = Some(durum.clone());
            }
        }
        state.save_catalog_disk(&guard);
    }

    state.ping_revalidate(&session.access_token).await;

    Ok(PosSaleResult {
        satis_no,
        ara_toplam,
        iskonto,
        toplam_tutar,
        para_ustu,
        odeme_tipi: payload.odeme_tipi,
        odeme_detay: odeme_detay_vec,
        created_at,
        cari_warning,
    })
}

#[tauri::command]
pub async fn cancel_pos_sale(
    state: State<'_, AppState>,
    satis_id: String,
) -> Result<String, String> {
    let session = state.ensure_valid_session().await?;
    let get_url = format!(
        "{}/rest/v1/magaza_satislari?select=id,satis_no,durum,kalemler&id=eq.{}&limit=1",
        SUPABASE_URL, satis_id
    );
    let resp = state
        .http
        .get(&get_url)
        .header("apikey", SUPABASE_ANON_KEY)
        .header("Authorization", format!("Bearer {}", session.access_token))
        .send()
        .await
        .map_err(|e| format!("Satış kaydı okunamadı: {}", e))?;

    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("Satış okuma hatası: {}", txt));
    }

    let rows: Vec<serde_json::Value> = resp.json().await.unwrap_or_default();
    let sale = rows
        .first()
        .ok_or_else(|| "Satış kaydı bulunamadı.".to_string())?;
    let satis_no = sale
        .get("satis_no")
        .and_then(|v| v.as_str())
        .unwrap_or("IPTAL")
        .to_string();
    let durum = sale.get("durum").and_then(|v| v.as_str()).unwrap_or("");
    if durum == "iptal" {
        return Err("Bu satış zaten iptal edilmiş.".to_string());
    }

    let mut restored: Vec<(String, i64, String)> = Vec::new();
    if let Some(kalemler) = sale.get("kalemler").and_then(|v| v.as_array()) {
        for k in kalemler {
            let urun_id = k.get("urun_id").and_then(|v| v.as_str()).unwrap_or("");
            let adet = k.get("adet").and_then(|v| v.as_i64()).unwrap_or(0);
            if urun_id.is_empty() || adet <= 0 {
                continue;
            }
            if let Ok((_eski, yeni, yeni_durum)) = apply_stock_rpc(
                &state,
                &session.access_token,
                &session.user_id,
                urun_id,
                adet,
                "iade_iptal",
                Some(&satis_no),
                Some(&format!("Mobil POS Satış İptali: {}", satis_no)),
            )
            .await
            {
                restored.push((urun_id.to_string(), yeni, yeni_durum));
            }
        }
    }

    let patch_url = format!("{}/rest/v1/magaza_satislari?id=eq.{}", SUPABASE_URL, satis_id);
    let patch_resp = state
        .http
        .patch(&patch_url)
        .header("apikey", SUPABASE_ANON_KEY)
        .header("Authorization", format!("Bearer {}", session.access_token))
        .header("Content-Type", "application/json")
        .json(&serde_json::json!({ "durum": "iptal" }))
        .send()
        .await
        .map_err(|e| format!("Satış iptal edilemedi: {}", e))?;

    if !patch_resp.status().is_success() {
        let txt = patch_resp.text().await.unwrap_or_default();
        return Err(format!("İptal güncelleme hatası: {}", txt));
    }

    if !restored.is_empty() {
        let mut guard = state.catalog.write().await;
        for (uid, yeni, yeni_durum) in &restored {
            if let Some(p) = guard.iter_mut().find(|p| p.id == *uid) {
                p.stok_adedi = Some(*yeni);
                p.stok_durumu = Some(yeni_durum.clone());
            }
        }
        state.save_catalog_disk(&guard);
    }

    state.ping_revalidate(&session.access_token).await;
    Ok(satis_no)
}

#[tauri::command]
pub async fn get_today_sales(state: State<'_, AppState>) -> Result<TodaySalesSummary, String> {
    let session = state.ensure_valid_session().await?;
    let tz = FixedOffset::east_opt(3 * 3600).unwrap();
    let today_start_local = Utc::now().with_timezone(&tz).date_naive().and_hms_opt(0, 0, 0).unwrap();
    let start_utc: DateTime<Utc> = DateTime::<FixedOffset>::from_naive_utc_and_offset(today_start_local, tz).with_timezone(&Utc);
    let iso = start_utc.to_rfc3339();

    let url = format!(
        "{}/rest/v1/magaza_satislari?select=id,satis_no,toplam_tutar,odeme_tipi,odeme_detay,musteri_adi,durum,created_at,kalemler&created_at=gte.{}&order=created_at.desc&limit=100",
        SUPABASE_URL,
        iso.replace('+', "%2B")
    );

    let resp = state
        .http
        .get(&url)
        .header("apikey", SUPABASE_ANON_KEY)
        .header("Authorization", format!("Bearer {}", session.access_token))
        .send()
        .await
        .map_err(|e| format!("Bugünkü satışlar okunamadı: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("Satış listesi hatası ({})", resp.status()));
    }

    let rows: Vec<SalesRow> = resp.json().await.unwrap_or_default();
    let mut total = 0.0;
    let mut nakit = 0.0;
    let mut kart_pos = 0.0;
    let mut havale = 0.0;
    let mut cari = 0.0;
    let mut count = 0usize;

    for r in &rows {
        if r.durum == "iptal" {
            continue;
        }
        count += 1;
        total += r.toplam_tutar;
        if let Some(arr) = r.odeme_detay.as_array().filter(|a| !a.is_empty()) {
            for part in arr {
                let tip = part.get("tip").and_then(|v| v.as_str()).unwrap_or("");
                let tutar = part.get("tutar").and_then(|v| v.as_f64()).unwrap_or(0.0);
                match tip {
                    "nakit" => nakit += tutar,
                    "kart_pos" => kart_pos += tutar,
                    "havale" => havale += tutar,
                    "cari" => cari += tutar,
                    _ => {}
                }
            }
        } else {
            match r.odeme_tipi.as_str() {
                "nakit" => nakit += r.toplam_tutar,
                "kart_pos" => kart_pos += r.toplam_tutar,
                "havale" => havale += r.toplam_tutar,
                "cari" => cari += r.toplam_tutar,
                _ => {}
            }
        }
    }

    Ok(TodaySalesSummary {
        count,
        total,
        nakit,
        kart_pos,
        havale,
        cari,
        rows,
    })
}
