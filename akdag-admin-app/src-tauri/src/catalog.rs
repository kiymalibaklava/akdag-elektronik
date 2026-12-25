use crate::config::{SUPABASE_ANON_KEY, SUPABASE_URL};
use crate::state::{normalize_code, normalize_search, AppState, KurData, Product};
use chrono::Utc;
use serde::Serialize;
use tauri::State;

const PRODUCT_FIELDS: &str = "id,slug,ad,marka,kategori,model_kodu,barkod,raf_kodu,fotograflar,fiyat,bayi_fiyati,para_birimi,bayi_para_birimi,stok_adedi,kritik_stok,stok_durumu";
const KUR_TTL_SECS: i64 = 1800; // 30 dakika

#[derive(Debug, Clone, Serialize)]
pub struct CatalogSyncResult {
    pub count: usize,
    pub barcode_count: usize,
    pub synced_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CatalogStats {
    pub count: usize,
    pub barcode_count: usize,
    pub stokta_count: usize,
    pub kritik_count: usize,
    pub tukendi_count: usize,
    pub barkodsuz_count: usize,
}

#[tauri::command]
pub async fn get_catalog_stats(state: State<'_, AppState>) -> Result<CatalogStats, String> {
    let guard = state.catalog.read().await;
    let count = guard.len();
    let mut barcode_count = 0usize;
    let mut stokta_count = 0usize;
    let mut kritik_count = 0usize;
    let mut tukendi_count = 0usize;
    let mut barkodsuz_count = 0usize;

    for p in guard.iter() {
        let qty = p.stok_adedi.unwrap_or(0);
        let kritik = p.kritik_stok.unwrap_or(2);
        let has_barcode = p
            .barkod
            .as_deref()
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);

        if has_barcode {
            barcode_count += 1;
        } else {
            barkodsuz_count += 1;
        }

        if qty > 0 {
            stokta_count += 1;
            if qty <= kritik {
                kritik_count += 1;
            }
        } else if p.stok_durumu.as_deref() == Some("tukendi") || qty <= 0 {
            tukendi_count += 1;
        }
    }

    Ok(CatalogStats {
        count,
        barcode_count,
        stokta_count,
        kritik_count,
        tukendi_count,
        barkodsuz_count,
    })
}

#[tauri::command]
pub async fn sync_catalog(state: State<'_, AppState>) -> Result<CatalogSyncResult, String> {
    let session = state.ensure_valid_session().await?;
    let mut all: Vec<Product> = Vec::new();
    let page_size: usize = 1000;
    let mut from: usize = 0;

    loop {
        let to = from + page_size - 1;
        let url = format!(
            "{}/rest/v1/urunler?select={}&order=ad.asc",
            SUPABASE_URL, PRODUCT_FIELDS
        );
        let resp = state
            .http
            .get(&url)
            .header("apikey", SUPABASE_ANON_KEY)
            .header("Authorization", format!("Bearer {}", session.access_token))
            .header("Range", format!("{}-{}", from, to))
            .send()
            .await
            .map_err(|e| format!("Katalog çekilemedi: {}", e))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let txt = resp.text().await.unwrap_or_default();
            return Err(format!("Katalog hatası ({}): {}", status, txt));
        }

        let batch: Vec<Product> = resp
            .json()
            .await
            .map_err(|e| format!("Ürün listesi okunamadı: {}", e))?;
        let fetched = batch.len();
        all.extend(batch);
        if fetched < page_size {
            break;
        }
        from += page_size;
    }

    let barcode_count = all
        .iter()
        .filter(|p| p.barkod.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false))
        .count();
    let count = all.len();
    state.save_catalog_disk(&all);
    {
        let mut guard = state.catalog.write().await;
        *guard = all;
    }

    Ok(CatalogSyncResult {
        count,
        barcode_count,
        synced_at: Utc::now().to_rfc3339(),
    })
}

