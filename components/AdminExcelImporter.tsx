'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  EyeOff,
  FileSpreadsheet,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import imageCompression from 'browser-image-compression'
import { createClient } from '@/lib/supabase'
import { NEW_KATEGORI_HIYERARSI, type CategoryNode } from '@/lib/categories'
import { PARA_BIRIMLERI, normalizeParaBirimi, type ParaBirimiCode } from '@/lib/kur'
import { buildBrandIndex, resolveCanonicalBrand } from '@/lib/brand-normalizer'
import {
  autoMapColumns,
  calculateDiscountedDealerPrice,
  composeProductName,
  detectHeaderRow,
  detectImageColumn,
  extractBrandFromName,
  isCoverSheetName,
  isSectionDividerRow,
  parseExcelPrice,
  resolveCurrency,
  type ColumnMapping,
} from '@/lib/excel-parser'
import {
  extractXlsxEmbeddedImages,
  pickRowImage,
  type ExtractedImageRef,
  type WorkbookEmbeddedImages,
} from '@/lib/excel-image-extractor'
import { extractPdfTableRows } from '@/lib/pdf-table-parser'
import { computePriceDiffPct, type ProductMatchBy } from '@/lib/product-matcher'
import PhotoDropzone from './PhotoDropzone'

interface Props {
  onPublished?: () => void
  onPendingCountChange?: (count: number) => void
}

interface PartiRow {
  id: string
  dosya_adi: string
  tedarikci_adi: string | null
  varsayilan_para_birimi: string
  toplam_satir: number
  bekleyen_sayisi: number
  yayinlanan_sayisi: number
  created_at: string
}

interface ExistingProductSummary {
  id: string
  ad: string
  model_kodu?: string | null
  barkod?: string | null
  fiyat: number | null
  para_birimi: string | null
  bayi_fiyati?: number | null
  bayi_para_birimi?: string | null
  foto_sayisi: number
  matched_by?: ProductMatchBy
}

const MATCH_LABEL: Record<ProductMatchBy, string> = {
  model_kodu: 'Kod',
  barkod: 'Barkod',
  ad_marka: 'Ad/Marka',
}

interface DraftItem {
  id: string
  parti_id: string | null
  satir_no: number
  urun_kodu: string | null
  marka: string | null
  urun_adi: string
  aciklama: string | null
  liste_fiyati: number | null
  para_birimi: string
  bayi_fiyati: number | null
  bayi_para_birimi: string
  stok_adedi: number
  barkod: string | null
  raf_kodu: string | null
  kategori: string | null
  alt_kategori: string | null
  urun_tipi: string | null
  fotograflar: string[]
  durum: 'beklemede' | 'yayinlandi' | 'yoksayildi'
  yayinlanan_urun_id: string | null
  existing_product?: ExistingProductSummary | null
}

interface SheetConfig {
  rawRows: unknown[][]
  headerRowIdx: number
  colMap: ColumnMapping
  imageColIdx: number | null
  suggestedBrand: string | null
  isCover: boolean
  embeddedImageCount: number
}

interface ParsedDraftRow {
  sheetName: string
  satir_no: number
  urun_kodu: string | null
  marka: string | null
  raw_marka: string
  urun_adi: string
  aciklama: string | null
  liste_fiyati: number | null
  para_birimi: ParaBirimiCode
  bayi_fiyati: number | null
  bayi_para_birimi: ParaBirimiCode
  stok_adedi: number
  barkod: string | null
  embeddedImage: ExtractedImageRef | null
  fotograflar?: string[]
}

const EMPTY_COL_MAP: ColumnMapping = {
  urun_kodu: null,
  marka: null,
  urun_adi: null,
  aciklama: null,
  liste_fiyati: null,
  bayi_fiyati: null,
  para_birimi: null,
  stok_adedi: null,
  barkod: null,
}

