mod auth;
mod cari;
mod catalog;
mod config;
mod pos;
mod state;

use state::AppState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("akdag-admin"));
            app.manage(AppState::new(data_dir));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            auth::admin_login,
            auth::admin_restore_session,
            auth::admin_logout,
            catalog::sync_catalog,
            catalog::get_catalog_stats,
            catalog::search_catalog,
            catalog::lookup_barcode,
            catalog::get_live_rates,
            catalog::update_product_stock,
            catalog::update_product_barcode,
            catalog::update_product_details,
            pos::complete_pos_sale,
            pos::cancel_pos_sale,
            pos::get_today_sales,
            cari::get_cari_list,
            cari::get_cari_detail,
            cari::add_cari_hareket,
        ])
        .run(tauri::generate_context!())
        .expect("Akdağ Admin başlatılamadı");
}