#[tauri::command]
pub async fn search_catalog(
    state: State<'_, AppState>,
    query: String,
    stok_filter: Option<String>,
    limit: Option<usize>,
) -> Result<Vec<Product>, String> {
    let q_norm = normalize_search(&query);
    let q_tokens: Vec<&str> = q_norm.split_whitespace().collect();
    let max_items = limit.unwrap_or(60).min(300);
    let filter = stok_filter.unwrap_or_default();

    let guard = state.catalog.read().await;
    let mut results: Vec<Product> = Vec::new();

    for p in guard.iter() {
        let qty = p.stok_adedi.unwrap_or(0);
        let kritik = p.kritik_stok.unwrap_or(2);
        let has_barcode = p
            .barkod
            .as_deref()
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);

        match filter.as_str() {
            "stokta" => {
                if qty <= 0 {
                    continue;
                }
            }
            "kritik" => {
                if qty <= 0 || qty > kritik {
                    continue;
                }
            }
            "tukendi" => {
                if qty > 0 && p.stok_durumu.as_deref() != Some("tukendi") {
                    continue;
                }
            }
            "barkodsuz" => {
                if has_barcode {
                    continue;
                }
            }
            _ => {}
        }

        if !q_tokens.is_empty() {
            let hay = normalize_search(&format!(
                "{} {} {} {} {}",
                p.ad,
                p.marka.as_deref().unwrap_or(""),
                p.model_kodu.as_deref().unwrap_or(""),
                p.barkod.as_deref().unwrap_or(""),
                p.raf_kodu.as_deref().unwrap_or("")
            ));
            if !q_tokens.iter().all(|tok| hay.contains(tok)) {
                continue;
            }
        }

        results.push(p.clone());
        if results.len() >= max_items {
            break;
        }
    }

    Ok(results)
}

#[tauri::command]
pub async fn lookup_barcode(
    state: State<'_, AppState>,
    code: String,
) -> Result<Option<Product>, String> {
    let needle = normalize_code(&code);
    if needle.is_empty() {
        return Ok(None);
    }

    let guard = state.catalog.read().await;
    // Önce tam barkod eşleşmesi
    if let Some(p) = guard.iter().find(|p| {
        p.barkod
            .as_deref()
            .map(normalize_code)
            .map(|b| b == needle)
            .unwrap_or(false)
    }) {
        return Ok(Some(p.clone()));
    }
    // Ardından tam model_kodu eşleşmesi
    if let Some(p) = guard.iter().find(|p| {
        p.model_kodu
            .as_deref()
            .map(normalize_code)
            .map(|m| m == needle)
            .unwrap_or(false)
    }) {
        return Ok(Some(p.clone()));
    }

    Ok(None)
}

#[tauri::command]
pub async fn get_live_rates(state: State<'_, AppState>, force: Option<bool>) -> Result<KurData, String> {
    let now = Utc::now().timestamp();
    if !force.unwrap_or(false) {
        let guard = state.kur_cache.read().await;
        if let Some((data, ts)) = guard.as_ref() {
            if now - *ts < KUR_TTL_SECS {
                return Ok(data.clone());
            }
        }
    }

    // 1. Birincil: open.er-api.com (0 Vercel CPU!)
    if let Ok(resp) = state.http.get("https://open.er-api.com/v6/latest/USD").send().await {
        if resp.status().is_success() {
            if let Ok(json) = resp.json::<serde_json::Value>().await {
                let usd = json.get("rates").and_then(|r| r.get("TRY")).and_then(|v| v.as_f64()).unwrap_or(0.0);
                let usd_eur = json.get("rates").and_then(|r| r.get("EUR")).and_then(|v| v.as_f64()).unwrap_or(0.0);
                if usd > 0.0 && usd_eur > 0.0 {
                    let eur = usd / usd_eur;
                    let data = KurData {
                        usd: (usd * 100.0).round() / 100.0,
                        eur: (eur * 100.0).round() / 100.0,
                        guncelleme: Utc::now().to_rfc3339(),
                        fallback: false,
                    };
                    let mut guard = state.kur_cache.write().await;
                    *guard = Some((data.clone(), now));
                    return Ok(data);
                }
            }
        }
    }

    // 2. Yedek: finans.truncgil.com
    if let Ok(resp) = state.http.get("https://finans.truncgil.com/v3/today.json").send().await {
        if resp.status().is_success() {
            if let Ok(json) = resp.json::<serde_json::Value>().await {
                let parse_tr = |k: &str| -> f64 {
                    json.get(k)
                        .and_then(|o| o.get("Selling"))
                        .and_then(|v| v.as_str())
                        .map(|s| s.replace(',', ".").parse::<f64>().unwrap_or(0.0))
                        .unwrap_or(0.0)
                };
                let usd = parse_tr("USD");
                let eur = parse_tr("EUR");
                if usd > 0.0 && eur > 0.0 {
                    let data = KurData {
                        usd: (usd * 100.0).round() / 100.0,
                        eur: (eur * 100.0).round() / 100.0,
                        guncelleme: Utc::now().to_rfc3339(),
                        fallback: false,
                    };
                    let mut guard = state.kur_cache.write().await;
                    *guard = Some((data.clone(), now));
                    return Ok(data);
                }
            }
        }
    }

    // 3. Fallback (hafızadaki son kur veya güvenli varsayılan)
    let fallback = {
        let guard = state.kur_cache.read().await;
        guard.as_ref().map(|(d, _)| d.clone())
    }
    .unwrap_or(KurData {
        usd: 48.40,
        eur: 56.20,
        guncelleme: Utc::now().to_rfc3339(),
        fallback: true,
    });
    Ok(KurData {
        fallback: true,
        ..fallback
    })
}