function normalizeModelHeaderCheck(header: unknown): boolean {
  const s = String(header ?? '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .trim()
  return s === 'model' || s.startsWith('model ')
}

function columnIndexToLetter(idx: number): string {
  let n = idx + 1
  let out = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    out = String.fromCharCode(65 + rem) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} zaman aşımına uğradı`)), ms)
  })
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

async function parseJsonSafe(res: Response): Promise<any> {
  const text = await res.text()
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    return { error: `Sunucudan beklenmeyen yanıt alındı (HTTP ${res.status}).` }
  }
}

interface NewPhotoEntry {
  file: File
  preview: string
  compressing: boolean
}

const LAST_CAT_STORAGE_KEY = 'akdag_excel_last_category'

const FIELD_LABELS: Array<{ key: keyof ColumnMapping; label: string; required?: boolean }> = [
  { key: 'urun_adi', label: 'Ürün Adı', required: true },
  { key: 'urun_kodu', label: 'Ürün / Stok Kodu' },
  { key: 'marka', label: 'Marka İsmi' },
  { key: 'aciklama', label: 'Ürün Açıklaması' },
  { key: 'liste_fiyati', label: 'Liste Fiyatı' },
  { key: 'bayi_fiyati', label: 'Bayi Fiyatı' },
  { key: 'para_birimi', label: 'Para Birimi' },
  { key: 'stok_adedi', label: 'Stok Adedi' },
  { key: 'barkod', label: 'Barkod' },
]

function findCategoryNodes(
  anaName?: string | null,
  altName?: string | null,
  tipName?: string | null
): { ana: CategoryNode | null; alt: CategoryNode | null; tip: CategoryNode | null } {
  const ana = anaName
    ? NEW_KATEGORI_HIYERARSI.find((k) => k.name === anaName || k.slug === anaName) || null
    : null
  const alt =
    ana && altName
      ? ana.children?.find((a) => a.name === altName || a.slug === altName) || null
      : null
  const tip =
    alt && tipName
      ? alt.children?.find((t) => t.name === tipName || t.slug === tipName) || null
      : null
  return { ana, alt, tip }
}

export default function AdminExcelImporter({ onPublished, onPendingCountChange }: Props) {
  const supabase = useRef(createClient()).current

  const [view, setView] = useState<'drafts' | 'upload'>('drafts')
  const [migrationRequired, setMigrationRequired] = useState(false)
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // Taslak listesi state
  const [items, setItems] = useState<DraftItem[]>([])
  const [partiler, setPartiler] = useState<PartiRow[]>([])
  const [counts, setCounts] = useState({ beklemede: 0, yayinlandi: 0, yoksayildi: 0, hepsi: 0 })
  const [draftBrands, setDraftBrands] = useState<string[]>([])
  const [existingBrands, setExistingBrands] = useState<string[]>([])
  const [loading, setLoading] = useState(true)

  const [selectedPartiId, setSelectedPartiId] = useState('')
  const [durumFilter, setDurumFilter] = useState<'beklemede' | 'yayinlandi' | 'yoksayildi' | 'hepsi'>('beklemede')
  const [matchFilter, setMatchFilter] = useState<'all' | 'new' | 'existing'>('all')
  const [matchCounts, setMatchCounts] = useState<{ yeni: number; mevcut: number }>({ yeni: 0, mevcut: 0 })
  const [markaFilter, setMarkaFilter] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [total, setTotal] = useState(0)
  const [reloadKey, setReloadKey] = useState(0)
  const [pendingMetaReload, setPendingMetaReload] = useState(true)

  // Çoklu seçim & toplu işlem
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkAna, setBulkAna] = useState<CategoryNode | null>(null)
  const [bulkAlt, setBulkAlt] = useState<CategoryNode | null>(null)
  const [bulkTip, setBulkTip] = useState<CategoryNode | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)

  // Excel yükleme sihirbazı state
  const [excelDragging, setExcelDragging] = useState(false)
  const [excelFileName, setExcelFileName] = useState('')
  const [tedarikciAdi, setTedarikciAdi] = useState('')
  const [defaultCurrency, setDefaultCurrency] = useState<ParaBirimiCode>('USD')
  const [sheetNames, setSheetNames] = useState<string[]>([])
  const [selectedSheets, setSelectedSheets] = useState<Set<string>>(new Set())
  const [activeSheet, setActiveSheet] = useState('')
  const sheetConfigsRef = useRef<Map<string, SheetConfig>>(new Map())
  const [sheetRev, setSheetRev] = useState(0)
  const embeddedImagesRef = useRef<WorkbookEmbeddedImages | null>(null)
  const [embeddedTotalPlacements, setEmbeddedTotalPlacements] = useState(0)
  const [rawRows, setRawRows] = useState<unknown[][]>([])
  const [headerRowIdx, setHeaderRowIdx] = useState(0)
  const [colMap, setColMap] = useState<ColumnMapping>({ ...EMPTY_COL_MAP })
  const [useSheetNameAsBrand, setUseSheetNameAsBrand] = useState(false)
  const [fixedBrand, setFixedBrand] = useState('')
  const [prependBrandToName, setPrependBrandToName] = useState(false)
  const [skipDividerRows, setSkipDividerRows] = useState(true)
  const [dealerDiscountPct, setDealerDiscountPct] = useState('')
  const [extractEmbeddedPhotos, setExtractEmbeddedPhotos] = useState(true)
  const [parsingFile, setParsingFile] = useState(false)
  const [parsingStatus, setParsingStatus] = useState('')
  const [previewThumbUrls, setPreviewThumbUrls] = useState<Record<string, string>>({})
  const [importing, setImporting] = useState(false)
  const [skipExistingCodes, setSkipExistingCodes] = useState(true)
  const [skipExistingProducts, setSkipExistingProducts] = useState(false)
  const [importProgress, setImportProgress] = useState<{
    stage: 'photos' | 'rows'
    done: number
    total: number
  } | null>(null)
  const excelInputRef = useRef<HTMLInputElement | null>(null)
  const metaLoadedRef = useRef(false)
  const loadAbortRef = useRef<AbortController | null>(null)
  const loadSeqRef = useRef(0)
  const hasAutoSwitchedRef = useRef(false)
  const onPublishedRef = useRef(onPublished)
  const onPendingCountChangeRef = useRef(onPendingCountChange)
  const searchFirstRenderRef = useRef(true)

  useEffect(() => {
    onPublishedRef.current = onPublished
  }, [onPublished])
  useEffect(() => {
    onPendingCountChangeRef.current = onPendingCountChange
  }, [onPendingCountChange])

  useEffect(() => {
    return () => {
      loadAbortRef.current?.abort()
    }
  }, [])

  // Düzenleme / Fotoğraf / Yayınlama Modal state
  const [editing, setEditing] = useState<DraftItem | null>(null)
  const [edAd, setEdAd] = useState('')
  const [edKod, setEdKod] = useState('')
  const [edMarka, setEdMarka] = useState('')
  const [edAciklama, setEdAciklama] = useState('')
  const [edListe, setEdListe] = useState('')
  const [edPb, setEdPb] = useState<ParaBirimiCode>('USD')
  const [edBayi, setEdBayi] = useState('')
  const [edBayiPb, setEdBayiPb] = useState<ParaBirimiCode>('USD')
  const [edStok, setEdStok] = useState('0')
  const [edBarkod, setEdBarkod] = useState('')
  const [edRaf, setEdRaf] = useState('')
  const [edAna, setEdAna] = useState<CategoryNode | null>(null)
  const [edAlt, setEdAlt] = useState<CategoryNode | null>(null)
  const [edTip, setEdTip] = useState<CategoryNode | null>(null)
  const [edPhotos, setEdPhotos] = useState<string[]>([])
  const [newPhotos, setNewPhotos] = useState<NewPhotoEntry[]>([])
  const [coverNewPreview, setCoverNewPreview] = useState<string | null>(null)
  const [edUpdateExisting, setEdUpdateExisting] = useState(true)
  const [suggestedImages, setSuggestedImages] = useState<string[]>([])
  const [isScraping, setIsScraping] = useState(false)
  const [modalBusy, setModalBusy] = useState(false)
  const [modalErr, setModalErr] = useState('')
  const [lastCategory, setLastCategory] = useState<{
    ana: string
    alt: string | null
    tip: string | null
  } | null>(null)

  const notify = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text })
    setTimeout(() => setToast((prev) => (prev?.text === text ? null : prev)), 5000)
  }, [])

  useEffect(() => {
    try {
      const saved = localStorage.getItem(LAST_CAT_STORAGE_KEY)
      if (saved) setLastCategory(JSON.parse(saved))
    } catch {}
  }, [])

  const getAuthHeaders = useCallback(async (forceRefresh = false): Promise<Record<string, string>> => {
    try {
      if (forceRefresh) {
        const { data } = await supabase.auth.refreshSession()
        return {
          'Content-Type': 'application/json',
          ...(data?.session?.access_token ? { Authorization: `Bearer ${data.session.access_token}` } : {}),
        }
      }
      const {
        data: { session },
      } = await supabase.auth.getSession()
      return {
        'Content-Type': 'application/json',
        ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
      }
    } catch {
      return { 'Content-Type': 'application/json' }
    }
  }, [supabase])

  const fetchApiWithRetry = useCallback(
    async (
      url: string,
      buildInit: (headers: Record<string, string>) => RequestInit,
      opts?: { retries?: number; timeoutMs?: number; externalSignal?: AbortSignal }
    ): Promise<{ res: Response; json: any }> => {
      const retries = opts?.retries ?? 3
      const timeoutMs = opts?.timeoutMs ?? 30000
      let refreshedAuth = false
      let lastError: unknown = null

      for (let attempt = 0; attempt <= retries; attempt++) {
        if (opts?.externalSignal?.aborted) {
          throw new DOMException('Aborted', 'AbortError')
        }
        const controller = new AbortController()
        const onExternalAbort = () => controller.abort()
        opts?.externalSignal?.addEventListener('abort', onExternalAbort, { once: true })
        const timer = setTimeout(() => controller.abort(), timeoutMs)

        try {
          const headers = await getAuthHeaders(false)
          const init = buildInit(headers)
          const res = await fetch(url, { ...init, signal: controller.signal })

          if (res.status === 401 && !refreshedAuth && attempt < retries) {
            refreshedAuth = true
            const freshHeaders = await getAuthHeaders(true)
            const retryRes = await fetch(url, { ...buildInit(freshHeaders), signal: controller.signal })
            const retryJson = await parseJsonSafe(retryRes)
            return { res: retryRes, json: retryJson }
          }

          if ([429, 502, 503, 504].includes(res.status) && attempt < retries) {
            await sleep(attempt === 0 ? 700 : 1500)
            continue
          }

          const json = await parseJsonSafe(res)
          return { res, json }
        } catch (err: any) {
          if (opts?.externalSignal?.aborted) {
            throw new DOMException('Aborted', 'AbortError')
          }
          lastError = err
          if (attempt < retries) {
            await sleep(attempt === 0 ? 700 : 1500)
            continue
          }
        } finally {
          clearTimeout(timer)
          opts?.externalSignal?.removeEventListener('abort', onExternalAbort)
        }
      }

      throw lastError instanceof Error
        ? lastError
        : new Error('Sunucuya bağlanılamadı. Lütfen tekrar deneyin.')
    },
    [getAuthHeaders]
  )

  const loadDrafts = useCallback(
    async (opts?: {
      overrideParti?: string
      overrideDurum?: typeof durumFilter
      overridePage?: number
      includeMeta?: boolean
    }): Promise<DraftItem[]> => {
      loadAbortRef.current?.abort()
      const controller = new AbortController()
      loadAbortRef.current = controller
      const seq = ++loadSeqRef.current

      setLoading(true)
      try {
        const pId = opts?.overrideParti !== undefined ? opts.overrideParti : selectedPartiId
        const dFilter = opts?.overrideDurum !== undefined ? opts.overrideDurum : durumFilter
        const pg = opts?.overridePage !== undefined ? opts.overridePage : page
        const needMeta = opts?.includeMeta !== undefined ? opts.includeMeta : !metaLoadedRef.current || pendingMetaReload

        const params = new URLSearchParams({
          durum: dFilter,
          matchFilter,
          page: String(pg),
          pageSize: '30',
          includeMeta: needMeta ? '1' : '0',
        })
        if (pId) params.set('parti_id', pId)
        if (markaFilter) params.set('marka', markaFilter)
        if (searchQuery) params.set('search', searchQuery)

        const { res, json } = await fetchApiWithRetry(
          `/api/admin/excel-taslak?${params.toString()}`,
          (headers) => ({ method: 'GET', headers }),
          { retries: 2, timeoutMs: 25000, externalSignal: controller.signal }
        )

        if (seq !== loadSeqRef.current) return []

        if (res.status === 503 && json.migrationRequired) {
          setMigrationRequired(true)
          return []
        }
        if (!res.ok) {
          notify('err', json.error || 'Taslaklar yüklenemedi.')
          return []
        }

        const freshItems: DraftItem[] = json.data || []
        setMigrationRequired(false)
        setItems(freshItems)
        setTotal(json.total || 0)
        setTotalPages(json.totalPages || 1)
        if (json.matchCounts) {
          setMatchCounts(json.matchCounts)
        }
        if (needMeta) {
          metaLoadedRef.current = true
          setPendingMetaReload(false)
          if (json.partiler) setPartiler(json.partiler)
          if (json.counts) {
            setCounts(json.counts)
            onPendingCountChangeRef.current?.(json.counts.beklemede || 0)
          }
          if (json.markalar) setDraftBrands(json.markalar)
          if (json.existingBrands) setExistingBrands(json.existingBrands)
        }
        setSelectedIds(new Set())

        if (
          !hasAutoSwitchedRef.current &&
          needMeta &&
          !pId &&
          !searchQuery &&
          !markaFilter &&
          dFilter === 'beklemede' &&
          (json.partiler || []).length === 0 &&
          (json.counts?.hepsi || 0) === 0
        ) {
          hasAutoSwitchedRef.current = true
          setView('upload')
        } else if (needMeta) {
          hasAutoSwitchedRef.current = true
        }
        return freshItems
      } catch (err: any) {
        if (err?.name === 'AbortError' || seq !== loadSeqRef.current) {
          return []
        }
        notify('err', 'Sunucuya bağlanılamadı. Bağlantınızı kontrol edip Yenile tuşuna basın.')
        return []
      } finally {
        if (seq === loadSeqRef.current) {
          setLoading(false)
        }
      }
    },
    [fetchApiWithRetry, selectedPartiId, durumFilter, matchFilter, page, markaFilter, searchQuery, pendingMetaReload, notify]
  )

  useEffect(() => {
    if (searchFirstRenderRef.current) {
      searchFirstRenderRef.current = false
      return
    }
    const t = setTimeout(() => {
      setSearchQuery(searchInput)
      setPage(1)
    }, 350)
    return () => clearTimeout(t)
  }, [searchInput])

  useEffect(() => {
    loadDrafts()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPartiId, durumFilter, matchFilter, page, markaFilter, searchQuery, reloadKey])

  // ── Excel Parsing ────────────────────────────────────────
  const updateActiveSheetConfig = useCallback(
    (patch: Partial<SheetConfig>) => {
      if (!activeSheet) return
      const current = sheetConfigsRef.current.get(activeSheet)
      if (!current) return
      const updated: SheetConfig = { ...current, ...patch }
      sheetConfigsRef.current.set(activeSheet, updated)
      setSheetRev((v) => v + 1)
    },
    [activeSheet]
  )

  const syncActiveSheetState = useCallback((sheetName: string) => {
    const cfg = sheetConfigsRef.current.get(sheetName)
    if (!cfg) return
    setActiveSheet(sheetName)
    setRawRows(cfg.rawRows)
    setHeaderRowIdx(cfg.headerRowIdx)
    setColMap(cfg.colMap)
  }, [])

  const parseSheetConfigRows = useCallback(
    (
      sheetName: string,
      cfg: SheetConfig,
      brandIndex: Map<string, string>,
      opts: {
        useSheetBrand: boolean
        fallbackBrand: string
        prependBrand: boolean
        skipDividers: boolean
        discountPct: number | null
        includePhotos: boolean
        currency: ParaBirimiCode
      }
    ) => {
      const mergeMap = new Map<
        string,
        { from: string; to: string; count: number; matchedExisting: boolean }
      >()
      const out: ParsedDraftRow[] = []
      let skippedDividers = 0
      let matchedPhotos = 0

      if (cfg.rawRows.length <= cfg.headerRowIdx + 1 || cfg.colMap.urun_adi === null) {
        return { rows: out, skippedDividers, matchedPhotos, merges: [] as Array<{ from: string; to: string; count: number; matchedExisting: boolean }> }
      }

      const sheetImageMap = opts.includePhotos
        ? embeddedImagesRef.current?.bySheet?.[sheetName]
        : undefined

      for (let i = cfg.headerRowIdx + 1; i < cfg.rawRows.length; i++) {
        const row = cfg.rawRows[i]
        if (!Array.isArray(row)) continue
        const getVal = (idx: number | null) => (idx !== null && idx >= 0 ? row[idx] : undefined)

        const rawUrunAdi = String(getVal(cfg.colMap.urun_adi) ?? '').replace(/\s+/g, ' ').trim()
        if (!rawUrunAdi) continue

        const nonEmptyCellCount = row.reduce<number>(
          (acc, cell) => acc + (String(cell ?? '').trim() ? 1 : 0),
          0
        )
        const urunKodu = String(getVal(cfg.colMap.urun_kodu) ?? '').trim() || null
        const aciklama = String(getVal(cfg.colMap.aciklama) ?? '').trim() || null
        const barkod = String(getVal(cfg.colMap.barkod) ?? '').trim() || null
        const listeParsed = parseExcelPrice(getVal(cfg.colMap.liste_fiyati))
        const bayiParsed = parseExcelPrice(getVal(cfg.colMap.bayi_fiyati))

        if (
          opts.skipDividers &&
          isSectionDividerRow({
            urunAdi: rawUrunAdi,
            urunKodu,
            listeFiyati: listeParsed.amount,
            bayiFiyati: bayiParsed.amount,
            barkod,
            aciklama,
            nonEmptyCellCount,
          })
        ) {
          skippedDividers += 1
          continue
        }

        const excelMarka = String(getVal(cfg.colMap.marka) ?? '').trim()
        const brandCandidate =
          excelMarka ||
          opts.fallbackBrand.trim() ||
          (opts.useSheetBrand && cfg.suggestedBrand ? cfg.suggestedBrand : '')

        const resolved = resolveCanonicalBrand(brandCandidate, brandIndex)
        if (brandCandidate && resolved.canonical && brandCandidate !== resolved.canonical) {
          const k = `${brandCandidate}=>${resolved.canonical}`
          const cur = mergeMap.get(k)
          if (cur) cur.count += 1
          else {
            mergeMap.set(k, {
              from: brandCandidate,
              to: resolved.canonical,
              count: 1,
              matchedExisting: resolved.matchedExisting,
            })
          }
        }

        const finalUrunAdi = composeProductName(
          resolved.canonical || brandCandidate || null,
          rawUrunAdi,
          opts.prependBrand
        )

        const explicitPb = getVal(cfg.colMap.para_birimi)
        const pb = resolveCurrency(
          explicitPb,
          listeParsed.detectedCurrency || bayiParsed.detectedCurrency,
          opts.currency
        )
        const bayiPb = resolveCurrency(explicitPb, bayiParsed.detectedCurrency, pb)
        const finalBayi = calculateDiscountedDealerPrice(
          listeParsed.amount,
          bayiParsed.amount,
          opts.discountPct
        )
        const stokRaw = Number(String(getVal(cfg.colMap.stok_adedi) ?? '').replace(/[^\d]/g, ''))
        const embeddedImage = sheetImageMap
          ? pickRowImage(sheetImageMap[i], cfg.imageColIdx)
          : null
        if (embeddedImage) matchedPhotos += 1

        out.push({
          sheetName,
          satir_no: i + 1,
          urun_kodu: urunKodu,
          marka: resolved.canonical,
          raw_marka: brandCandidate,
          urun_adi: finalUrunAdi,
          aciklama,
          liste_fiyati: listeParsed.amount,
          para_birimi: pb,
          bayi_fiyati: finalBayi,
          bayi_para_birimi: bayiPb,
          stok_adedi: Number.isFinite(stokRaw) ? Math.max(0, Math.round(stokRaw)) : 0,
          barkod,
          embeddedImage,
        })
      }

      return {
        rows: out,
        skippedDividers,
        matchedPhotos,
        merges: Array.from(mergeMap.values()),
      }
    },
    []
  )

  const parseExcelFile = async (file: File) => {
    if (!/\.(xlsx|xls|csv|pdf)$/i.test(file.name)) {
      notify('err', 'Lütfen .xlsx, .xls, .csv veya .pdf dosyası seçiniz.')
      return
    }
    setParsingFile(true)
    setParsingStatus('')
    try {
      const buffer = await file.arrayBuffer()

      // ── PDF Tablo Okuma (Tamamen Tarayıcı İçi, 0 Maliyet) ──
      if (/\.pdf$/i.test(file.name)) {
        setParsingStatus('PDF dosyası hazırlanıyor...')
        const pdfRes = await extractPdfTableRows(buffer, (p, total) => {
          setParsingStatus(`PDF okunuyor (Sayfa ${p}/${total})...`)
        })

        if (pdfRes.totalTextItems === 0 || pdfRes.rows.length === 0) {
          notify(
            'err',
            "Bu PDF'te seçilebilir metin bulunamadı (taranmış resim olabilir). Lütfen metin tabanlı tablo PDF veya Excel (.xlsx) dosyası yükleyin."
          )
          return
        }

        const baseName = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim() || 'PDF Liste'
        const detectedIdx = detectHeaderRow(pdfRes.rows)
        const headers = (pdfRes.rows[detectedIdx] || []).map((c) => String(c ?? '').trim())
        const mapped = autoMapColumns(headers)
        const imageColIdx = detectImageColumn(headers)
        const suggestedBrand = extractBrandFromName(baseName, existingBrands)

        const newConfigs = new Map<string, SheetConfig>()
        newConfigs.set(baseName, {
          rawRows: pdfRes.rows,
          headerRowIdx: detectedIdx,
          colMap: mapped,
          imageColIdx,
          suggestedBrand,
          isCover: false,
          embeddedImageCount: 0,
        })

        embeddedImagesRef.current = null
        setEmbeddedTotalPlacements(0)
        setExtractEmbeddedPhotos(false)
        sheetConfigsRef.current = newConfigs
        setSheetNames([baseName])
        setSelectedSheets(new Set([baseName]))
        setSheetRev((v) => v + 1)
        setActiveSheet(baseName)
        setRawRows(pdfRes.rows)
        setHeaderRowIdx(detectedIdx)
        setColMap(mapped)
        setUseSheetNameAsBrand(false)
        setFixedBrand(suggestedBrand || '')
        setPrependBrandToName(
          mapped.urun_adi !== null &&
            normalizeModelHeaderCheck(headers[mapped.urun_adi]) &&
            mapped.marka === null &&
            Boolean(suggestedBrand)
        )
        setDealerDiscountPct('')
        setSkipDividerRows(true)
        setExcelFileName(file.name)
        setTedarikciAdi(baseName.slice(0, 60))

        notify(
          'ok',
          `PDF okundu (${pdfRes.pageCount} sayfa, ${pdfRes.rows.length} satır — ${
            pdfRes.usedGridMode ? 'Tablo Çizgileri Algılandı' : 'Metin Hizalama Modu'
          }).`
        )
        return
      }

      setParsingStatus('Excel dosyası ve gömülü görseller okunuyor...')
      const [XLSX, embedded] = await Promise.all([
        import('xlsx'),
        extractXlsxEmbeddedImages(buffer),
      ])
      const wb = XLSX.read(buffer, { type: 'array' })
      const names = wb.SheetNames || []
      embeddedImagesRef.current = embedded
      setEmbeddedTotalPlacements(embedded.totalPlacements)
      setExtractEmbeddedPhotos(embedded.totalPlacements > 0)

      const newConfigs = new Map<string, SheetConfig>()
      const autoSelected = new Set<string>()
      let anyMissingBrand = false
      let anyModelAsName = false

      for (const sn of names) {
        const ws = wb.Sheets[sn]
        // raw: false -> Excel'in para birimi hücre biçimlerini ($, €, ₺) ve baştaki sıfırlı kodları korur
        const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
          header: 1,
          defval: '',
          raw: false,
        })
        const detectedIdx = detectHeaderRow(rows)
        const headers = (rows[detectedIdx] || []).map((c) => String(c ?? '').trim())
        const mapped = autoMapColumns(headers)
        const imageColIdx = detectImageColumn(headers)
        const isCover = isCoverSheetName(sn)
        const suggestedBrand = extractBrandFromName(sn, existingBrands)
        const sheetImgMap = embedded.bySheet?.[sn]
        const embeddedImageCount = sheetImgMap
          ? Object.values(sheetImgMap).reduce((sum, arr) => sum + (arr.length > 0 ? 1 : 0), 0)
          : 0

        newConfigs.set(sn, {
          rawRows: rows,
          headerRowIdx: detectedIdx,
          colMap: mapped,
          imageColIdx,
          suggestedBrand,
          isCover,
          embeddedImageCount,
        })

        const hasDataRows = rows.length > detectedIdx + 1
        if (names.length === 1) {
          autoSelected.add(sn)
        } else if (!isCover && mapped.urun_adi !== null && hasDataRows) {
          autoSelected.add(sn)
        }

        if (autoSelected.has(sn)) {
          if (mapped.marka === null && suggestedBrand) anyMissingBrand = true
          if (
            mapped.urun_adi !== null &&
            normalizeModelHeaderCheck(headers[mapped.urun_adi]) &&
            mapped.marka === null &&
            suggestedBrand
          ) {
            anyModelAsName = true
          }
        }
      }

      if (autoSelected.size === 0 && names.length > 0) {
        const firstNonCover = names.find((sn) => !isCoverSheetName(sn)) || names[0]
        autoSelected.add(firstNonCover)
      }

      sheetConfigsRef.current = newConfigs
      setSheetNames(names)
      setSelectedSheets(autoSelected)
      setSheetRev((v) => v + 1)

      const firstActive = names.find((sn) => autoSelected.has(sn)) || names[0] || ''
      if (firstActive) {
        syncActiveSheetState(firstActive)
      }

      setUseSheetNameAsBrand(names.length > 1 && anyMissingBrand)
      setPrependBrandToName(anyModelAsName)
      setFixedBrand('')
      setDealerDiscountPct('')
      setSkipDividerRows(true)
      setExcelFileName(file.name)
      const baseName = file.name.replace(/\.(xlsx|xls|csv)$/i, '').replace(/[_-]+/g, ' ').trim()
      setTedarikciAdi(baseName.slice(0, 60))
    } catch (e: any) {
      notify('err', `Dosya okunamadı: ${e?.message || 'Bilinmeyen hata'}`)
    } finally {
      setParsingFile(false)
      setParsingStatus('')
    }
  }

  const clearSelectedExcel = () => {
    if (importing) return
    sheetConfigsRef.current = new Map()
    embeddedImagesRef.current = null
    setEmbeddedTotalPlacements(0)
    setSelectedSheets(new Set())
    setRawRows([])
    setExcelFileName('')
    setTedarikciAdi('')
    setSheetNames([])
    setActiveSheet('')
    setColMap({ ...EMPTY_COL_MAP })
    setHeaderRowIdx(0)
    setSheetRev((v) => v + 1)
  }

  const applyMappingToAllSheets = () => {
    if (!activeSheet || sheetNames.length <= 1) return
    const src = sheetConfigsRef.current.get(activeSheet)
    if (!src) return
    let updatedCount = 0
    for (const sn of sheetNames) {
      if (sn === activeSheet) continue
      const cfg = sheetConfigsRef.current.get(sn)
      if (!cfg) continue
      sheetConfigsRef.current.set(sn, {
        ...cfg,
        headerRowIdx: src.headerRowIdx,
        colMap: { ...src.colMap },
        imageColIdx: src.imageColIdx,
      })
      updatedCount += 1
    }
    setSheetRev((v) => v + 1)
    notify('ok', `"${activeSheet}" eşleştirmesi ${updatedCount} diğer sekmeye uygulandı.`)
  }

  const handleSheetChange = (sheetName: string) => {
    if (importing) return
    syncActiveSheetState(sheetName)
  }

  const toggleSheetSelected = (sheetName: string) => {
    if (importing) return
    setSelectedSheets((prev) => {
      const next = new Set(prev)
      if (next.has(sheetName)) next.delete(sheetName)
      else next.add(sheetName)
      return next
    })
  }

  const handleHeaderRowChange = (nextIdx: number) => {
    if (importing) return
    setHeaderRowIdx(nextIdx)
    const headers = (rawRows[nextIdx] || []).map((c) => String(c ?? '').trim())
    const nextMap = autoMapColumns(headers)
    const nextImgCol = detectImageColumn(headers)
    setColMap(nextMap)
    updateActiveSheetConfig({ headerRowIdx: nextIdx, colMap: nextMap, imageColIdx: nextImgCol })
  }

  const handleColMapChange = (field: keyof ColumnMapping, value: number | null) => {
    if (importing) return
    setColMap((prev) => {
      const next = { ...prev, [field]: value }
      updateActiveSheetConfig({ colMap: next })
      return next
    })
  }

  const headerOptions = useMemo(() => {
    const headerRow = rawRows[headerRowIdx] || []
    let maxCols = headerRow.length
    const sampleEnd = Math.min(rawRows.length, headerRowIdx + 12)
    for (let i = headerRowIdx + 1; i < sampleEnd; i++) {
      const r = rawRows[i]
      if (Array.isArray(r) && r.length > maxCols) maxCols = r.length
    }
    return Array.from({ length: maxCols }, (_, idx) => {
      const title = String(headerRow[idx] ?? '').trim()
      const colLetter = columnIndexToLetter(idx)
      return {
        idx,
        label: title ? `${colLetter}: ${title}` : `${colLetter} (Sütun ${idx + 1})`,
      }
    })
  }, [rawRows, headerRowIdx])

  const parsedDiscountPct = useMemo(() => {
    const cleaned = dealerDiscountPct.replace(',', '.').trim()
    if (!cleaned) return null
    const n = Number(cleaned)
    return Number.isFinite(n) && n > 0 && n < 100 ? n : null
  }, [dealerDiscountPct])

  const parserOpts = useMemo(
    () => ({
      useSheetBrand: useSheetNameAsBrand,
      fallbackBrand: fixedBrand,
      prependBrand: prependBrandToName,
      skipDividers: skipDividerRows,
      discountPct: parsedDiscountPct,
      includePhotos: extractEmbeddedPhotos,
      currency: defaultCurrency,
    }),
    [
      useSheetNameAsBrand,
      fixedBrand,
      prependBrandToName,
      skipDividerRows,
      parsedDiscountPct,
      extractEmbeddedPhotos,
      defaultCurrency,
    ]
  )

  // Aktif sekme önizlemesi
  const parsedPreview = useMemo(() => {
    // sheetRev dependency keeps ref mutations reactive
    void sheetRev
    const cfg = activeSheet ? sheetConfigsRef.current.get(activeSheet) : undefined
    if (!cfg) {
      return {
        rows: [] as ParsedDraftRow[],
        merges: [] as Array<{ from: string; to: string; count: number; matchedExisting: boolean }>,
        skippedDividers: 0,
        matchedPhotos: 0,
      }
    }
    const brandIndex = buildBrandIndex(existingBrands)
    const res = parseSheetConfigRows(activeSheet, cfg, brandIndex, parserOpts)
    return {
      rows: res.rows,
      merges: res.merges.sort((a, b) => b.count - a.count),
      skippedDividers: res.skippedDividers,
      matchedPhotos: res.matchedPhotos,
    }
  }, [activeSheet, sheetRev, existingBrands, parseSheetConfigRows, parserOpts])

  // Seçili tüm sekmelerin toplam istatistiği (buton + marka birleştirme özeti için)
  const combinedSummary = useMemo(() => {
    void sheetRev
    const targets =
      sheetNames.length > 1
        ? sheetNames.filter((sn) => selectedSheets.has(sn))
        : activeSheet
          ? [activeSheet]
          : []
    const brandIndex = buildBrandIndex(existingBrands)
    const mergeMap = new Map<
      string,
      { from: string; to: string; count: number; matchedExisting: boolean }
    >()
    const sheetCounts: Record<string, { rows: number; photos: number }> = {}
    let totalRows = 0
    let totalPhotos = 0
    let totalSkippedDividers = 0

    for (const sn of sheetNames) {
      const cfg = sheetConfigsRef.current.get(sn)
      if (!cfg) continue
      const res = parseSheetConfigRows(sn, cfg, brandIndex, parserOpts)
      sheetCounts[sn] = { rows: res.rows.length, photos: res.matchedPhotos }
      if (targets.includes(sn)) {
        totalRows += res.rows.length
        totalPhotos += res.matchedPhotos
        totalSkippedDividers += res.skippedDividers
        for (const m of res.merges) {
          const k = `${m.from}=>${m.to}`
          const cur = mergeMap.get(k)
          if (cur) cur.count += m.count
          else mergeMap.set(k, { ...m })
        }
      }
    }

    return {
      selectedCount: targets.length,
      totalRows,
      totalPhotos,
      totalSkippedDividers,
      sheetCounts,
      merges: Array.from(mergeMap.values()).sort((a, b) => b.count - a.count),
    }
  }, [sheetNames, selectedSheets, activeSheet, sheetRev, existingBrands, parseSheetConfigRows, parserOpts])

  // İlk 10 önizleme satırındaki gömülü görseller için geçici Blob URL'leri (otomatik revoke)
  useEffect(() => {
    const created: Record<string, string> = {}
    const mediaBytes = embeddedImagesRef.current?.mediaBytes
    if (extractEmbeddedPhotos && mediaBytes && parsedPreview.rows.length > 0) {
      for (const r of parsedPreview.rows.slice(0, 10)) {
        const mp = r.embeddedImage?.mediaPath
        if (!mp || created[mp]) continue
        const bytes = mediaBytes.get(mp)
        if (!bytes) continue
        const blob = new Blob([bytes as BlobPart], { type: r.embeddedImage!.mimeType })
        created[mp] = URL.createObjectURL(blob)
      }
    }
    setPreviewThumbUrls(created)
    return () => {
      Object.values(created).forEach((url) => {
        try {
          URL.revokeObjectURL(url)
        } catch {}
      })
    }
  }, [parsedPreview.rows, extractEmbeddedPhotos, activeSheet, sheetRev])

  const downloadTemplate = async () => {
    const XLSX = await import('xlsx')
    const sample = [
      {
        'Ürün Kodu': 'PRX915-EU',
        'Marka': 'JBL',
        'Ürün Adı': 'JBL PRX915 15" Aktif Hoparlör',
        'Ürün Açıklaması': '2000W Peak Class-D amfi, DSP kontrol, mobil uygulama desteği.',
        'Liste Fiyatı': 1250,
        'Bayi Fiyatı': 980,
        'Para Birimi': 'USD',
        'Stok Adedi': 6,
        'Barkod': '',
      },
      {
        'Ürün Kodu': 'MG16XU',
        'Marka': 'Yamaha',
        'Ürün Adı': 'Yamaha MG16XU 16 Kanal Efektli Mikser',
        'Ürün Açıklaması': '16 kanal analog mikser, USB ses kartı, SPX efekt motoru.',
        'Liste Fiyatı': 790,
        'Bayi Fiyatı': 640,
        'Para Birimi': 'EUR',
        'Stok Adedi': 4,
        'Barkod': '',
      },
    ]
    const ws = XLSX.utils.json_to_sheet(sample)
    ws['!cols'] = [
      { wch: 16 },
      { wch: 16 },
      { wch: 40 },
      { wch: 52 },
      { wch: 14 },
      { wch: 14 },
      { wch: 13 },
      { wch: 12 },
      { wch: 16 },
    ]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Ürün Listesi')
    XLSX.writeFile(wb, 'Akdag_Urun_Yukleme_Sablonu.xlsx')
  }

  const handleStartImport = async () => {
    const targetSheets =
      sheetNames.length > 1
        ? sheetNames.filter((sn) => selectedSheets.has(sn))
        : activeSheet
          ? [activeSheet]
          : []

    if (targetSheets.length === 0) {
      notify('err', 'Lütfen aktarılacak en az bir sayfa (sekme) seçin.')
      return
    }

    const brandIndex = buildBrandIndex(existingBrands)
    const collectedRows: ParsedDraftRow[] = []
    for (const sn of targetSheets) {
      const cfg = sheetConfigsRef.current.get(sn)
      if (!cfg) continue
      const res = parseSheetConfigRows(sn, cfg, brandIndex, parserOpts)
      collectedRows.push(...res.rows)
    }

    if (collectedRows.length === 0) {
      notify(
        'err',
        'Aktarılacak geçerli satır bulunamadı. Ürün Adı / MODEL sütununu eşleştirdiğinizden emin olun.'
      )
      return
    }

    setImporting(true)
    try {
      // 1) Gömülü Excel fotoğraflarını sıkıştırıp yükle (tekilleştirilmiş mediaPath + concurrency 4)
      const uploadedUrlByMedia = new Map<string, string>()
      let failedImageCount = 0
      const mediaBytes = embeddedImagesRef.current?.mediaBytes
      if (extractEmbeddedPhotos && mediaBytes) {
        const uniqueMedia: Array<{ mediaPath: string; mimeType: string; ext: string }> = []
        const seenMedia = new Set<string>()
        for (const row of collectedRows) {
          const ref = row.embeddedImage
          if (ref && !seenMedia.has(ref.mediaPath) && mediaBytes.has(ref.mediaPath)) {
            seenMedia.add(ref.mediaPath)
            uniqueMedia.push({
              mediaPath: ref.mediaPath,
              mimeType: ref.mimeType,
              ext: ref.ext,
            })
          }
        }

        if (uniqueMedia.length > 0) {
          setImportProgress({ stage: 'photos', done: 0, total: uniqueMedia.length })
          let donePhotos = 0
          let cursor = 0
          const concurrency = 3

          const worker = async () => {
            while (cursor < uniqueMedia.length) {
              const item = uniqueMedia[cursor++]
              try {
                const rawBytes = mediaBytes.get(item.mediaPath)
                if (!rawBytes) continue
                const origFile = new File(
                  [rawBytes as BlobPart],
                  `excel-${Date.now()}.${item.ext || 'png'}`,
                  { type: item.mimeType || 'image/png' }
                )
                let uploadFile: File = origFile
                try {
                  // useWebWorker: false -> CDN'den harici worker script indirmeye çalışıp donmasını önler
                  const compressedBlob = await withTimeout(
                    imageCompression(origFile, {
                      maxSizeMB: 0.25,
                      maxWidthOrHeight: 1200,
                      useWebWorker: false,
                      fileType: 'image/webp',
                      initialQuality: 0.82,
                    }),
                    10000,
                    'Görsel sıkıştırma'
                  )
                  uploadFile = new File([compressedBlob], `excel-${Date.now()}.webp`, {
                    type: 'image/webp',
                  })
                } catch {
                  // Sıkıştırma başarısız veya zaman aşımı olursa orijinal dosyayla devam et
                }
                const isWebp =
                  uploadFile.type === 'image/webp' ||
                  uploadFile.name.toLowerCase().endsWith('.webp')
                const ext = isWebp ? 'webp' : item.ext || 'png'
                const path = `urunler/excel_${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`

                let uploadedOk = false
                for (let upTry = 0; upTry < 2; upTry++) {
                  try {
                    const { error } = await withTimeout<{ error: unknown }>(
                      supabase.storage.from('urun-fotograflari').upload(path, uploadFile, {
                        contentType: isWebp ? 'image/webp' : uploadFile.type || 'image/png',
                      }),
                      20000,
                      'Görsel yükleme'
                    )
                    if (!error) {
                      const { data } = supabase.storage.from('urun-fotograflari').getPublicUrl(path)
                      uploadedUrlByMedia.set(item.mediaPath, data.publicUrl)
                      uploadedOk = true
                      break
                    }
                  } catch {
                    if (upTry === 0) await sleep(600)
                  }
                }
                if (!uploadedOk) failedImageCount += 1
              } catch {
                failedImageCount += 1
              } finally {
                donePhotos += 1
                setImportProgress({
                  stage: 'photos',
                  done: donePhotos,
                  total: uniqueMedia.length,
                })
              }
            }
          }

          await Promise.all(
            Array.from({ length: Math.min(concurrency, uniqueMedia.length) }, () => worker())
          )
        }
      }

      // 2) Satırları güvenli 75'lik parçalarla ve otomatik retry ile API'ye gönder
      const payloadRows = collectedRows.map((row) => {
        const photoUrl = row.embeddedImage
          ? uploadedUrlByMedia.get(row.embeddedImage.mediaPath)
          : undefined
        return {
          satir_no: row.satir_no,
          urun_kodu: row.urun_kodu,
          marka: row.marka,
          urun_adi: row.urun_adi,
          aciklama: row.aciklama,
          liste_fiyati: row.liste_fiyati,
          para_birimi: row.para_birimi,
          bayi_fiyati: row.bayi_fiyati,
          bayi_para_birimi: row.bayi_para_birimi,
          stok_adedi: row.stok_adedi,
          barkod: row.barkod,
          fotograflar: photoUrl ? [photoUrl] : [],
        }
      })

      setImportProgress({ stage: 'rows', done: 0, total: payloadRows.length })
      const chunkSize = 75
      let partiId: string | null = null
      let insertedTotal = 0
      let skippedDupTotal = 0
      let skippedExistingTotal = 0

      for (let i = 0; i < payloadRows.length; i += chunkSize) {
        const chunk = payloadRows.slice(i, i + chunkSize)
        const { res, json } = await fetchApiWithRetry(
          '/api/admin/excel-taslak',
          (headers) => ({
            method: 'POST',
            headers,
            body: JSON.stringify({
              action: 'import',
              parti_id: partiId,
              dosya_adi: excelFileName || 'Excel Listesi.xlsx',
              tedarikci_adi: tedarikciAdi.trim() || null,
              varsayilan_para_birimi: defaultCurrency,
              toplam_satir: payloadRows.length,
              skip_existing_draft_codes: skipExistingCodes,
              skip_existing_products: skipExistingProducts,
              rows: chunk,
            }),
          }),
          { retries: 3, timeoutMs: 30000 }
        )
        if (!res.ok) {
          throw new Error(json.error || `Aktarım sırasında hata oluştu (HTTP ${res.status}).`)
        }
        partiId = json.parti_id
        insertedTotal += json.inserted ?? chunk.length
        skippedDupTotal += json.skipped_duplicates ?? 0
        skippedExistingTotal += json.skipped_existing_products ?? 0
        setImportProgress({
          stage: 'rows',
          done: Math.min(payloadRows.length, i + chunk.length),
          total: payloadRows.length,
        })
      }

      const photoNote =
        uploadedUrlByMedia.size > 0
          ? ` (${uploadedUrlByMedia.size} gömülü fotoğraf yüklendi${failedImageCount > 0 ? `, ${failedImageCount} atlandı` : ''})`
          : failedImageCount > 0
            ? ` (${failedImageCount} fotoğraf yüklenemedi)`
            : ''
      const dupNote = skippedDupTotal > 0 ? ` (${skippedDupTotal} mükerrer kod atlandı)` : ''
      const exNote =
        skippedExistingTotal > 0 ? ` (${skippedExistingTotal} sitede zaten var, atlandı)` : ''
      notify(
        'ok',
        `${insertedTotal} ürün taslak havuzuna aktarıldı${photoNote}${dupNote}${exNote}! Şimdi kategori seçip yayınlayabilirsiniz.`
      )
      sheetConfigsRef.current = new Map()
      embeddedImagesRef.current = null
      setEmbeddedTotalPlacements(0)
      setSelectedSheets(new Set())
      setRawRows([])
      setExcelFileName('')
      setTedarikciAdi('')
      setSheetNames([])
      setActiveSheet('')
      setPendingMetaReload(true)
      setSelectedPartiId(partiId || '')
      setDurumFilter('beklemede')
      setMatchFilter('all')
      setPage(1)
      setView('drafts')
      setReloadKey((k) => k + 1)
    } catch (e: any) {
      notify('err', e?.message || 'Excel aktarımı başarısız.')
    } finally {
      setImporting(false)
      setImportProgress(null)
    }
  }

  // ── Toplu İşlemler ───────────────────────────────────────
  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const allSelected = items.length > 0 && items.every((i) => selectedIds.has(i.id))
  const toggleAll = () => {
    if (allSelected) setSelectedIds(new Set())
    else setSelectedIds(new Set(items.map((i) => i.id)))
  }

  const handleBulkCategory = async () => {
    if (selectedIds.size === 0 || !bulkAna) {
      notify('err', 'Önce ürün seçip ana kategori belirleyin.')
      return
    }
    setBulkBusy(true)
    try {
      const { res, json } = await fetchApiWithRetry(
        '/api/admin/excel-taslak',
        (headers) => ({
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            ids: Array.from(selectedIds),
            bulk_kategori: bulkAna.name,
            bulk_alt_kategori: bulkAlt?.name || null,
            bulk_urun_tipi: bulkTip?.name || null,
          }),
        })
      )
      if (!res.ok) throw new Error(json.error || 'Kategori atanamadı.')
      notify('ok', `${selectedIds.size} ürüne kategori atandı.`)
      setPendingMetaReload(true)
      setReloadKey((k) => k + 1)
    } catch (e: any) {
      notify('err', e?.message || 'Toplu işlem başarısız.')
    } finally {
      setBulkBusy(false)
    }
  }

  const handleBulkPriceOnly = async () => {
    if (selectedIds.size === 0) return
    if (
      !confirm(
        `Seçili ${selectedIds.size} taslaktan sitede eşleşenlerin YALNIZCA fiyatı güncellensin mi? (Fotoğraflara, kategorilere, açıklamalara ve stoklara dokunulmaz.)`
      )
    )
      return
    setBulkBusy(true)
    try {
      const { res, json } = await fetchApiWithRetry(
        '/api/admin/excel-taslak',
        (headers) => ({
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'update_price_only',
            ids: Array.from(selectedIds),
          }),
        }),
        { retries: 2, timeoutMs: 55000 }
      )
      if (!res.ok) throw new Error(json.error || 'Fiyat güncelleme başarısız.')
      const skipMsg = json.skipped?.length ? ` (${json.skipped.length} atlandı — eşleşmedi veya fiyat boş)` : ''
      notify('ok', `${json.updated_count} ürünün sadece fiyatı güncellendi${skipMsg}.`)
      onPublishedRef.current?.()
      setPendingMetaReload(true)
      setReloadKey((k) => k + 1)
    } catch (e: any) {
      notify('err', e?.message || 'Fiyat güncelleme hatası.')
    } finally {
      setBulkBusy(false)
    }
  }

  const handleUpdateAllMatchedPrices = async () => {
    if (matchCounts.mevcut <= 0) return
    if (
      !confirm(
        `Bu filtredeki sitede eşleşen ${matchCounts.mevcut} ürünün YALNIZCA fiyatları güncellensin mi?\n\n• Fotoğraflar, kategoriler, açıklamalar, SEO linkleri ve stoklar KORUNUR.\n• Sadece geçerli fiyatı (>0) olan ürünler güncellenip taslaktan düşülür.`
      )
    )
      return
    setBulkBusy(true)
    try {
      const { res, json } = await fetchApiWithRetry(
        '/api/admin/excel-taslak',
        (headers) => ({
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'update_price_only',
            update_all_matched: true,
            parti_id: selectedPartiId || undefined,
            marka: markaFilter || undefined,
            search: searchQuery || undefined,
          }),
        }),
        { retries: 2, timeoutMs: 60000 }
      )
      if (!res.ok) throw new Error(json.error || 'Toplu fiyat güncelleme başarısız.')
      const skipMsg = json.skipped?.length ? ` (${json.skipped.length} atlandı — fiyat boş/geçersiz)` : ''
      notify('ok', `${json.updated_count} ürünün fiyatı güncellendi (fotoğraf & kategori korundu)${skipMsg}.`)
      onPublishedRef.current?.()
      setPendingMetaReload(true)
      setReloadKey((k) => k + 1)
    } catch (e: any) {
      notify('err', e?.message || 'Toplu fiyat güncelleme hatası.')
    } finally {
      setBulkBusy(false)
    }
  }

  const handleQuickPriceOnlyRow = async (item: DraftItem) => {
    if (!item.existing_product || item.liste_fiyati === null || item.liste_fiyati <= 0) {
      notify('err', 'Sadece fiyat güncellemek için geçerli liste fiyatı gerekli.')
      return
    }
    setBulkBusy(true)
    try {
      const { res, json } = await fetchApiWithRetry(
        '/api/admin/excel-taslak',
        (headers) => ({
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'update_price_only',
            id: item.id,
            target_product_id: item.existing_product?.id,
          }),
        })
      )
      if (!res.ok) throw new Error(json.error || 'Fiyat güncellenemedi.')
      if (json.skipped?.length > 0) throw new Error(json.skipped[0].reason || 'Güncelleme atlandı.')
      notify('ok', `"${item.urun_adi}" fiyatı güncellendi (fotoğraf & kategori korundu).`)
      onPublishedRef.current?.()
      setPendingMetaReload(true)
      setReloadKey((k) => k + 1)
    } catch (e: any) {
      notify('err', e?.message || 'Fiyat güncelleme hatası.')
    } finally {
      setBulkBusy(false)
    }
  }

  const handleBulkPublish = async () => {
    if (selectedIds.size === 0) return
    if (!confirm(`Seçili ${selectedIds.size} taslak ürünü sitede yayınlamak istiyor musunuz? (Kategorisi ve fiyatı hazır olanlar yayınlanır.)`)) return
    setBulkBusy(true)
    try {
      const { res, json } = await fetchApiWithRetry(
        '/api/admin/excel-taslak',
        (headers) => ({
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'publish',
            ids: Array.from(selectedIds),
            update_if_exists: true,
          }),
        }),
        { retries: 2, timeoutMs: 55000 }
      )
      if (!res.ok) throw new Error(json.error || 'Yayınlama başarısız.')
      const skipMsg = json.skipped?.length ? ` (${json.skipped.length} atlandı — kategori/fiyat eksik)` : ''
      notify('ok', `${json.published_count} yeni eklendi, ${json.updated_count} güncellendi${skipMsg}.`)
      onPublishedRef.current?.()
      setPendingMetaReload(true)
      setReloadKey((k) => k + 1)
    } catch (e: any) {
      notify('err', e?.message || 'Toplu yayınlama hatası.')
    } finally {
      setBulkBusy(false)
    }
  }

  const handleBulkStatus = async (nextStatus: 'yoksayildi' | 'beklemede') => {
    if (selectedIds.size === 0) return
    setBulkBusy(true)
    try {
      const { res, json } = await fetchApiWithRetry(
        '/api/admin/excel-taslak',
        (headers) => ({
          method: 'PATCH',
          headers,
          body: JSON.stringify({ ids: Array.from(selectedIds), durum: nextStatus }),
        })
      )
      if (!res.ok) throw new Error(json.error || 'Durum güncellenemedi.')
      notify('ok', nextStatus === 'yoksayildi' ? `${selectedIds.size} ürün yoksayıldı.` : `${selectedIds.size} ürün bekleyenlere alındı.`)
      setPendingMetaReload(true)
      setReloadKey((k) => k + 1)
    } catch (e: any) {
      notify('err', e?.message || 'Hata oluştu.')
    } finally {
      setBulkBusy(false)
    }
  }

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return
    if (!confirm(`Seçili ${selectedIds.size} taslak kalıcı olarak silinsin mi? (Yayındaki ürünlere dokunulmaz.)`)) return
    setBulkBusy(true)
    try {
      const { res, json } = await fetchApiWithRetry(
        '/api/admin/excel-taslak',
        (headers) => ({
          method: 'DELETE',
          headers,
          body: JSON.stringify({ ids: Array.from(selectedIds) }),
        })
      )
      if (!res.ok) throw new Error(json.error || 'Silme başarısız.')
      notify('ok', `${selectedIds.size} taslak silindi.`)
      setPendingMetaReload(true)
      setReloadKey((k) => k + 1)
    } catch (e: any) {
      notify('err', e?.message || 'Hata oluştu.')
    } finally {
      setBulkBusy(false)
    }
  }

  const handleDeleteParti = async (p: PartiRow) => {
    if (!confirm(`"${p.tedarikci_adi || p.dosya_adi}" listesine ait TÜM taslaklar silinsin mi? (Yayına alınmış ürünler sitede kalır.)`)) return
    try {
      const { res, json } = await fetchApiWithRetry(
        '/api/admin/excel-taslak',
        (headers) => ({
          method: 'DELETE',
          headers,
          body: JSON.stringify({ parti_id: p.id }),
        })
      )
      if (!res.ok) throw new Error(json.error || 'Liste silinemedi.')
      notify('ok', 'Liste silindi.')
      setPendingMetaReload(true)
      if (selectedPartiId === p.id) {
        setSelectedPartiId('')
        setPage(1)
      } else {
        setReloadKey((k) => k + 1)
      }
    } catch (e: any) {
      notify('err', e?.message || 'Hata oluştu.')
    }
  }

  // Object URL bellek sızıntısını önlemek için temizleme yardımcısı
  const clearNewPhotos = useCallback(() => {
    setNewPhotos((prev) => {
      prev.forEach((e) => {
        try {
          URL.revokeObjectURL(e.preview)
        } catch {}
      })
      return []
    })
    setCoverNewPreview(null)
  }, [])

  const closeEditModal = useCallback(() => {
    clearNewPhotos()
    setEditing(null)
  }, [clearNewPhotos])

  // ── Tekli Düzenleme / Fotoğraf / Yayınlama Modalı ────────
  const openEditModal = useCallback((item: DraftItem) => {
    clearNewPhotos()
    setEditing(item)
    setEdAd(item.urun_adi || '')
    setEdKod(item.urun_kodu || '')
    setEdMarka(item.marka || '')
    setEdAciklama(item.aciklama || '')
    setEdListe(item.liste_fiyati !== null && item.liste_fiyati !== undefined ? String(item.liste_fiyati) : '')
    const pb = normalizeParaBirimi(item.para_birimi, 'USD')
    setEdPb(pb)
    setEdBayi(item.bayi_fiyati !== null && item.bayi_fiyati !== undefined && item.bayi_fiyati > 0 ? String(item.bayi_fiyati) : '')
    setEdBayiPb(normalizeParaBirimi(item.bayi_para_birimi, pb))
    setEdStok(String(item.stok_adedi ?? 0))
    setEdBarkod(item.barkod || '')
    setEdRaf(item.raf_kodu || '')
    const cats = findCategoryNodes(item.kategori, item.alt_kategori, item.urun_tipi)
    setEdAna(cats.ana)
    setEdAlt(cats.alt)
    setEdTip(cats.tip)
    setEdPhotos(Array.isArray(item.fotograflar) ? item.fotograflar : [])
    setCoverNewPreview(null)
    setSuggestedImages([])
    setEdUpdateExisting(true)
    setModalErr('')
  }, [clearNewPhotos])

  const processModalPhotos = async (files: File[]) => {
    const remaining = Math.max(0, 10 - (edPhotos.length + newPhotos.length))
    for (const file of files.slice(0, remaining)) {
      if (file.size > 20 * 1024 * 1024) {
        setModalErr(`"${file.name}" dosyası 20MB sınırını aşıyor.`)
        continue
      }
      const preview = URL.createObjectURL(file)
      setNewPhotos((p) => [...p, { file, preview, compressing: true }])
      try {
        const blob = await withTimeout(
          imageCompression(file, {
            maxSizeMB: 0.4,
            maxWidthOrHeight: 1600,
            useWebWorker: false,
            fileType: 'image/webp',
            initialQuality: 0.8,
          }),
          10000,
          'Görsel sıkıştırma'
        )
        const compressed = new File([blob], file.name.replace(/\.[^/.]+$/, '.webp'), {
          type: 'image/webp',
        })
        setNewPhotos((p) =>
          p.map((entry) =>
            entry.preview === preview ? { ...entry, file: compressed, compressing: false } : entry
          )
        )
      } catch {
        setNewPhotos((p) =>
          p.map((entry) => (entry.preview === preview ? { ...entry, compressing: false } : entry))
        )
      }
    }
  }

  const fetchSuggestions = async () => {
    const q = `${edMarka} ${edKod} ${edAd}`.trim()
    if (q.length < 3) return
    setIsScraping(true)
    setSuggestedImages([])
    try {
      const headers = await getAuthHeaders()
      const res = await fetch('/api/scrape-image', {
        method: 'POST',
        headers,
        body: JSON.stringify({ query: q }),
      })
      const json = await res.json()
      if (Array.isArray(json.images)) setSuggestedImages(json.images)
    } catch {}
    setIsScraping(false)
  }

  const addSuggested = async (url: string) => {
    try {
      const res = await fetch(url)
      const blob = await res.blob()
      const file = new File([blob], `suggested-${Date.now()}.jpg`, { type: blob.type || 'image/jpeg' })
      await processModalPhotos([file])
      setSuggestedImages((p) => p.filter((x) => x !== url))
    } catch {
      setModalErr('Bu görsel eklenemedi (kaynak site engellemiş olabilir). Görseli indirip sürükleyerek bırakabilirsiniz.')
    }
  }

  const uploadPendingPhotos = async (): Promise<string[]> => {
    const uploaded: Array<{ preview: string; url: string }> = []
    for (const entry of newPhotos) {
      const isWebp = entry.file.type === 'image/webp' || entry.file.name.toLowerCase().endsWith('.webp')
      const ext = isWebp ? 'webp' : 'jpg'
      const path = `urunler/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`

      let publicUrl: string | null = null
      let lastErr: string | null = null
      for (let upTry = 0; upTry < 2; upTry++) {
        try {
          const { error } = await withTimeout<{ error: { message?: string } | null }>(
            supabase.storage.from('urun-fotograflari').upload(path, entry.file, {
              contentType: isWebp ? 'image/webp' : entry.file.type || 'image/jpeg',
            }),
            20000,
            'Fotoğraf yükleme'
          )
          if (!error) {
            const { data } = supabase.storage.from('urun-fotograflari').getPublicUrl(path)
            publicUrl = data.publicUrl
            break
          }
          lastErr = error.message || 'Yükleme hatası'
        } catch (err: any) {
          lastErr = err?.message || 'Bağlantı hatası'
        }
        if (upTry === 0) await sleep(600)
      }

      if (!publicUrl) {
        throw new Error(
          `Fotoğraf yüklenemedi (${entry.file.name}): ${lastErr || 'Bağlantı hatası'}. Lütfen tekrar deneyin.`
        )
      }
      uploaded.push({ preview: entry.preview, url: publicUrl })
    }

    if (coverNewPreview) {
      const coverItem = uploaded.find((u) => u.preview === coverNewPreview)
      if (coverItem) {
        const otherUrls = uploaded.filter((u) => u.preview !== coverNewPreview).map((u) => u.url)
        return [coverItem.url, ...edPhotos, ...otherUrls]
      }
    }
    return [...edPhotos, ...uploaded.map((u) => u.url)]
  }

  const handleSaveDraftOnly = async () => {
    if (!editing) return
    setModalBusy(true)
    setModalErr('')
    try {
      const finalPhotos = await uploadPendingPhotos()
      const { res, json } = await fetchApiWithRetry(
        '/api/admin/excel-taslak',
        (headers) => ({
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            id: editing.id,
            urun_adi: edAd.trim(),
            urun_kodu: edKod.trim() || null,
            marka: edMarka.trim() || null,
            aciklama: edAciklama.trim() || null,
            liste_fiyati: edListe.trim() === '' ? null : Number(edListe),
            para_birimi: edPb,
            bayi_fiyati: edBayi.trim() === '' ? null : Number(edBayi),
            bayi_para_birimi: edBayiPb,
            stok_adedi: Math.max(0, Math.round(Number(edStok) || 0)),
            barkod: edBarkod.trim() || null,
            raf_kodu: edRaf.trim() || null,
            kategori: edAna?.name || null,
            alt_kategori: edAlt?.name || null,
            urun_tipi: edTip?.name || null,
            fotograflar: finalPhotos,
          }),
        })
      )
      if (!res.ok) throw new Error(json.error || 'Taslak kaydedilemedi.')
      notify('ok', 'Taslak güncellendi (henüz yayına alınmadı).')
      closeEditModal()
      setPendingMetaReload(true)
      setReloadKey((k) => k + 1)
    } catch (e: any) {
      setModalErr(e?.message || 'Kayıt hatası.')
    } finally {
      setModalBusy(false)
    }
  }

  const handlePriceOnlyModal = async () => {
    if (!editing || !editing.existing_product) return
    const listeNum = Number(edListe)
    if (edListe.trim() === '' || !Number.isFinite(listeNum) || listeNum <= 0) {
      setModalErr('Sadece fiyat güncellemek için 0’dan büyük geçerli bir liste fiyatı giriniz.')
      return
    }
    setModalBusy(true)
    setModalErr('')
    try {
      const { res, json } = await fetchApiWithRetry(
        '/api/admin/excel-taslak',
        (headers) => ({
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'update_price_only',
            id: editing.id,
            target_product_id: editing.existing_product?.id,
            liste_fiyati: listeNum,
            para_birimi: edPb,
            bayi_fiyati: edBayi.trim() === '' ? null : Number(edBayi),
            bayi_para_birimi: edBayiPb,
            barkod: edBarkod.trim() || null,
            urun_kodu: edKod.trim() || null,
          }),
        })
      )
      if (!res.ok) throw new Error(json.error || 'Fiyat güncellenemedi.')
      if (json.skipped?.length > 0) {
        throw new Error(json.skipped[0].reason || 'Güncelleme atlandı.')
      }
      notify('ok', `"${editing.existing_product.ad}" fiyatı güncellendi (fotoğraf & kategori korundu)!`)
      onPublishedRef.current?.()
      closeEditModal()
      setPendingMetaReload(true)
      setReloadKey((k) => k + 1)
    } catch (e: any) {
      setModalErr(e?.message || 'Fiyat güncelleme hatası.')
    } finally {
      setModalBusy(false)
    }
  }

  const handlePublishCurrent = async (goNext: boolean) => {
    if (!editing) return
    if (!edAd.trim()) {
      setModalErr('Ürün adı zorunludur.')
      return
    }
    if (!edAna) {
      setModalErr('Yayınlamak için en az bir Ana Kategori seçmelisiniz.')
      return
    }
    const listeNum = Number(edListe)
    if (edListe.trim() === '' || !Number.isFinite(listeNum) || listeNum < 0) {
      setModalErr('Geçerli bir liste fiyatı giriniz.')
      return
    }

    setModalBusy(true)
    setModalErr('')
    try {
      const publishedId = editing.id
      const finalPhotos = await uploadPendingPhotos()
      const { res, json } = await fetchApiWithRetry(
        '/api/admin/excel-taslak',
        (headers) => ({
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'publish',
            id: publishedId,
            urun_adi: edAd.trim(),
            urun_kodu: edKod.trim() || null,
            marka: edMarka.trim() || null,
            aciklama: edAciklama.trim() || edAd.trim(),
            liste_fiyati: listeNum,
            para_birimi: edPb,
            bayi_fiyati: edBayi.trim() === '' ? null : Number(edBayi),
            bayi_para_birimi: edBayiPb,
            stok_adedi: Math.max(0, Math.round(Number(edStok) || 0)),
            barkod: edBarkod.trim() || null,
            raf_kodu: edRaf.trim() || null,
            kategori: edAna.name,
            alt_kategori: edAlt?.name || null,
            urun_tipi: edTip?.name || null,
            fotograflar: finalPhotos,
            update_if_exists: edUpdateExisting,
          }),
        })
      )
      if (!res.ok) throw new Error(json.error || 'Yayınlanamadı.')
      if (json.skipped?.length > 0) {
        throw new Error(json.skipped[0].reason || 'Yayınlama atlandı.')
      }

      const savedCat = { ana: edAna.name, alt: edAlt?.name || null, tip: edTip?.name || null }
      setLastCategory(savedCat)
      try {
        localStorage.setItem(LAST_CAT_STORAGE_KEY, JSON.stringify(savedCat))
      } catch {}

      notify(
        'ok',
        json.updated_count > 0
          ? `"${edAd.trim()}" sitede güncellendi!`
          : `"${edAd.trim()}" sitede yayına alındı!`
      )
      onPublishedRef.current?.()
      if (goNext) {
        const freshList = await loadDrafts({ includeMeta: true })
        const nextPending = freshList.find((x) => x.durum === 'beklemede' && x.id !== publishedId) || null
        if (nextPending) {
          openEditModal(nextPending)
        } else {
          closeEditModal()
        }
      } else {
        closeEditModal()
        setPendingMetaReload(true)
        setReloadKey((k) => k + 1)
      }
    } catch (e: any) {
      setModalErr(e?.message || 'Yayınlama hatası.')
    } finally {
      setModalBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* Toast */}
      {toast && (
        <div
          className={`fixed top-5 right-5 z-[120] max-w-md px-4 py-3 rounded-xl border shadow-2xl text-xs font-semibold flex items-center gap-2 ${
            toast.type === 'ok'
              ? 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-950/95 border-rose-500/40 text-rose-200'
          }`}
        >
          {toast.type === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Migration Uyarısı */}
      {migrationRequired && (
        <div className="bg-amber-500/10 border border-amber-500/35 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="text-amber-400 flex-shrink-0 mt-0.5" size={20} />
            <div className="text-xs text-amber-100 leading-relaxed">
              <div className="font-display font-bold uppercase tracking-wider text-amber-300 mb-1">
                Tek Seferlik Veritabanı Kurulumu Gerekli
              </div>
              Excel taslak havuzu tabloları henüz oluşturulmamış. Lütfen proje klasöründeki{' '}
              <code className="bg-black/40 border border-white/10 px-1.5 py-0.5 rounded font-mono text-amber-300">
                excel-import-migration.sql
              </code>{' '}
              dosyasını Supabase SQL Editor&apos;de çalıştırın.
            </div>
          </div>
          <button
            type="button"
            onClick={() => loadDrafts()}
            className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 flex-shrink-0"
          >
            <RefreshCw size={14} /> Tekrar Kontrol Et
          </button>
        </div>
      )}

      {/* Üst Başlık ve Görünüm Değiştirici */}
      <div className="bg-[#141414] border border-white/10 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <FileSpreadsheet size={20} />
          </div>
          <div>
            <h2 className="font-display font-bold text-base sm:text-lg uppercase tracking-wider text-white">
              Excel Toplu Ürün Aktarım &amp; Onay Stüdyosu
            </h2>
            <p className="text-xs text-white/45">
              Binlerce ürünlü firma listelerini taslak havuzuna aktarın, kaldığınız yerden fotoğraf &amp; kategori ekleyip yayınlayın.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setView('drafts')}
            className={`px-4 py-2.5 rounded-xl text-xs font-display font-bold uppercase tracking-wider border transition-all ${
              view === 'drafts'
                ? 'bg-brand-red border-brand-red text-white shadow-lg shadow-brand-red/20'
                : 'bg-[#1A1A1A] border-white/10 text-white/65 hover:text-white'
            }`}
          >
            Bekleyen Taslaklar ({counts.beklemede})
          </button>
          <button
            type="button"
            onClick={() => setView('upload')}
            className={`px-4 py-2.5 rounded-xl text-xs font-display font-bold uppercase tracking-wider border flex items-center gap-1.5 transition-all ${
              view === 'upload'
                ? 'bg-emerald-600 border-emerald-500 text-white'
                : 'bg-[#1A1A1A] border-white/10 text-white/65 hover:text-white'
            }`}
          >
            <Upload size={14} /> Yeni Excel Yükle
          </button>
          <button
            type="button"
            onClick={downloadTemplate}
            className="px-3.5 py-2.5 rounded-xl text-xs font-semibold border border-white/10 bg-white/5 hover:bg-white/10 text-white/80 flex items-center gap-1.5"
            title="Örnek sütun başlıklarıyla boş şablon indir"
          >
            <Download size={14} /> Şablon
          </button>
        </div>
      </div>

      {/* ════════════════════════════════════════════════════ */}
      {/* GÖRÜNÜM 1: YENİ EXCEL YÜKLEME SİHİRBAZI              */}
      {/* ════════════════════════════════════════════════════ */}
      {view === 'upload' && (
        <div className="space-y-4">
          {/* Dosya Sürükle-Bırak Alanı */}
          <div
            onDragOver={(e) => {
              e.preventDefault()
              if (!importing && !parsingFile) setExcelDragging(true)
            }}
            onDragLeave={() => setExcelDragging(false)}
            onDrop={(e) => {
              e.preventDefault()
              setExcelDragging(false)
              if (importing || parsingFile) return
              const f = e.dataTransfer?.files?.[0]
              if (f) parseExcelFile(f)
            }}
            onClick={() => {
              if (!importing && !parsingFile) excelInputRef.current?.click()
            }}
            className={`border-2 border-dashed rounded-2xl p-8 text-center transition-all ${
              importing || parsingFile
                ? 'opacity-60 cursor-not-allowed border-white/10 bg-[#141414]'
                : excelDragging
                  ? 'border-emerald-400 bg-emerald-500/10 scale-[1.01] cursor-pointer'
                  : 'border-white/15 bg-[#141414] hover:border-emerald-500/50 cursor-pointer'
            }`}
          >
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-400 mx-auto mb-3">
              <FileSpreadsheet size={24} />
            </div>
            <p className="text-sm font-bold text-white flex items-center justify-center gap-2 flex-wrap">
              {parsingFile ? (
                <>
                  <Loader2 size={16} className="animate-spin text-emerald-400" />
                  {parsingStatus || 'Dosya okunuyor...'}
                </>
              ) : excelFileName ? (
                <>
                  <span>
                    Seçili Dosya: {excelFileName} ({sheetNames.length} sayfa
                    {embeddedTotalPlacements > 0 ? ` • ${embeddedTotalPlacements} gömülü görsel` : ''})
                  </span>
                  {!importing && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        clearSelectedExcel()
                      }}
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300"
                    >
                      Listeyi Temizle
                    </button>
                  )}
                </>
              ) : (
                'Excel (.xlsx, .xls, .csv) veya Tablo PDF (.pdf) dosyasını buraya sürükleyin veya tıklayın'
              )}
            </p>
            <p className="text-xs text-white/40 mt-1">
              Ürün Kodu, Marka, Ürün Adı, Açıklama, Liste Fiyatı ve Bayi Fiyatı otomatik algılanır. Markalar büyük/küçük harf duyarsız birleştirilir. (Tablo çizgili PDF&apos;ler sıfır maliyetle tarayıcıda okunur.)
            </p>
            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.pdf"
              className="hidden"
              disabled={importing || parsingFile}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) parseExcelFile(f)
                e.target.value = ''
              }}
            />
          </div>

          {sheetNames.length > 0 && (
            <div className="bg-[#141414] border border-white/10 rounded-2xl p-5 space-y-5">
              {/* Liste Ayarları */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="md:col-span-2">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-white/50 block mb-1">
                    Tedarikçi / Liste Adı
                  </label>
                  <input
                    type="text"
                    value={tedarikciAdi}
                    onChange={(e) => setTedarikciAdi(e.target.value)}
                    placeholder="Örn: Zuhal Müzik 2026 Fiyat Listesi"
                    className="input-dark rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-white/50 block mb-1">
                    Varsayılan Para Birimi
                  </label>
                  <select
                    value={defaultCurrency}
                    onChange={(e) => setDefaultCurrency(normalizeParaBirimi(e.target.value, 'USD'))}
                    className="input-dark rounded-xl text-sm"
                  >
                    {PARA_BIRIMLERI.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.symbol} {p.value}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-white/50 block mb-1">
                    Başlık Satırı
                  </label>
                  <select
                    value={headerRowIdx}
                    disabled={importing || rawRows.length === 0}
                    onChange={(e) => handleHeaderRowChange(Number(e.target.value))}
                    className="input-dark rounded-xl text-sm disabled:opacity-40"
                  >
                    {Array.from({ length: Math.min(Math.max(rawRows.length, 1), 30) }).map((_, i) => (
                      <option key={i} value={i}>
                        Satır {i + 1}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {sheetNames.length > 1 && (
                <div className="bg-[#1A1A1A] border border-white/5 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-white/70 font-bold uppercase tracking-wider">
                      Sayfalar / Markalar ({selectedSheets.size}/{sheetNames.length} seçili)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const next = new Set<string>()
                          sheetNames.forEach((sn) => {
                            if (!isCoverSheetName(sn)) next.add(sn)
                          })
                          setSelectedSheets(next)
                        }}
                        className="text-[11px] px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-white/75 border border-white/10"
                      >
                        Tümünü Seç
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedSheets(new Set())}
                        className="text-[11px] px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-white/60 border border-white/10"
                      >
                        Temizle
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {sheetNames.map((sn) => {
                      const isActive = activeSheet === sn
                      const isChecked = selectedSheets.has(sn)
                      const sc = combinedSummary.sheetCounts[sn]
                      return (
                        <div
                          key={sn}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs transition-all ${
                            isActive
                              ? 'bg-emerald-600/25 border-emerald-400 text-white'
                              : isChecked
                                ? 'bg-[#141414] border-emerald-500/35 text-white/90'
                                : 'bg-[#141414] border-white/10 text-white/50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSheetSelected(sn)}
                            className="rounded border-white/25 cursor-pointer"
                            title="Aktarıma dahil et"
                          />
                          <button
                            type="button"
                            onClick={() => handleSheetChange(sn)}
                            className="font-semibold flex items-center gap-1.5"
                          >
                            <span>{sn}</span>
                            {sc && sc.rows > 0 && (
                              <span className="text-[10px] text-white/55 font-mono">
                                ({sc.rows})
                              </span>
                            )}
                            {sc && sc.photos > 0 && extractEmbeddedPhotos && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-300 font-mono">
                                <ImageIcon size={10} />
                                {sc.photos}
                              </span>
                            )}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Sütun Eşleştirme */}
              {rawRows.length === 0 ? (
                <div className="bg-amber-500/10 border border-amber-500/25 rounded-xl p-4 text-xs text-amber-200 flex items-center gap-2">
                  <AlertTriangle size={16} className="text-amber-400 flex-shrink-0" />
                  <span>
                    <strong>{activeSheet}</strong> sekmesinde okunabilir satır bulunamadı. Yukarıdan başka bir sekme seçebilirsiniz.
                  </span>
                </div>
              ) : (
                <div className="bg-[#1A1A1A] border border-white/5 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-display font-bold uppercase tracking-wider text-white flex items-center gap-2 flex-wrap">
                      <Layers size={14} className="text-brand-red" />
                      Sütun Eşleştirme {sheetNames.length > 1 ? `— ${activeSheet}` : ''}
                      {sheetNames.length > 1 && !selectedSheets.has(activeSheet) && (
                        <span className="text-[10px] font-semibold normal-case tracking-normal bg-white/10 text-white/60 px-2 py-0.5 rounded-full">
                          Bu sayfa aktarıma dahil değil — sadece önizleme
                        </span>
                      )}
                    </div>
                    {sheetNames.length > 1 && (
                      <button
                        type="button"
                        disabled={importing}
                        onClick={applyMappingToAllSheets}
                        className="text-[11px] font-semibold px-3 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 disabled:opacity-40"
                      >
                        Bu Eşleştirmeyi Tüm Sekmelere Uygula
                      </button>
                    )}
                  </div>
                  {colMap.urun_adi === null && (
                    <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2 text-[11px] text-amber-200 flex items-center gap-2">
                      <AlertTriangle size={14} className="text-amber-400 flex-shrink-0" />
                      <span>
                        Bu sekmede <strong>Ürün Adı</strong> sütunu otomatik bulunamadı. Aşağıdan doğru <strong>Başlık Satırı</strong>nı veya <strong>Ürün Adı / MODEL</strong> sütununu elle seçin.
                      </span>
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {FIELD_LABELS.map((f) => (
                      <div key={f.key}>
                        <label className="text-[11px] text-white/60 block mb-1">
                          {f.label} {f.required && <span className="text-brand-red">*</span>}
                        </label>
                        <select
                          value={colMap[f.key] === null ? '' : String(colMap[f.key])}
                          disabled={importing}
                          onChange={(e) => {
                            const v = e.target.value === '' ? null : Number(e.target.value)
                            handleColMapChange(f.key, v)
                          }}
                          className="input-dark rounded-lg text-xs disabled:opacity-40"
                        >
                          <option value="">— Kullanma —</option>
                          {headerOptions.map((opt) => (
                            <option key={opt.idx} value={opt.idx}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Akıllı İsteğe Bağlı Seçenekler */}
              <div className="bg-[#1A1A1A] border border-white/5 rounded-xl p-4 space-y-3">
                <div className="text-xs font-display font-bold uppercase tracking-wider text-white flex items-center gap-2">
                  <Sparkles size={14} className="text-sky-400" />
                  Akıllı Aktarım Seçenekleri (Opsiyonel)
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-white/80">
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useSheetNameAsBrand}
                      onChange={(e) => setUseSheetNameAsBrand(e.target.checked)}
                      className="rounded border-white/20 mt-0.5"
                    />
                    <span>
                      Marka sütunu boşsa sekme adını marka yap{' '}
                      <span className="text-white/45">(örn: AKG RETAIL → AKG)</span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={prependBrandToName}
                      onChange={(e) => setPrependBrandToName(e.target.checked)}
                      className="rounded border-white/20 mt-0.5"
                    />
                    <span>
                      Markayı ürün adının başına ekle{' '}
                      <span className="text-white/45">(örn: K52 → AKG K52)</span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={skipDividerRows}
                      onChange={(e) => setSkipDividerRows(e.target.checked)}
                      className="rounded border-white/20 mt-0.5"
                    />
                    <span>
                      Ara başlık satırlarını (HEADPHONES vb.) otomatik atla
                      {combinedSummary.totalSkippedDividers > 0 && (
                        <span className="ml-1.5 text-amber-300 font-semibold">
                          ({combinedSummary.totalSkippedDividers} atlandı)
                        </span>
                      )}
                    </span>
                  </label>
                  {embeddedTotalPlacements > 0 && (
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={extractEmbeddedPhotos}
                        onChange={(e) => setExtractEmbeddedPhotos(e.target.checked)}
                        className="rounded border-white/20 mt-0.5"
                      />
                      <span>
                        Excel&apos;deki gömülü fotoğrafları otomatik çıkar ve yükle{' '}
                        <span className="text-emerald-400 font-semibold">
                          ({combinedSummary.totalPhotos} eşleşti)
                        </span>
                      </span>
                    </label>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/5">
                  <div>
                    <label className="text-[11px] text-white/55 block mb-1">
                      Sabit Marka (opsiyonel — sadece marka hücresi boşsa)
                    </label>
                    <input
                      type="text"
                      list="akdag-existing-brands-upload"
                      value={fixedBrand}
                      onChange={(e) => setFixedBrand(e.target.value)}
                      placeholder="Örn: AKG"
                      className="input-dark rounded-lg text-xs"
                    />
                    <datalist id="akdag-existing-brands-upload">
                      {existingBrands.map((b) => (
                        <option key={b} value={b} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="text-[11px] text-white/55 block mb-1">
                      Bayi İskontosu % (opsiyonel — sadece Bayi Fiyatı boşsa)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="99"
                      step="0.5"
                      value={dealerDiscountPct}
                      onChange={(e) => setDealerDiscountPct(e.target.value)}
                      placeholder="Örn: 20 (boş bırakılabilir)"
                      className="input-dark rounded-lg text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Marka Normalizasyon / Birleştirme Özeti */}
              {combinedSummary.merges.length > 0 && (
                <div className="bg-sky-500/10 border border-sky-500/25 rounded-xl p-4 space-y-2">
                  <div className="text-xs font-bold text-sky-300 flex items-center gap-1.5">
                    <Sparkles size={14} />
                    Otomatik Marka Birleştirme Önizlemesi ({combinedSummary.merges.length} yazım düzeltildi)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {combinedSummary.merges.slice(0, 20).map((m, idx) => (
                      <span
                        key={idx}
                        className="text-[11px] bg-black/35 border border-sky-500/25 px-2.5 py-1 rounded-lg text-sky-200 inline-flex items-center gap-1.5"
                      >
                        <span className="line-through text-white/45">{m.from}</span>
                        <ArrowRight size={10} className="text-sky-400" />
                        <span className="font-bold text-white">{m.to}</span>
                        <span className="text-[10px] text-sky-400">
                          ({m.count} • {m.matchedExisting ? 'Mevcut' : 'Birleşti'})
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* İlk 10 Satır Önizleme */}
              <div className="overflow-x-auto border border-white/10 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#1A1A1A] text-white/55 uppercase text-[10px]">
                    <tr>
                      {extractEmbeddedPhotos && parsedPreview.matchedPhotos > 0 && (
                        <th className="px-3 py-2 w-14">Görsel</th>
                      )}
                      <th className="px-3 py-2">Kod</th>
                      <th className="px-3 py-2">Marka</th>
                      <th className="px-3 py-2">Ürün Adı</th>
                      <th className="px-3 py-2">Liste Fiyatı</th>
                      <th className="px-3 py-2">Bayi Fiyatı</th>
                      <th className="px-3 py-2">Stok</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {parsedPreview.rows.slice(0, 10).map((r, idx) => {
                      const thumbUrl =
                        r.embeddedImage && extractEmbeddedPhotos
                          ? previewThumbUrls[r.embeddedImage.mediaPath]
                          : undefined
                      return (
                        <tr key={idx} className="hover:bg-white/5">
                          {extractEmbeddedPhotos && parsedPreview.matchedPhotos > 0 && (
                            <td className="px-3 py-1.5">
                              {thumbUrl ? (
                                <img
                                  src={thumbUrl}
                                  alt=""
                                  className="w-9 h-9 rounded-lg object-contain bg-white border border-white/15"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-white/25">
                                  <ImageIcon size={13} />
                                </div>
                              )}
                            </td>
                          )}
                          <td className="px-3 py-2 font-mono text-white/60">{r.urun_kodu || '—'}</td>
                          <td className="px-3 py-2 font-semibold text-sky-300">{r.marka || '—'}</td>
                          <td className="px-3 py-2 max-w-sm">
                            <div className="text-white font-medium truncate" title={r.urun_adi}>
                              {r.urun_adi}
                            </div>
                            {(r.aciklama || r.barkod) && (
                              <div className="flex items-center gap-2 mt-0.5 text-[10px] text-white/45 min-w-0">
                                {r.aciklama && (
                                  <span className="truncate" title={r.aciklama}>
                                    {r.aciklama}
                                  </span>
                                )}
                                {r.barkod && (
                                  <span className="font-mono bg-white/5 px-1.5 py-0.5 rounded flex-shrink-0 text-white/55">
                                    {r.barkod}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono text-white/90">
                            {r.liste_fiyati !== null ? `${r.liste_fiyati} ${r.para_birimi}` : '—'}
                          </td>
                          <td className="px-3 py-2 font-mono text-emerald-400">
                            {r.bayi_fiyati !== null ? `${r.bayi_fiyati} ${r.bayi_para_birimi}` : '—'}
                          </td>
                          <td className="px-3 py-2 text-white/60">{r.stok_adedi}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {/* Aktarım Butonu & Progress */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                <div className="space-y-1.5">
                  <label className="flex items-center gap-2 text-xs text-white/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={skipExistingCodes}
                      onChange={(e) => setSkipExistingCodes(e.target.checked)}
                      className="rounded border-white/20"
                    />
                    Bekleyen taslaklarda aynı ürün kodu varsa atla (mükerreri önle)
                  </label>
                  <label className="flex items-center gap-2 text-xs text-amber-200/90 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={skipExistingProducts}
                      onChange={(e) => setSkipExistingProducts(e.target.checked)}
                      className="rounded border-white/20"
                    />
                    Sitede zaten olan ürünleri hiç taslağa alma (yalnızca yeni ürünleri aktar)
                  </label>
                  <div className="text-xs text-white/60">
                    {sheetNames.length > 1 ? (
                      <>
                        <strong className="text-white">{combinedSummary.selectedCount}</strong> sekmeden toplam{' '}
                        <strong className="text-white">{combinedSummary.totalRows}</strong> geçerli ürün
                      </>
                    ) : (
                      <>
                        Toplam <strong className="text-white">{combinedSummary.totalRows}</strong> geçerli ürün
                      </>
                    )}
                    {extractEmbeddedPhotos && combinedSummary.totalPhotos > 0 && (
                      <>
                        {' '}
                        ve <strong className="text-emerald-400">{combinedSummary.totalPhotos}</strong> gömülü fotoğraf
                      </>
                    )}{' '}
                    taslak havuzuna eklenecek. (Siteye hemen yayınlanmaz — kategori ekleyip onayladıkça yayınlanır.)
                  </div>
                </div>
                <button
                  type="button"
                  disabled={importing || combinedSummary.totalRows === 0}
                  onClick={handleStartImport}
                  className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-display font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  {importing ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      {importProgress
                        ? importProgress.stage === 'photos'
                          ? `Fotoğraflar yükleniyor (${importProgress.done}/${importProgress.total})...`
                          : `Taslaklar aktarılıyor (${importProgress.done}/${importProgress.total})...`
                        : 'Aktarılıyor...'}
                    </>
                  ) : (
                    <>
                      <Upload size={15} />
                      {combinedSummary.totalRows} Ürünü
                      {extractEmbeddedPhotos && combinedSummary.totalPhotos > 0
                        ? ` (${combinedSummary.totalPhotos} Fotoğraflı)`
                        : ''}{' '}
                      Taslak Havuzuna Aktar
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════════════════ */}
      {/* GÖRÜNÜM 2: BEKLEYEN TASLAKLAR ÇALIŞMA MASASI         */}
      {/* ════════════════════════════════════════════════════ */}
      {view === 'drafts' && (
        <div className="space-y-4">
          {/* Yüklenen Firma Listeleri (Partiler) */}
          {partiler.length > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => {
                  setSelectedPartiId('')
                  setPage(1)
                  setPendingMetaReload(true)
                }}
                className={`px-3.5 py-2.5 rounded-xl border text-left text-xs whitespace-nowrap flex-shrink-0 ${
                  !selectedPartiId
                    ? 'bg-white text-slate-900 border-white font-bold'
                    : 'bg-[#141414] border-white/10 text-white/70 hover:text-white'
                }`}
              >
                Tüm Listeler ({partiler.length})
              </button>
              {partiler.map((p) => {
                const active = selectedPartiId === p.id
                const done = p.yayinlanan_sayisi
                const pct = p.toplam_satir > 0 ? Math.min(100, Math.round((done / p.toplam_satir) * 100)) : 0
                return (
                  <div
                    key={p.id}
                    className={`rounded-xl border px-3.5 py-2 flex items-center gap-3 flex-shrink-0 min-w-[210px] ${
                      active
                        ? 'bg-brand-red/15 border-brand-red/50 text-white'
                        : 'bg-[#141414] border-white/10 text-white/75'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPartiId(p.id)
                        setPage(1)
                        setPendingMetaReload(true)
                      }}
                      className="text-left flex-1 min-w-0"
                    >
                      <div className="text-xs font-bold truncate max-w-[170px]">
                        {p.tedarikci_adi || p.dosya_adi}
                      </div>
                      <div className="text-[10px] text-white/50 mt-0.5">
                        {done}/{p.toplam_satir} yayınlandı • {p.bekleyen_sayisi} bekliyor
                      </div>
                      <div className="w-full h-1 bg-white/10 rounded-full mt-1 overflow-hidden">
                        <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteParti(p)}
                      className="p-1.5 rounded-lg text-white/30 hover:text-rose-400 hover:bg-rose-500/10"
                      title="Bu listeyi sil"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                )
              })}
            </div>
          )}

          {/* Durum Sekmeleri & Arama */}
          <div className="bg-[#141414] border border-white/10 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'beklemede' as const, label: `Bekleyenler (${counts.beklemede})` },
                { id: 'yayinlandi' as const, label: `Yayınlananlar (${counts.yayinlandi})` },
                { id: 'yoksayildi' as const, label: `Yoksayılanlar (${counts.yoksayildi})` },
                { id: 'hepsi' as const, label: `Tümü (${counts.hepsi})` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setDurumFilter(t.id)
                    setPage(1)
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider border ${
                    durumFilter === t.id
                      ? t.id === 'beklemede'
                        ? 'bg-brand-red border-brand-red text-white'
                        : t.id === 'yayinlandi'
                          ? 'bg-emerald-600 border-emerald-500 text-white'
                          : 'bg-white text-slate-900 border-white'
                      : 'bg-[#1A1A1A] border-white/10 text-white/55 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* 3 Katmanlı Eşleşme Filtresi: Yeni vs Sitede Var */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/5">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all' as const, label: `Tüm Kayıtlar (${matchCounts.yeni + matchCounts.mevcut})` },
                  { id: 'new' as const, label: `Sadece Yeni Ürünler (${matchCounts.yeni})` },
                  { id: 'existing' as const, label: `Sitede Var — Fiyat Güncelle (${matchCounts.mevcut})` },
                ].map((mf) => (
                  <button
                    key={mf.id}
                    type="button"
                    onClick={() => {
                      setMatchFilter(mf.id)
                      setPage(1)
                    }}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-all ${
                      matchFilter === mf.id
                        ? mf.id === 'existing'
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                          : mf.id === 'new'
                            ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                            : 'bg-white/15 border-white/30 text-white'
                        : 'bg-[#1A1A1A] border-white/10 text-white/50 hover:text-white'
                    }`}
                  >
                    {mf.label}
                  </button>
                ))}
              </div>
              {durumFilter === 'beklemede' && matchCounts.mevcut > 0 && (
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={handleUpdateAllMatchedPrices}
                  className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
                >
                  <RefreshCw size={12} /> Tüm Eşleşenlerin ({matchCounts.mevcut}) Sadece Fiyatını Güncelle
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
              <div className="relative md:col-span-2">
                <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-red" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Ürün adı, kodu, marka veya barkod ara..."
                  className="input-dark rounded-xl pl-10 text-sm"
                />
              </div>
              <select
                value={markaFilter}
                onChange={(e) => {
                  setMarkaFilter(e.target.value)
                  setPage(1)
                }}
                className="input-dark rounded-xl text-xs"
              >
                <option value="">Tüm Markalar ({draftBrands.length})</option>
                {draftBrands.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => loadDrafts({ includeMeta: true })}
                className="px-4 py-2.5 rounded-xl bg-[#1A1A1A] hover:bg-white/10 border border-white/10 text-xs font-semibold text-white/80 flex items-center justify-center gap-1.5"
              >
                <RefreshCw size={14} className={loading ? 'animate-spin text-brand-red' : ''} />
                Yenile
              </button>
            </div>
          </div>

          {/* Toplu İşlem Barı */}
          {selectedIds.size > 0 && (
            <div className="bg-[#1A1A1F] border border-brand-red/40 rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-white">
                  <span className="text-brand-red">{selectedIds.size}</span> taslak seçildi
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={handleBulkPriceOnly}
                    className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
                    title="Fotoğraf, kategori ve açıklamalara dokunmadan sadece fiyatları güncelle"
                  >
                    <RefreshCw size={13} /> Sadece Fiyat Güncelle
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={handleBulkPublish}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <CheckCircle2 size={14} /> Seçilenleri Yayınla
                  </button>
                  {durumFilter === 'yoksayildi' ? (
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => handleBulkStatus('beklemede')}
                      className="px-3.5 py-2 rounded-xl bg-sky-600/25 border border-sky-500/40 text-sky-200 text-xs font-bold"
                    >
                      Bekleyenlere Al
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => handleBulkStatus('yoksayildi')}
                      className="px-3.5 py-2 rounded-xl bg-white/10 text-white/80 text-xs font-bold flex items-center gap-1"
                    >
                      <EyeOff size={13} /> Yoksay
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={handleBulkDelete}
                    className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-300 text-xs font-bold"
                  >
                    Sil
                  </button>
                </div>
              </div>

              {/* Toplu 3 Seviyeli Kategori Atama */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-white/10">
                <select
                  value={bulkAna?.slug || ''}
                  onChange={(e) => {
                    setBulkAna(NEW_KATEGORI_HIYERARSI.find((k) => k.slug === e.target.value) || null)
                    setBulkAlt(null)
                    setBulkTip(null)
                  }}
                  className="input-dark rounded-lg text-xs"
                >
                  <option value="">Ana Kategori Seç...</option>
                  {NEW_KATEGORI_HIYERARSI.map((k) => (
                    <option key={k.slug} value={k.slug}>
                      {k.name}
                    </option>
                  ))}
                </select>
                <select
                  value={bulkAlt?.slug || ''}
                  disabled={!bulkAna}
                  onChange={(e) => {
                    setBulkAlt(bulkAna?.children?.find((a) => a.slug === e.target.value) || null)
                    setBulkTip(null)
                  }}
                  className="input-dark rounded-lg text-xs disabled:opacity-40"
                >
                  <option value="">Alt Kategori...</option>
                  {(bulkAna?.children || []).map((a) => (
                    <option key={a.slug} value={a.slug}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <select
                  value={bulkTip?.slug || ''}
                  disabled={!bulkAlt}
                  onChange={(e) => {
                    setBulkTip(bulkAlt?.children?.find((t) => t.slug === e.target.value) || null)
                  }}
                  className="input-dark rounded-lg text-xs disabled:opacity-40"
                >
                  <option value="">3. Seviye Tip...</option>
                  {(bulkAlt?.children || []).map((t) => (
                    <option key={t.slug} value={t.slug}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={bulkBusy || !bulkAna}
                  onClick={handleBulkCategory}
                  className="px-4 py-2 rounded-lg bg-brand-red hover:bg-brand-red-dark disabled:opacity-40 text-white text-xs font-bold uppercase tracking-wider"
                >
                  Toplu Kategori Ata
                </button>
              </div>
            </div>
          )}

          {/* Taslak Tablosu */}
          {loading ? (
            <div className="bg-[#141414] border border-white/10 rounded-2xl p-16 flex flex-col items-center justify-center gap-3">
              <Loader2 size={28} className="animate-spin text-brand-red" />
              <span className="text-xs text-white/40 uppercase tracking-widest font-bold">
                Taslaklar Yükleniyor...
              </span>
            </div>
          ) : items.length === 0 ? (
            <div className="bg-[#141414] border border-white/10 rounded-2xl p-14 text-center space-y-3">
              <FileSpreadsheet size={32} className="mx-auto text-white/25" />
              <div className="text-sm font-bold text-white/75">
                {durumFilter === 'beklemede'
                  ? 'Bekleyen Excel taslağı yok!'
                  : 'Bu filtrede kayıt bulunamadı.'}
              </div>
              <button
                type="button"
                onClick={() => setView('upload')}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5"
              >
                <Upload size={14} /> Yeni Excel Listesi Yükle
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="bg-[#141414] border border-white/10 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#1A1A1A] text-white/50 uppercase text-[10px] border-b border-white/10">
                      <tr>
                        <th className="px-3 py-3 w-10">
                          <input
                            type="checkbox"
                            checked={allSelected}
                            onChange={toggleAll}
                            className="rounded border-white/20"
                          />
                        </th>
                        <th className="px-3 py-3">Ürün</th>
                        <th className="px-3 py-3">Marka</th>
                        <th className="px-3 py-3">Liste / Bayi</th>
                        <th className="px-3 py-3">Kategori</th>
                        <th className="px-3 py-3">Foto</th>
                        <th className="px-3 py-3 text-right">İşlem</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {items.map((item) => {
                        const photoCount = item.fotograflar?.length || 0
                        return (
                          <tr key={item.id} className="hover:bg-white/5 transition-colors">
                            <td className="px-3 py-3">
                              <input
                                type="checkbox"
                                checked={selectedIds.has(item.id)}
                                onChange={() => toggleOne(item.id)}
                                className="rounded border-white/20"
                              />
                            </td>
                            <td className="px-3 py-3 max-w-sm">
                              <div className="font-bold text-white line-clamp-1">
                                {item.urun_adi}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px]">
                                {item.urun_kodu && (
                                  <span className="font-mono text-white/55 bg-white/5 px-1.5 py-0.5 rounded">
                                    {item.urun_kodu}
                                  </span>
                                )}
                                {item.existing_product && (
                                  <span
                                    className="text-amber-300 bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 rounded font-semibold"
                                    title={`Eşleşen canlı ürün: ${item.existing_product.ad}`}
                                  >
                                    Sitede Var • {MATCH_LABEL[item.existing_product.matched_by || 'model_kodu']}
                                  </span>
                                )}
                                {item.durum === 'yayinlandi' && (
                                  <span className="text-emerald-400 bg-emerald-500/15 px-1.5 py-0.5 rounded font-bold">
                                    Yayında
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-3 font-semibold text-sky-300 whitespace-nowrap">
                              {item.marka || '—'}
                            </td>
                            <td className="px-3 py-3 font-mono whitespace-nowrap">
                              {(() => {
                                const ex = item.existing_product
                                const diffPct = ex
                                  ? computePriceDiffPct(
                                      ex.fiyat,
                                      ex.para_birimi,
                                      item.liste_fiyati,
                                      item.para_birimi
                                    )
                                  : null
                                return (
                                  <>
                                    <div className="text-white flex items-center gap-1.5">
                                      <span>
                                        {item.liste_fiyati !== null
                                          ? `${item.liste_fiyati} ${item.para_birimi}`
                                          : '—'}
                                      </span>
                                      {diffPct !== null && diffPct !== 0 && (
                                        <span
                                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                            diffPct > 0
                                              ? 'bg-rose-500/20 text-rose-300'
                                              : 'bg-emerald-500/20 text-emerald-300'
                                          }`}
                                        >
                                          {diffPct > 0 ? `+${diffPct}%` : `${diffPct}%`}
                                        </span>
                                      )}
                                    </div>
                                    {ex && ex.fiyat !== null && (
                                      <div className="text-[10px] text-amber-300/80">
                                        Eski: {ex.fiyat} {ex.para_birimi || ''}
                                      </div>
                                    )}
                                    {item.bayi_fiyati !== null && item.bayi_fiyati > 0 && (
                                      <div className="text-emerald-400 text-[10px]">
                                        Bayi: {item.bayi_fiyati} {item.bayi_para_birimi}
                                      </div>
                                    )}
                                  </>
                                )
                              })()}
                            </td>
                            <td className="px-3 py-3 text-[11px] max-w-[180px]">
                              {item.kategori ? (
                                <span className="text-white/80 line-clamp-1">
                                  {item.kategori}
                                  {item.alt_kategori ? ` › ${item.alt_kategori}` : ''}
                                </span>
                              ) : (
                                <span className="text-amber-400/90 font-semibold">Seçilmedi</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              {photoCount > 0 ? (
                                <div className="inline-flex items-center gap-2">
                                  <img
                                    src={item.fotograflar[0]}
                                    alt=""
                                    className="w-9 h-9 rounded-lg object-contain bg-white border border-white/15 flex-shrink-0"
                                  />
                                  <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
                                    <ImageIcon size={12} /> {photoCount}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-white/30">Yok</span>
                              )}
                            </td>
                            <td className="px-3 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {item.existing_product &&
                                  item.durum !== 'yayinlandi' &&
                                  item.liste_fiyati !== null &&
                                  item.liste_fiyati > 0 && (
                                    <button
                                      type="button"
                                      disabled={bulkBusy}
                                      onClick={() => handleQuickPriceOnlyRow(item)}
                                      className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[10px] uppercase tracking-wider disabled:opacity-40"
                                      title="Fotoğraf ve kategoriye dokunmadan sadece fiyatı güncelle"
                                    >
                                      Fiyat Güncelle
                                    </button>
                                  )}
                                <button
                                  type="button"
                                  onClick={() => openEditModal(item)}
                                  className="px-3 py-1.5 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white font-bold text-[11px] uppercase tracking-wider"
                                >
                                  {item.durum === 'yayinlandi' ? 'Düzenle' : 'Fotoğraf & Onayla'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Sayfalama */}
              {totalPages > 1 && (
                <div className="bg-[#141414] border border-white/10 rounded-xl p-3 flex items-center justify-between text-xs">
                  <span className="text-white/50">
                    Sayfa <strong className="text-white">{page}</strong> / {totalPages} — Toplam{' '}
                    <strong className="text-white">{total}</strong> kayıt
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-white/75 disabled:opacity-30 flex items-center gap-1"
                    >
                      <ChevronLeft size={14} /> Önceki
                    </button>
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-white/75 disabled:opacity-30 flex items-center gap-1"
                    >
                      Sonraki <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════════════════ */}
      {/* FOTOĞRAF, KATEGORİ & ONAY MODALI                     */}
      {/* ════════════════════════════════════════════════════ */}
      {editing && (
        <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#141414] border border-white/15 rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 bg-[#1A1A1A]">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-display font-bold text-sm uppercase tracking-wider text-white">
                    Ürün İnceleme, Fotoğraf &amp; Yayınla
                  </h3>
                  {editing.urun_kodu && (
                    <span className="font-mono text-[10px] bg-white/10 px-2 py-0.5 rounded text-white/70">
                      {editing.urun_kodu}
                    </span>
                  )}
                </div>
                <p className="text-xs text-white/45 truncate mt-0.5">{editing.urun_adi}</p>
              </div>
              <button
                type="button"
                onClick={closeEditModal}
                className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-white/60 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-5 custom-scrollbar">
              {editing.existing_product && (
                <div className="bg-amber-500/10 border border-amber-500/35 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-200">
                  <div className="flex items-start gap-2">
                    <AlertTriangle size={16} className="text-amber-400 flex-shrink-0 mt-0.5" />
                    <div>
                      <div>
                        Bu ürün <strong>{MATCH_LABEL[editing.existing_product.matched_by || 'model_kodu']}</strong> ile sitede zaten kayıtlı:{' '}
                        <strong>{editing.existing_product.ad}</strong> ({editing.existing_product.foto_sayisi} fotoğraf).
                      </div>
                      {editing.existing_product.fiyat !== null && (
                        <div className="text-[11px] text-amber-300/90 font-mono mt-0.5">
                          Sitedeki Fiyat: {editing.existing_product.fiyat} {editing.existing_product.para_birimi || ''} → Listedeki: {edListe || '—'} {edPb}
                        </div>
                      )}
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer whitespace-nowrap font-semibold">
                    <input
                      type="checkbox"
                      checked={edUpdateExisting}
                      onChange={(e) => setEdUpdateExisting(e.target.checked)}
                    />
                    Mevcut ürünü güncelle
                  </label>
                </div>
              )}

              {/* Temel Bilgiler */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="text-xs text-white/70 block mb-1">
                    Ürün Adı <span className="text-brand-red">*</span>
                  </label>
                  <input
                    type="text"
                    value={edAd}
                    onChange={(e) => setEdAd(e.target.value)}
                    className="input-dark rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs text-white/70 block mb-1">Marka (Otomatik Eşleşir)</label>
                  <input
                    type="text"
                    list="akdag-existing-brands"
                    value={edMarka}
                    onChange={(e) => setEdMarka(e.target.value)}
                    className="input-dark rounded-xl text-sm"
                    placeholder="Örn: JBL"
                  />
                  <datalist id="akdag-existing-brands">
                    {existingBrands.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <label className="text-xs text-white/70 block mb-1">Ürün Açıklaması</label>
                <textarea
                  rows={3}
                  value={edAciklama}
                  onChange={(e) => setEdAciklama(e.target.value)}
                  className="input-dark rounded-xl text-sm resize-none"
                  placeholder="Boş bırakılırsa ürün adı kullanılır."
                />
              </div>

              {/* Kategori Hiyerarşisi */}
              <div className="bg-[#1A1A1A] border border-white/5 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-display font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
                    <Layers size={13} className="text-brand-red" />
                    Kategori <span className="text-brand-red">*</span>
                  </span>
                  {lastCategory && (
                    <button
                      type="button"
                      onClick={() => {
                        const nodes = findCategoryNodes(lastCategory.ana, lastCategory.alt, lastCategory.tip)
                        setEdAna(nodes.ana)
                        setEdAlt(nodes.alt)
                        setEdTip(nodes.tip)
                      }}
                      className="text-[11px] px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-300 hover:bg-sky-500/25 font-semibold"
                    >
                      Son Kategoriyi Uygula: {lastCategory.ana}
                      {lastCategory.alt ? ` › ${lastCategory.alt}` : ''}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <select
                    value={edAna?.slug || ''}
                    onChange={(e) => {
                      setEdAna(NEW_KATEGORI_HIYERARSI.find((k) => k.slug === e.target.value) || null)
                      setEdAlt(null)
                      setEdTip(null)
                    }}
                    className="input-dark rounded-lg text-xs"
                  >
                    <option value="">Ana Kategori Seç...</option>
                    {NEW_KATEGORI_HIYERARSI.map((k) => (
                      <option key={k.slug} value={k.slug}>
                        {k.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={edAlt?.slug || ''}
                    disabled={!edAna}
                    onChange={(e) => {
                      setEdAlt(edAna?.children?.find((a) => a.slug === e.target.value) || null)
                      setEdTip(null)
                    }}
                    className="input-dark rounded-lg text-xs disabled:opacity-40"
                  >
                    <option value="">Alt Kategori...</option>
                    {(edAna?.children || []).map((a) => (
                      <option key={a.slug} value={a.slug}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={edTip?.slug || ''}
                    disabled={!edAlt}
                    onChange={(e) => {
                      setEdTip(edAlt?.children?.find((t) => t.slug === e.target.value) || null)
                    }}
                    className="input-dark rounded-lg text-xs disabled:opacity-40"
                  >
                    <option value="">3. Seviye Tip...</option>
                    {(edAlt?.children || []).map((t) => (
                      <option key={t.slug} value={t.slug}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Fiyatlar & Kodlar */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-white/70 block mb-1">
                    Liste Fiyatı <span className="text-brand-red">*</span>
                  </label>
                  <div className="flex">
                    <select
                      value={edPb}
                      onChange={(e) => {
                        const next = normalizeParaBirimi(e.target.value, 'USD')
                        if (edBayiPb === edPb) setEdBayiPb(next)
                        setEdPb(next)
                      }}
                      className="input-dark rounded-l-xl rounded-r-none border-r-0 w-24 text-xs"
                    >
                      {PARA_BIRIMLERI.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.symbol} {p.value}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      value={edListe}
                      onChange={(e) => setEdListe(e.target.value)}
                      className="input-dark rounded-r-xl rounded-l-none text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs text-white/70 block mb-1">Bayi Fiyatı</label>
                  <div className="flex">
                    <select
                      value={edBayiPb}
                      onChange={(e) => setEdBayiPb(normalizeParaBirimi(e.target.value, edPb))}
                      className="input-dark rounded-l-xl rounded-r-none border-r-0 w-24 text-xs border-emerald-500/20"
                    >
                      {PARA_BIRIMLERI.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.symbol} {p.value}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      value={edBayi}
                      onChange={(e) => setEdBayi(e.target.value)}
                      placeholder="Opsiyonel"
                      className="input-dark rounded-r-xl rounded-l-none text-sm border-emerald-500/20"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="text-xs text-white/70 block mb-1">Ürün Kodu</label>
                  <input
                    type="text"
                    value={edKod}
                    onChange={(e) => setEdKod(e.target.value)}
                    className="input-dark rounded-xl font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs text-white/70 block mb-1">Stok Adedi</label>
                  <input
                    type="number"
                    min="0"
                    value={edStok}
                    onChange={(e) => setEdStok(e.target.value)}
                    className="input-dark rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs text-white/70 block mb-1">Barkod</label>
                  <div className="flex gap-1">
                    <input
                      type="text"
                      value={edBarkod}
                      onChange={(e) => setEdBarkod(e.target.value)}
                      className="input-dark rounded-xl font-mono text-xs min-w-0"
                    />
                    <button
                      type="button"
                      onClick={() => setEdBarkod(`AKD-${Math.floor(100000 + Math.random() * 900000)}`)}
                      className="px-2 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300"
                      title="Otomatik barkod üret"
                    >
                      <Sparkles size={13} />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="text-xs text-white/70 block mb-1">Raf Kodu</label>
                  <input
                    type="text"
                    value={edRaf}
                    onChange={(e) => setEdRaf(e.target.value)}
                    className="input-dark rounded-xl font-mono text-xs"
                  />
                </div>
              </div>

              {/* Fotoğraflar (Sürükle-Bırak + Web Önerisi + Ctrl+V) */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-display font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
                    <ImageIcon size={14} className="text-brand-red" />
                    Fotoğraflar ({edPhotos.length + newPhotos.length}/10)
                  </span>
                  <button
                    type="button"
                    onClick={fetchSuggestions}
                    disabled={isScraping}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold bg-white/5 hover:bg-white/10 border border-white/10 text-white px-3 py-1.5 rounded-lg disabled:opacity-40"
                  >
                    {isScraping ? (
                      <Loader2 size={13} className="animate-spin text-brand-red" />
                    ) : (
                      <Sparkles size={13} className="text-amber-400" />
                    )}
                    Web&apos;den Görsel Önerisi Bul
                  </button>
                </div>

                {suggestedImages.length > 0 && (
                  <div className="p-3 bg-amber-500/10 border border-amber-500/25 rounded-xl grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {suggestedImages.map((img, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => addSuggested(img)}
                        className="group relative aspect-square rounded-lg overflow-hidden border border-white/10 hover:border-amber-400 bg-black/40"
                      >
                        <img src={img} alt="" className="w-full h-full object-cover" />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center">
                          <Plus size={16} className="text-white bg-amber-500 rounded-full p-0.5" />
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {(edPhotos.length > 0 || newPhotos.length > 0) && (
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                    {edPhotos.map((url, idx) => (
                      <div
                        key={url}
                        className="relative aspect-square rounded-xl overflow-hidden border border-white/10 group bg-black/30"
                      >
                        <img src={url} alt="" className="w-full h-full object-cover" />
                        {!coverNewPreview && idx === 0 ? (
                          <span className="absolute bottom-1 left-1 text-[9px] font-bold bg-black/80 text-white px-1.5 py-0.5 rounded">
                            Kapak
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setCoverNewPreview(null)
                              setEdPhotos((p) => {
                                const target = p[idx]
                                return [target, ...p.filter((_, i) => i !== idx)]
                              })
                            }}
                            className="absolute bottom-1 left-1 text-[9px] font-bold bg-black/80 hover:bg-brand-red text-white px-1.5 py-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            Kapak Yap
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setEdPhotos((p) => p.filter((x) => x !== url))}
                          className="absolute top-1 right-1 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                    {newPhotos.map((entry, idx) => {
                      const isCover =
                        coverNewPreview === entry.preview ||
                        (!coverNewPreview && edPhotos.length === 0 && idx === 0)
                      return (
                        <div
                          key={entry.preview}
                          className="relative aspect-square rounded-xl overflow-hidden border border-emerald-500/40 group bg-black/30"
                        >
                          <img src={entry.preview} alt="" className="w-full h-full object-cover" />
                          {isCover ? (
                            <span className="absolute bottom-1 left-1 text-[9px] font-bold bg-black/80 text-white px-1.5 py-0.5 rounded">
                              Kapak
                            </span>
                          ) : (
                            !entry.compressing && (
                              <button
                                type="button"
                                onClick={() => setCoverNewPreview(entry.preview)}
                                className="absolute bottom-1 left-1 text-[9px] font-bold bg-black/80 hover:bg-brand-red text-white px-1.5 py-0.5 rounded opacity-0 group-hover:opacity-100 transition-opacity"
                              >
                                Kapak Yap
                              </button>
                            )
                          )}
                          {entry.compressing ? (
                            <div className="absolute inset-0 bg-black/70 flex items-center justify-center">
                              <Loader2 size={16} className="animate-spin text-brand-red" />
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                URL.revokeObjectURL(entry.preview)
                                setCoverNewPreview((cur) => (cur === entry.preview ? null : cur))
                                setNewPhotos((p) => p.filter((x) => x.preview !== entry.preview))
                              }}
                              className="absolute top-1 right-1 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                            >
                              <X size={12} />
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}

                {edPhotos.length + newPhotos.length < 10 && (
                  <PhotoDropzone
                    listenWindowPaste
                    onFilesSelected={processModalPhotos}
                    remainingSlots={10 - (edPhotos.length + newPhotos.length)}
                  />
                )}
              </div>

              {modalErr && (
                <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs rounded-xl p-3 flex items-center gap-2">
                  <AlertCircle size={15} className="flex-shrink-0" />
                  <span>{modalErr}</span>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-5 py-4 border-t border-white/10 bg-[#1A1A1A]">
              <button
                type="button"
                disabled={modalBusy || newPhotos.some((n) => n.compressing)}
                onClick={handleSaveDraftOnly}
                className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
              >
                <Save size={14} /> Taslağı Kaydet
              </button>
              <div className="flex flex-wrap items-center gap-2">
                {editing.existing_product && (
                  <button
                    type="button"
                    disabled={modalBusy}
                    onClick={handlePriceOnlyModal}
                    className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-40"
                    title="Kategori, fotoğraf ve açıklamaya dokunmadan sadece fiyatı güncelle"
                  >
                    <RefreshCw size={14} /> Sadece Fiyatı Güncelle
                  </button>
                )}
                <button
                  type="button"
                  disabled={modalBusy || newPhotos.some((n) => n.compressing)}
                  onClick={() => handlePublishCurrent(false)}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-40"
                >
                  {modalBusy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                  Onayla &amp; Yayınla
                </button>
                <button
                  type="button"
                  disabled={modalBusy || newPhotos.some((n) => n.compressing)}
                  onClick={() => handlePublishCurrent(true)}
                  className="px-4 py-2.5 rounded-xl bg-brand-red hover:bg-brand-red-dark text-white text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-40"
                >
                  Yayınla &amp; Sonrakine Geç <ArrowRight size={14} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
