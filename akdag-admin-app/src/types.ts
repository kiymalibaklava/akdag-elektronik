export interface SessionInfo {
  user_id: string
  email: string
  display_name: string
}

export interface Product {
  id: string
  slug?: string | null
  ad: string
  marka?: string | null
  kategori?: string | null
  model_kodu?: string | null
  barkod?: string | null
  raf_kodu?: string | null
  fotograflar?: string[] | null
  fiyat?: number | null
  bayi_fiyati?: number | null
  para_birimi?: string | null
  bayi_para_birimi?: string | null
  stok_adedi?: number | null
  kritik_stok?: number | null
  stok_durumu?: string | null
}

export interface KurData {
  USD: number
  EUR: number
  guncelleme: string
  fallback: boolean
}

export interface CatalogSyncResult {
  count: number
  barcode_count: number
  synced_at: string
}

export interface CatalogStats {
  count: number
  barcode_count: number
  stokta_count: number
  kritik_count: number
  tukendi_count: number
  barkodsuz_count: number
}

export interface CartItem {
  product: Product
  adet: number
  birim_fiyat: number
  ozel_fiyat?: boolean
}

export interface OdemeParca {
  tip: 'nakit' | 'kart_pos' | 'havale' | 'cari'
  tutar: number
}

export interface PosSaleResult {
  satis_no: string
  ara_toplam: number
  iskonto: number
  toplam_tutar: number
  para_ustu?: number | null
  odeme_tipi: string
  odeme_detay: OdemeParca[]
  created_at: string
  cari_warning?: string | null
}

export interface SalesRow {
  id: string
  satis_no: string
  toplam_tutar: number
  odeme_tipi: string
  odeme_detay?: OdemeParca[] | null
  musteri_adi?: string | null
  durum: string
  created_at: string
  kalemler: Array<{ urun_id?: string; ad?: string; adet?: number; birim_fiyat?: number }>
}

export interface TodaySalesSummary {
  count: number
  total: number
  nakit: number
  kart_pos: number
  havale: number
  cari: number
  rows: SalesRow[]
}

export interface CariRow {
  sirket_kodu: string
  cari_kodu: string
  ticari_unvan: string
  adi_soyadi?: string | null
  telefon?: string | null
  il?: string | null
  bakiye: number
  toplam_borc: number
  toplam_alacak: number
  vadesi_gecmis_tutar: number
  son_islem_tarihi?: string | null
  aktif_yil?: number | null
}

export interface CariListResponse {
  items: CariRow[]
  toplam_alacak: number
  toplam_borc: number
  net_durum: number
  acik_sayisi: number
  vadesi_gecmis_sayisi: number
  total_count: number
  last_sync_at?: string | null
}

export interface CariHareketRow {
  tarih?: string | null
  evrak_no?: string | null
  islem_turu?: string | null
  aciklama?: string | null
  odeme_kanali?: string | null
  borc: number
  alacak: number
  doviz_birimi?: string | null
  kaynak?: string | null
}

export interface CariCekRow {
  evrak_no?: string | null
  turu?: string | null
  vade_tarihi?: string | null
  kalan_tutar: number
  durum?: string | null
  acik_mi: boolean
}

export interface CariUrunRow {
  tarih?: string | null
  fatura_no?: string | null
  fatura_turu?: string | null
  stok_kodu?: string | null
  urun_adi: string
  miktar: number
  birim?: string | null
  birim_fiyat_tl: number
  kdvli_toplam_tl: number
  birim_fiyat_doviz: number
  doviz_birimi?: string | null
}

export interface CariDetailResponse {
  cari: CariRow
  hareketler: CariHareketRow[]
  cek_senet: CariCekRow[]
  urunler: CariUrunRow[]
}

export interface NativeScanPayload {
  mode: 'scanned' | 'manual' | 'cancelled'
  code?: string
}

declare global {
  interface Window {
    AkdagNative?: {
      isNativeScannerAvailable?: () => boolean
      openBarcodeScanner?: (title?: string) => void
      getSafeAreaInsets?: () => string
      openExternalUrl?: (url?: string) => void
    }
    __akdagNativeScanResult?: (payload: NativeScanPayload) => void
    __akdagHandleBack?: () => boolean
  }
}