pub async fn apply_stock_rpc(
    state: &AppState,
    token: &str,
    user_id: &str,
    urun_id: &str,
    delta: i64,
    kaynak: &str,
    referans_no: Option<&str>,
    aciklama: Option<&str>,
) -> Result<(i64, i64, String), String> {
    let url = format!("{}/rest/v1/rpc/apply_stock_change", SUPABASE_URL);
    let resp = state
        .http
        .post(&url)
        .header("apikey", SUPABASE_ANON_KEY)
        .header("Authorization", format!("Bearer {}", token))
        .header("Content-Type", "application/json")
        .json(&serde_json::json!({
            "p_urun_id": urun_id,
            "p_delta": delta,
            "p_kaynak": kaynak,
            "p_referans_no": referans_no,
            "p_aciklama": aciklama,
            "p_user_id": user_id
        }))
        .send()
        .await
        .map_err(|e| format!("Stok RPC hatası: {}", e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("Stok güncellenemedi ({}): {}", status, txt));
    }

    let rows: Vec<serde_json::Value> = resp.json().await.unwrap_or_default();
    if let Some(r) = rows.first() {
        let eski = r.get("eski_stok").and_then(|v| v.as_i64()).unwrap_or(0);
        let yeni = r.get("yeni_stok").and_then(|v| v.as_i64()).unwrap_or(0);
        let durum = r
            .get("yeni_durum")
            .and_then(|v| v.as_str())
            .unwrap_or("stokta")
            .to_string();
        return Ok((eski, yeni, durum));
    }

    Err("Stok RPC boş yanıt döndürdü.".to_string())
}

#[derive(Debug, Clone, Serialize)]
pub struct StockUpdateResult {
    pub urun_id: String,
    pub eski_stok: i64,
    pub yeni_stok: i64,
    pub yeni_durum: String,
}

#[tauri::command]
pub async fn update_product_stock(
    state: State<'_, AppState>,
    urun_id: String,
    new_stock: i64,
    aciklama: Option<String>,
) -> Result<StockUpdateResult, String> {
    let session = state.ensure_valid_session().await?;
    let target = new_stock.max(0);

    // Güncel stoğu Supabase'den oku
    let get_url = format!(
        "{}/rest/v1/urunler?id=eq.{}&select=stok_adedi",
        SUPABASE_URL, urun_id
    );
    let get_resp = state
        .http
        .get(&get_url)
        .header("apikey", SUPABASE_ANON_KEY)
        .header("Authorization", format!("Bearer {}", session.access_token))
        .send()
        .await
        .map_err(|e| format!("Ürün okunamadı: {}", e))?;

    let rows: Vec<serde_json::Value> = get_resp.json().await.unwrap_or_default();
    let current = rows
        .first()
        .and_then(|r| r.get("stok_adedi"))
        .and_then(|v| v.as_i64())
        .unwrap_or(0);

    let delta = target - current;
    let note = aciklama.unwrap_or_else(|| format!("Mobil Admin sayım/güncelleme ({} → {})", current, target));

    let (eski, yeni, durum) = if delta == 0 {
        (current, current, if current > 0 { "stokta".to_string() } else { "tukendi".to_string() })
    } else {
        apply_stock_rpc(
            &state,
            &session.access_token,
            &session.user_id,
            &urun_id,
            delta,
            "sayim",
            Some("MOBIL-STOK"),
            Some(&note),
        )
        .await?
    };

    // Yerel RAM + disk önbelleğini anında güncelle
    {
        let mut guard = state.catalog.write().await;
        if let Some(p) = guard.iter_mut().find(|p| p.id == urun_id) {
            p.stok_adedi = Some(yeni);
            p.stok_durumu = Some(durum.clone());
        }
        state.save_catalog_disk(&guard);
    }

    if delta != 0 {
        state.ping_revalidate(&session.access_token).await;
    }

    Ok(StockUpdateResult {
        urun_id,
        eski_stok: eski,
        yeni_stok: yeni,
        yeni_durum: durum,
    })
}

#[tauri::command]
pub async fn update_product_barcode(
    state: State<'_, AppState>,
    urun_id: String,
    barkod: Option<String>,
    raf_kodu: Option<String>,
) -> Result<Product, String> {
    let session = state.ensure_valid_session().await?;
    let clean_barkod = barkod
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let clean_raf = raf_kodu
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let url = format!("{}/rest/v1/urunler?id=eq.{}", SUPABASE_URL, urun_id);
    let resp = state
        .http
        .patch(&url)
        .header("apikey", SUPABASE_ANON_KEY)
        .header("Authorization", format!("Bearer {}", session.access_token))
        .header("Content-Type", "application/json")
        .header("Prefer", "return=representation")
        .json(&serde_json::json!({
            "barkod": clean_barkod,
            "raf_kodu": clean_raf,
        }))
        .send()
        .await
        .map_err(|e| format!("Barkod/raf güncellenemedi: {}", e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("Güncelleme hatası ({}): {}", status, txt));
    }

    let updated_rows: Vec<Product> = resp.json().await.unwrap_or_default();
    let mut updated_product = updated_rows.into_iter().next();

    {
        let mut guard = state.catalog.write().await;
        if let Some(p) = guard.iter_mut().find(|p| p.id == urun_id) {
            p.barkod = clean_barkod;
            p.raf_kodu = clean_raf;
            if updated_product.is_none() {
                updated_product = Some(p.clone());
            }
        }
        state.save_catalog_disk(&guard);
    }

    updated_product.ok_or_else(|| "Güncellenen ürün bulunamadı.".to_string())
}

fn normalize_currency(input: Option<String>) -> Option<String> {
    input.map(|s| match s.trim().to_ascii_uppercase().as_str() {
        "USD" | "$" => "USD".to_string(),
        "EUR" | "€" => "EUR".to_string(),
        _ => "TRY".to_string(),
    })
}

#[tauri::command]
pub async fn update_product_details(
    state: State<'_, AppState>,
    urun_id: String,
    barkod: Option<String>,
    raf_kodu: Option<String>,
    fiyat: Option<f64>,
    para_birimi: Option<String>,
    bayi_fiyati: Option<f64>,
    bayi_para_birimi: Option<String>,
) -> Result<Product, String> {
    let session = state.ensure_valid_session().await?;
    let clean_barkod = barkod
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let clean_raf = raf_kodu
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let mut patch = serde_json::Map::new();
    patch.insert("barkod".to_string(), serde_json::json!(clean_barkod));
    patch.insert("raf_kodu".to_string(), serde_json::json!(clean_raf));

    let norm_cur = normalize_currency(para_birimi);
    let norm_bayi_cur = normalize_currency(bayi_para_birimi);
    let mut price_changed = false;

    if let Some(f) = fiyat {
        if f >= 0.0 {
            patch.insert("fiyat".to_string(), serde_json::json!((f * 100.0).round() / 100.0));
            price_changed = true;
        }
    }
    if let Some(ref c) = norm_cur {
        patch.insert("para_birimi".to_string(), serde_json::json!(c));
        price_changed = true;
    }
    if let Some(bf) = bayi_fiyati {
        if bf > 0.0 {
            patch.insert(
                "bayi_fiyati".to_string(),
                serde_json::json!((bf * 100.0).round() / 100.0),
            );
        } else {
            patch.insert("bayi_fiyati".to_string(), serde_json::Value::Null);
        }
        price_changed = true;
    }
    if let Some(ref bc) = norm_bayi_cur {
        patch.insert("bayi_para_birimi".to_string(), serde_json::json!(bc));
        price_changed = true;
    }

    let url = format!("{}/rest/v1/urunler?id=eq.{}", SUPABASE_URL, urun_id);
    let resp = state
        .http
        .patch(&url)
        .header("apikey", SUPABASE_ANON_KEY)
        .header("Authorization", format!("Bearer {}", session.access_token))
        .header("Content-Type", "application/json")
        .header("Prefer", "return=representation")
        .json(&serde_json::Value::Object(patch))
        .send()
        .await
        .map_err(|e| format!("Ürün güncellenemedi: {}", e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("Güncelleme hatası ({}): {}", status, txt));
    }

    let updated_rows: Vec<Product> = resp.json().await.unwrap_or_default();
    let mut updated_product = updated_rows.into_iter().next();

    {
        let mut guard = state.catalog.write().await;
        if let Some(p) = guard.iter_mut().find(|p| p.id == urun_id) {
            p.barkod = clean_barkod;
            p.raf_kodu = clean_raf;
            if let Some(f) = fiyat {
                if f >= 0.0 {
                    p.fiyat = Some((f * 100.0).round() / 100.0);
                }
            }
            if let Some(c) = norm_cur {
                p.para_birimi = Some(c);
            }
            if let Some(bf) = bayi_fiyati {
                p.bayi_fiyati = if bf > 0.0 {
                    Some((bf * 100.0).round() / 100.0)
                } else {
                    None
                };
            }
            if let Some(bc) = norm_bayi_cur {
                p.bayi_para_birimi = Some(bc);
            }
            if updated_product.is_none() {
                updated_product = Some(p.clone());
            }
        }
        state.save_catalog_disk(&guard);
    }

    if price_changed {
        state.ping_revalidate(&session.access_token).await;
    }

    updated_product.ok_or_else(|| "Güncellenen ürün bulunamadı.".to_string())
}
