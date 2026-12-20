'use client'

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import CariQuoteTransferModal from './CariQuoteTransferModal'
import CariCreateModal from './CariCreateModal'
import CariVirmanModal from './CariVirmanModal'
import CariDirectInvoiceModal from './CariDirectInvoiceModal'
import CariCekSenetModal from './CariCekSenetModal'
import CariHelpTip from './CariHelpTip'
import {
  AlertTriangle,
  ArrowLeftRight,
  Banknote,
  Building2,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CreditCard,
  Download,
  FilePlus2,
  FileSignature,
  FileText,
  Layers,
  List,
  Mail,
  MapPin,
  MessageCircle,
  Package,
  Pencil,
  Phone,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react'
import {
  buildCariFaturaHtml,
  buildCariMutabakatHtml,
  buildCariStatementHtml,
  buildCariWhatsAppMessage,
  buildCariWhatsAppUrl,
  formatBakiyeStatus,
  formatCariCurrency,
  formatCariTl,
  formatIban,
  isCreditLimitExceeded,
  type CariAgingSummary,
  type CariCekSenetRow,
  type CariFaturaKalemRow,
  type CariFaturaRow,
  type CariHareketRow,
  type CariHesapRow,
  type CariNotRow,
  type CariUrunOzeti,
} from '@/lib/cari-utils'

type SubTab = 'ekstre' | 'urunler' | 'faturalar' | 'cekler' | 'notlar'
type MovementFilter = 'hepsi' | 'fatura' | 'tahsilat' | 'odeme' | 'ceksenet' | 'devir'

interface DetailResponse {
  cari: CariHesapRow
  availableYears: number[]
  selectedYil: number | 'tumu'
  hareketler: Array<CariHareketRow & { bakiye: number }>
  faturalar: CariFaturaRow[]
  kalemler: CariFaturaKalemRow[]
  urunOzeti: CariUrunOzeti[]
  cekSenetler?: CariCekSenetRow[]
  aging?: CariAgingSummary
  odemeKanallari?: string[]
  notlar: CariNotRow[]
  donemOzeti: {
    borc: number
    alacak: number
    net: number
    satisToplam: number
    alisToplam: number
    faturaSayisi: number
    kalemSayisi: number
    hareketSayisi: number
    cekSenetSayisi?: number
  }
}

interface Props {
  sirket: string
  initialCari: CariHesapRow
  authFetch: (url: string, init?: RequestInit) => Promise<Response>
  onClose: () => void
  onNotesChanged: () => void
  onDeleted?: () => void
  onToast?: (type: 'success' | 'error' | 'info', message: string) => void
}

function getInitials(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return 'CR'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[1][0]).toUpperCase()
}

export default function CariDetailDrawer({
  sirket,
  initialCari,
  authFetch,
  onClose,
  onNotesChanged,
  onDeleted,
  onToast,
}: Props) {
  const notify = useCallback(
    (type: 'success' | 'error' | 'info', msg: string) => {
      if (onToast) onToast(type, msg)
      else if (type === 'error') window.alert(msg)
    },
    [onToast]
  )

  const [subTab, setSubTab] = useState<SubTab>('ekstre')
  const [selectedYil, setSelectedYil] = useState<string>(String(initialCari.aktif_yil || 2026))
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<DetailResponse | null>(null)

  const [expandedHareketId, setExpandedHareketId] = useState<string | null>(null)
  const [expandedFaturaId, setExpandedFaturaId] = useState<string | null>(null)
  const [productView, setProductView] = useState<'ozet' | 'satirlar'>('ozet')
  const [productSearch, setProductSearch] = useState('')
  const [movementSearch, setMovementSearch] = useState('')
  const [movementFilter, setMovementFilter] = useState<MovementFilter>('hepsi')
  const [copiedCard, setCopiedCard] = useState(false)

  // Düzenleme, Teklif Aktarım & Manuel Tahsilat / Ödeme
  const [showEditModal, setShowEditModal] = useState(false)
  const [showQuoteModal, setShowQuoteModal] = useState(false)
  const [showVirmanModal, setShowVirmanModal] = useState(false)
  const [showInvoiceModal, setShowInvoiceModal] = useState(false)
  const [cekModalState, setCekModalState] = useState<{
    mode: 'create' | 'action'
    evrak: CariCekSenetRow | null
  } | null>(null)
  const [showHareketForm, setShowHareketForm] = useState(false)
  const [hareketTipi, setHareketTipi] = useState('banka_tahsilat')
  const [hareketTutar, setHareketTutar] = useState('')
  const [hareketParaBirimi, setHareketParaBirimi] = useState<'TRY' | 'EUR' | 'USD'>('TRY')
  const [hareketKur, setHareketKur] = useState('')
  const [hareketKanal, setHareketKanal] = useState('')
  const [hareketTarih, setHareketTarih] = useState(() => new Date().toISOString().slice(0, 10))
  const [hareketEvrakNo, setHareketEvrakNo] = useState('')
  const [hareketAciklama, setHareketAciklama] = useState('')
  const [savingHareket, setSavingHareket] = useState(false)
  const [liveRates, setLiveRates] = useState<{ USD: number; EUR: number }>({ USD: 48.4, EUR: 56.2 })

  useEffect(() => {
    if (!showHareketForm || hareketParaBirimi === 'TRY') return
    let active = true
    fetch('/api/kur')
      .then((r) => r.json())
      .then((k) => {
        if (!active) return
        const usd = Number(k?.USD) || 48.4
        const eur = Number(k?.EUR) || 56.2
        setLiveRates({ USD: usd, EUR: eur })
        setHareketKur((prev) => prev || String(hareketParaBirimi === 'EUR' ? eur : usd))
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [showHareketForm, hareketParaBirimi])

  useEffect(() => {
    setSelectedYil(String(initialCari.aktif_yil || 2026))
    setFromDate('')
    setToDate('')
    setMovementSearch('')
    setProductSearch('')
    setMovementFilter('hepsi')
    setShowHareketForm(false)
    setHareketParaBirimi('TRY')
    setHareketKur('')
    setHareketKanal('')
  }, [initialCari.cari_kodu, initialCari.aktif_yil])

  // Not ekleme formu
  const [noteText, setNoteText] = useState('')
  const [noteDate, setNoteDate] = useState('')
  const [notePriority, setNotePriority] = useState<'dusuk' | 'normal' | 'yuksek'>('normal')
  const [savingNote, setSavingNote] = useState(false)

  const loadDetail = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ sirket, yil: selectedYil })
      if (fromDate) params.set('from', fromDate)
      if (toDate) params.set('to', toDate)
      const res = await authFetch(
        `/api/admin/cari/${encodeURIComponent(initialCari.cari_kodu)}?${params.toString()}`
      )
      const json = await res.json()
      if (!res.ok) {
        setError(json.error || 'Cari detayları yüklenemedi.')
        return
      }
      setData(json as DetailResponse)
    } catch {
      setError('Bağlantı hatası oluştu.')
    } finally {
      setLoading(false)
    }
  }, [sirket, selectedYil, fromDate, toDate, initialCari.cari_kodu, authFetch])

  useEffect(() => {
    loadDetail()
  }, [loadDetail])

  // Escape ile kapat
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const cari = data?.cari || initialCari
  const phone = cari.cep_telefonu || cari.telefon1 || cari.telefon2 || ''
  const bakiyeStatus = formatBakiyeStatus(cari.aktif_bakiye)

  const kalemlerByFaturaKey = useMemo(() => {
    const map = new Map<string, CariFaturaKalemRow[]>()
    for (const k of data?.kalemler || []) {
      const key = `${k.yil}-${k.fatura_blkodu}`
      const list = map.get(key) || []
      list.push(k)
      map.set(key, list)
    }
    return map
  }, [data?.kalemler])

  const filteredMovements = useMemo(() => {
    const list = data?.hareketler || []
    const q = movementSearch.trim().toLowerCase()
    return list.filter((m) => {
      if (movementFilter !== 'hepsi') {
        const kod = Number(m.islem_turu_kodu)
        if (movementFilter === 'fatura' && kod !== 9) return false
        if (movementFilter === 'devir' && !m.devir_mi && kod !== 1) return false
        if (movementFilter === 'ceksenet' && kod !== 7 && kod !== 8) return false
        if (movementFilter === 'tahsilat' && !([3, 4, 6, 7, 8].includes(kod) && Number(m.alacak) > 0)) return false
        if (movementFilter === 'odeme' && !([3, 4, 7, 8].includes(kod) && Number(m.borc) > 0)) return false
      }
      if (!q) return true
      return (
        (m.evrak_no || '').toLowerCase().includes(q) ||
        (m.islem_turu || '').toLowerCase().includes(q) ||
        (m.aciklama || '').toLowerCase().includes(q) ||
        (m.odeme_kanali || '').toLowerCase().includes(q)
      )
    })
  }, [data?.hareketler, movementSearch, movementFilter])

  const filteredProductLines = useMemo(() => {
    const list = data?.kalemler || []
    const q = productSearch.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (k) =>
        k.urun_adi.toLowerCase().includes(q) ||
        (k.stok_kodu || '').toLowerCase().includes(q) ||
        (k.fatura_no || '').toLowerCase().includes(q)
    )
  }, [data?.kalemler, productSearch])

  const filteredProductSummary = useMemo(() => {
    const list = data?.urunOzeti || []
    const q = productSearch.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (u) =>
        u.urun_adi.toLowerCase().includes(q) ||
        (u.stok_kodu || '').toLowerCase().includes(q)
    )
  }, [data?.urunOzeti, productSearch])

  const handlePrintStatement = (includeProducts: boolean) => {
    if (!data) return
    const yilLabel = selectedYil === 'tumu' ? 'Tüm Yıllar' : `${selectedYil}`
    const logoUrl = `${window.location.origin}/logo.png`
    const html = buildCariStatementHtml({
      cari: data.cari,
      yilLabel,
      hareketler: data.hareketler,
      kalemler: data.kalemler,
      includeProducts,
      logoUrl,
    })
    const win = window.open('', '_blank', 'width=980,height=800')
    if (!win) {
      notify('error', 'Yazdırma penceresi açılamadı. Tarayıcı pop-up engelini kontrol edin.')
      return
    }
    win.document.write(html)
    win.document.close()
  }

  const handlePrintMutabakat = () => {
    const logoUrl = `${window.location.origin}/logo.png`
    const html = buildCariMutabakatHtml({ cari, logoUrl })
    const win = window.open('', '_blank', 'width=900,height=800')
    if (!win) {
      notify('error', 'Yazdırma penceresi açılamadı. Tarayıcı pop-up engelini kontrol edin.')
      return
    }
    win.document.write(html)
    win.document.close()
  }

  const handlePrintFatura = (fatura: CariFaturaRow) => {
    const logoUrl = `${window.location.origin}/logo.png`
    const html = buildCariFaturaHtml({ cari, fatura, logoUrl })
    const win = window.open('', '_blank', 'width=920,height=820')
    if (!win) {
      notify('error', 'Yazdırma penceresi açılamadı. Tarayıcı pop-up engelini kontrol edin.')
      return
    }
    win.document.write(html)
    win.document.close()
  }

  const handleCopyCardInfo = async () => {
    const lines = [
      cari.unvan,
      `Cari Kodu: ${cari.cari_kodu}`,
      cari.yetkili ? `Yetkili: ${cari.yetkili}` : '',
      phone ? `Telefon: ${phone}` : '',
      cari.email ? `E-posta: ${cari.email}` : '',
      cari.vergi_dairesi || cari.vergi_no || cari.tc_kimlik_no
        ? `Vergi: ${[cari.vergi_dairesi, cari.vergi_no || cari.tc_kimlik_no].filter(Boolean).join(' / ')}`
        : '',
      cari.adres || cari.il
        ? `Adres: ${[cari.adres, cari.ilce, cari.il].filter(Boolean).join(' ')}`
        : '',
      `Güncel Bakiye (${cari.aktif_yil}): ${formatCariTl(bakiyeStatus.absValue)} (${bakiyeStatus.shortLabel})`,
    ].filter(Boolean)
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      setCopiedCard(true)
      setTimeout(() => setCopiedCard(false), 1800)
    } catch {}
  }

  const handleExportExcel = async () => {
    if (!data) return
    const XLSX = await import('xlsx')
    const wb = XLSX.utils.book_new()

    const ekstreRows = data.hareketler.map((m) => ({
      Yıl: m.yil,
      Tarih: new Date(m.tarih).toLocaleDateString('tr-TR'),
      Vade: m.vade_tarihi ? new Date(m.vade_tarihi).toLocaleDateString('tr-TR') : '',
      'Evrak No': m.evrak_no || '',
      'İşlem Türü': m.islem_turu,
      Açıklama: m.aciklama || m.odeme_kanali || '',
      'Borç (TL)': Number(m.borc || 0),
      'Alacak (TL)': Number(m.alacak || 0),
      'Yürüyen Bakiye (TL)': Number(m.bakiye || 0),
      'Döviz Tutarı': m.doviz_borc || m.doviz_alacak || 0,
      'Döviz Birimi': m.doviz_birimi || 'TRY',
    }))
    const wsEkstre = XLSX.utils.json_to_sheet(ekstreRows)
    XLSX.utils.book_append_sheet(wb, wsEkstre, 'Hesap Ekstresi')

    const urunRows = data.kalemler.map((k) => ({
      Yıl: k.yil,
      Tarih: new Date(k.tarih).toLocaleDateString('tr-TR'),
      'Belge No': k.fatura_no || '',
      Tür: k.fatura_turu,
      'Stok Kodu': k.stok_kodu || '',
      'Ürün / Hizmet': k.urun_adi,
      Miktar: Number(k.miktar || 0),
      Birim: k.birim || '',
      'Birim Fiyat (TL)': Number(k.birim_fiyat_tl || 0),
      'KDV %': Number(k.kdv_orani || 0),
      'Toplam KDV Dahil (TL)': Number(k.kdvli_toplam_tl || k.toplam_tl || 0),
    }))
    const wsUrun = XLSX.utils.json_to_sheet(urunRows)
    XLSX.utils.book_append_sheet(wb, wsUrun, 'Ürün Geçmişi')

    if ((data.cekSenetler || []).length > 0) {
      const cekRows = (data.cekSenetler || []).map((cs) => ({
        Yıl: cs.yil,
        'Evrak No': cs.evrak_no || '',
        Tür: cs.evrak_turu,
        Yön: cs.yon === 'alinan' ? 'Alınan' : 'Verilen',
        Durum: cs.evrak_durumu,
        'Vade Tarihi': cs.vade_tarihi ? new Date(cs.vade_tarihi).toLocaleDateString('tr-TR') : '',
        'Tutar (TL)': Number(cs.tutar || 0),
        'Ödenen (TL)': Number(cs.odenen_tutar || 0),
        'Kalan (TL)': Number(cs.kalan_tutar || 0),
        Banka: cs.banka_adi || '',
        Not: cs.notlar || '',
      }))
      const wsCek = XLSX.utils.json_to_sheet(cekRows)
      XLSX.utils.book_append_sheet(wb, wsCek, 'Çek & Senet')
    }

    const safeName = cari.unvan.replace(/[^a-zA-Z0-9ğüşıöçĞÜŞİÖÇ _-]/g, '').slice(0, 35)
    XLSX.writeFile(wb, `Akdag_Cari_${safeName}_${selectedYil}.xlsx`)
  }

  const handleAddHareket = async (e: React.FormEvent) => {
    e.preventDefault()
    const amt = Number(hareketTutar)
    if (!(amt > 0)) return
    const fxKur = Number(hareketKur)
    if (hareketParaBirimi !== 'TRY' && !(fxKur > 0)) {
      notify('error', `${hareketParaBirimi} işlemi için geçerli döviz kuru girin.`)
      return
    }
    setSavingHareket(true)
    try {
      const res = await authFetch('/api/admin/cari/hareket', {
        method: 'POST',
        body: JSON.stringify({
          sirket_kodu: sirket,
          cari_kodu: cari.cari_kodu,
          hareket_tipi: hareketTipi,
          tutar: amt,
          para_birimi: hareketParaBirimi,
          doviz_kuru: hareketParaBirimi !== 'TRY' ? fxKur : undefined,
          odeme_kanali: hareketKanal.trim() || undefined,
          tarih: hareketTarih,
          evrak_no: hareketEvrakNo.trim() || undefined,
          aciklama: hareketAciklama.trim() || undefined,
        }),
      })
      const json = await res.json()
      if (!res.ok) {
        notify('error', json.error || 'Hareket kaydedilemedi.')
        return
      }
      setHareketTutar('')
      setHareketParaBirimi('TRY')
      setHareketKur('')
      setHareketKanal('')
      setHareketEvrakNo('')
      setHareketAciklama('')
      setShowHareketForm(false)
      notify('success', 'Tahsilat / ödeme hareketi eklendi ve bakiye güncellendi.')
      const activeYilStr = String(cari.aktif_yil || 2026)
      if (selectedYil !== activeYilStr && selectedYil !== 'tumu') {
        setSelectedYil(activeYilStr)
      } else {
        await loadDetail()
      }
      onNotesChanged()
    } catch {
      notify('error', 'Sunucu bağlantı hatası.')
    } finally {
      setSavingHareket(false)
    }
  }

  const handleRevertQuoteTransfer = async (teklifId: string) => {
    if (
      !window.confirm(
        'Bu teklif aktarımını geri almak istiyor musunuz? Bağlı fatura ve cari hareket silinir; düşülen ürünler stoğa geri eklenir.'
      )
    ) {
      return
    }
    try {
      const res = await authFetch(
        `/api/admin/cari/teklif-aktar?teklif_id=${encodeURIComponent(teklifId)}&stok_iade=1`,
        { method: 'DELETE' }
      )
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        notify('error', json.error || 'Geri alma başarısız.')
        return
      }
      notify(
        'success',
        json.restored_stock_count > 0
          ? `Teklif aktarımı geri alındı ve ${json.restored_stock_count} ürün stoğa iade edildi.`
          : 'Teklif aktarımı geri alındı.'
      )
      await loadDetail()
      onNotesChanged()
    } catch {
      notify('error', 'Sunucu bağlantı hatası.')
    }
  }

  const handleRevertDirectInvoice = async (faturaId: string) => {
    if (
      !window.confirm(
        'Bu web faturasını geri almak istiyor musunuz? Bağlı cari hareketler silinir ve güncellenen stoklar eski haline döndürülür.'
      )
    ) {
      return
    }
    try {
      const res = await authFetch(
        `/api/admin/cari/fatura?fatura_id=${encodeURIComponent(faturaId)}`,
        { method: 'DELETE' }
      )
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        notify('error', json.error || 'Fatura geri alınamadı.')
        return
      }
      notify(
        'success',
        json.restoredStockCount > 0
          ? `Fatura geri alındı ve ${json.restoredStockCount} ürünün stoğu düzeltildi.`
          : 'Fatura geri alındı.'
      )
      await loadDetail()
      onNotesChanged()
    } catch {
      notify('error', 'Sunucu bağlantı hatası.')
    }
  }

  const handleRevertMovement = async (m: CariHareketRow) => {
    if (m.kaynak === 'web_teklif' && m.teklif_id) {
      await handleRevertQuoteTransfer(m.teklif_id)
      return
    }

    if (m.kaynak === 'web_fatura' && m.fatura_blkodu) {
      const matched = (data?.faturalar || []).find(
        (f) => f.kaynak === 'web_fatura' && Number(f.kaynak_blkodu) === Number(m.fatura_blkodu) && Number(f.yil) === Number(m.yil)
      )
      if (matched) {
        await handleRevertDirectInvoice(matched.id)
      } else {
        notify('error', 'Bağlı web faturası bulunamadı; Faturalar sekmesinden geri alabilirsiniz.')
      }
      return
    }

    if (m.kaynak === 'web_virman' && m.entegrasyon?.startsWith('WEB_VIRMAN_')) {
      if (
        !window.confirm(
          'Bu virman / mahsup işlemini geri almak istiyor musunuz? Her iki firmadaki karşılıklı satır birlikte silinir.'
        )
      ) {
        return
      }
      try {
        const res = await authFetch(
          `/api/admin/cari/virman?grup=${encodeURIComponent(m.entegrasyon)}`,
          { method: 'DELETE' }
        )
        const json = await res.json().catch(() => ({}))
        if (!res.ok) {
          notify('error', json.error || 'Virman geri alınamadı.')
          return
        }
        notify('success', 'Virman her iki cari hesaptan da geri alındı ve bakiyeler güncellendi.')
        await loadDetail()
        onNotesChanged()
      } catch {
        notify('error', 'Sunucu bağlantı hatası.')
      }
      return
    }

    if (m.kaynak === 'web_manuel') {
      if (!window.confirm('Bu manuel hareketi silmek istiyor musunuz?')) return
      try {
        const res = await authFetch(`/api/admin/cari/hareket?id=${encodeURIComponent(m.id)}`, {
          method: 'DELETE',
        })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) {
          notify('error', json.error || 'Hareket silinemedi.')
          return
        }
        notify('success', 'Manuel hareket silindi ve bakiye güncellendi.')
        await loadDetail()
        onNotesChanged()
      } catch {
        notify('error', 'Sunucu bağlantı hatası.')
      }
    }
  }

  const handleDeleteWebCari = async () => {
    if (!window.confirm(`"${cari.unvan}" web cari kartı kalıcı olarak silinecek. Emin misiniz?`)) return
    try {
      const res = await authFetch(
        `/api/admin/cari/${encodeURIComponent(cari.cari_kodu)}?sirket=${encodeURIComponent(sirket)}`,
        { method: 'DELETE' }
      )
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        notify('error', json.error || 'Cari kart silinemedi.')
        return
      }
      notify('success', `"${cari.unvan}" cari kartı silindi.`)
      onDeleted?.()
      onClose()
    } catch {
      notify('error', 'Sunucu bağlantı hatası.')
    }
  }

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!noteText.trim()) return
    setSavingNote(true)
    try {
      const res = await authFetch('/api/admin/cari/notlar', {
        method: 'POST',
        body: JSON.stringify({
          sirket_kodu: sirket,
          cari_kodu: cari.cari_kodu,
          cari_unvan: cari.unvan,
          not_metni: noteText.trim(),
          hatirlatma_tarihi: noteDate || null,
          oncelik: notePriority,
        }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        notify('error', j.error || 'Not kaydedilemedi.')
        return
      }
      setNoteText('')
      setNoteDate('')
      setNotePriority('normal')
      notify('success', 'Takip notu kaydedildi.')
      await loadDetail()
      onNotesChanged()
    } catch {
      notify('error', 'Sunucu bağlantı hatası.')
    } finally {
      setSavingNote(false)
    }
  }

  const handleToggleNote = async (note: CariNotRow) => {
    try {
      const res = await authFetch('/api/admin/cari/notlar', {
        method: 'PATCH',
        body: JSON.stringify({ id: note.id, tamamlandi: !note.tamamlandi }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        notify('error', j.error || 'Not güncellenemedi.')
        return
      }
      notify('info', note.tamamlandi ? 'Not tekrar açıldı.' : 'Not tamamlandı olarak işaretlendi.')
      await loadDetail()
      onNotesChanged()
    } catch {
      notify('error', 'Sunucu bağlantı hatası.')
    }
  }

  const handleDeleteNote = async (id: string) => {
    if (!window.confirm('Bu takip notunu silmek istiyor musunuz?')) return
    try {
      const res = await authFetch(`/api/admin/cari/notlar?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        notify('error', j.error || 'Not silinemedi.')
        return
      }
      notify('info', 'Takip notu silindi.')
      await loadDetail()
      onNotesChanged()
    } catch {
      notify('error', 'Sunucu bağlantı hatası.')
    }
  }

  // Tüm Yıllar seçiliyken devir çift sayımını önlemek için WhatsApp mesajında her zaman aktif yıl bakiyesi gönderilir.
  const waUrl = buildCariWhatsAppUrl(
    phone,
    buildCariWhatsAppMessage({
      unvan: cari.unvan,
      bakiye: selectedYil === 'tumu' ? cari.aktif_bakiye : (data?.donemOzeti.net ?? cari.aktif_bakiye),
      yil: selectedYil === 'tumu' ? cari.aktif_yil : selectedYil,
      toplamBorc: selectedYil === 'tumu' ? cari.aktif_borc : (data?.donemOzeti.borc ?? cari.aktif_borc),
      toplamAlacak: selectedYil === 'tumu' ? cari.aktif_alacak : (data?.donemOzeti.alacak ?? cari.aktif_alacak),
    })
  )

  return (
    <div className="cari-root fixed inset-0 z-[100] bg-black/80 backdrop-blur-md flex justify-end">
      <div className="w-full max-w-5xl bg-[#0F0F0F] border-l border-white/10 h-full flex flex-col shadow-2xl">
        {/* Üst Başlık */}
        <div className="px-5 py-4 border-b border-white/[0.08] bg-[#121216] flex items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center font-display font-black text-sm shrink-0 border ${
                bakiyeStatus.type === 'alacak'
                  ? 'bg-red-500/15 border-red-500/30 text-red-400'
                  : bakiyeStatus.type === 'borc'
                    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                    : 'bg-white/[0.05] border-white/[0.1] text-white/60'
              }`}
            >
              {getInitials(cari.unvan)}
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[10px] px-2 py-0.5 rounded-md bg-white/[0.05] border border-white/[0.09] text-white/70">
                  {cari.cari_kodu}
                </span>
                {cari.kaynak === 'web' && (
                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/30 text-sky-300 font-semibold">
                    Web Cari
                  </span>
                )}
                {cari.grubu && (
                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.08] text-white/70 font-medium">
                    {cari.grubu}
                  </span>
                )}
                {cari.riskli && (
                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-red-500/20 border border-red-500/40 text-red-400 font-bold flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" /> Riskli
                  </span>
                )}
              </div>
              <h2 className="font-display font-bold text-lg sm:text-xl text-white leading-tight truncate">
                {cari.unvan}
              </h2>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/50">
                {cari.yetkili && (
                  <span className="flex items-center gap-1">
                    <Building2 className="w-3.5 h-3.5 text-brand-red/80" /> {cari.yetkili}
                  </span>
                )}
                {phone && (
                  <span className="flex items-center gap-1 font-mono text-white/65">
                    <Phone className="w-3.5 h-3.5 text-emerald-500" /> {phone}
                  </span>
                )}
                {cari.email && (
                  <span className="flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5 text-white/40" /> {cari.email}
                  </span>
                )}
                {(cari.vergi_dairesi || cari.vergi_no || cari.tc_kimlik_no) && (
                  <span className="font-mono">
                    VD: {[cari.vergi_dairesi, cari.vergi_no || cari.tc_kimlik_no].filter(Boolean).join(' / ')}
                  </span>
                )}
                {(cari.il || cari.ilce || cari.adres) && (
                  <span className="flex items-center gap-1 truncate max-w-md">
                    <MapPin className="w-3.5 h-3.5 text-white/40 shrink-0" />
                    {[cari.adres, cari.ilce, cari.il].filter(Boolean).join(' ')}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowEditModal(true)}
              className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-white/65 hover:text-white transition-colors"
              title={cari.kaynak === 'web' ? 'Cari kartı düzenle' : 'Risk & uyarı notu düzenle'}
            >
              <Pencil className="w-4 h-4" />
            </button>
            {cari.kaynak === 'web' && (data?.hareketler.length ?? 0) === 0 && (data?.faturalar.length ?? 0) === 0 && !loading && (
              <button
                type="button"
                onClick={handleDeleteWebCari}
                className="p-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-400 transition-colors"
                title="Boş web cari kartını sil"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-white/65 hover:text-white transition-colors"
              aria-label="Kapat"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Hızlı Aksiyon Barı */}
        <div className="px-5 py-2.5 border-b border-white/10 bg-[#121212] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowInvoiceModal(true)}
              className="px-3 py-1.5 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" /> Fatura Kes
            </button>
            <button
              type="button"
              onClick={() => setShowQuoteModal(true)}
              className="px-3 py-1.5 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/15 text-white/90 text-xs font-bold flex items-center gap-1.5"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-brand-red" /> Tekliften Aktar
            </button>
            <CariHelpTip
              title="Tekliften Aktar"
              description="Admin panelinde hazırladığınız bir teklifi tek tıkla bu firmanın hesabına satış faturası ve borç olarak aktarır. İsterseniz ürünleri stoktan otomatik düşer."
            />
            <button
              type="button"
              onClick={() => {
                setSubTab('ekstre')
                setShowHareketForm((p) => !p)
              }}
              className="px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-1.5 ml-1"
            >
              <Banknote className="w-3.5 h-3.5" /> Tahsilat / Ödeme
            </button>
            <CariHelpTip
              title="Tahsilat / Ödeme Gir"
              description={'Müşteriden alınan nakit, havale veya POS ödemesini (alacak) ya da verdiğiniz ödemeyi (borç) bu hesaba işler.\nKaydettiğiniz anda firmanın güncel bakiyesi yeniden hesaplanır.'}
            />
            <button
              type="button"
              onClick={() => setShowVirmanModal(true)}
              className="px-3 py-1.5 rounded-lg bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/40 text-sky-300 text-xs font-bold flex items-center gap-1.5 ml-1"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" /> Virman
            </button>
            {phone && (
              <a
                href={`tel:${phone.replace(/\s+/g, '')}`}
                className="px-3 py-1.5 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/10 text-white/85 text-xs font-semibold flex items-center gap-1.5"
              >
                <Phone className="w-3.5 h-3.5 text-emerald-500" /> Ara
              </a>
            )}
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 text-emerald-400 text-xs font-semibold flex items-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5" /> WhatsApp Mutabakat
            </a>
            <button
              type="button"
              disabled={!data}
              onClick={() => handlePrintStatement(false)}
              className="px-3 py-1.5 rounded-lg bg-[#181818] hover:bg-white/10 disabled:opacity-40 border border-white/10 text-white/85 text-xs font-semibold flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5 text-brand-red" /> Ekstre PDF
            </button>
            <button
              type="button"
              disabled={!data}
              onClick={() => handlePrintStatement(true)}
              className="px-3 py-1.5 rounded-lg bg-[#181818] hover:bg-white/10 disabled:opacity-40 border border-white/10 text-white/85 text-xs font-semibold flex items-center gap-1.5"
            >
              <Receipt className="w-3.5 h-3.5 text-amber-500" /> Ürünlü Ekstre
            </button>
            <button
              type="button"
              onClick={handlePrintMutabakat}
              className="px-3 py-1.5 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/10 text-white/85 text-xs font-semibold flex items-center gap-1.5"
            >
              <FileSignature className="w-3.5 h-3.5 text-purple-400" /> Mutabakat Mektubu
            </button>
            <button
              type="button"
              disabled={!data}
              onClick={handleExportExcel}
              className="px-3 py-1.5 rounded-lg bg-[#181818] hover:bg-white/10 disabled:opacity-40 border border-white/10 text-white/85 text-xs font-semibold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" /> Excel
            </button>
            <button
              type="button"
              onClick={handleCopyCardInfo}
              className="px-3 py-1.5 rounded-lg bg-[#181818] hover:bg-white/10 border border-white/10 text-white/85 text-xs font-semibold flex items-center gap-1.5"
            >
              {copiedCard ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" /> Kopyalandı
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-white/55" /> Kartı Kopyala
                </>
              )}
            </button>
            <CariHelpTip
              title="Yazdır & Paylaş Butonları"
              description={'• WhatsApp Mutabakat: Güncel bakiyeyi firmanın telefonuna hazır mesaj olarak açar.\n• Ekstre PDF / Ürünlü Ekstre: Akdağ logolu A4 hesap özeti yazdırır.\n• Mutabakat Mektubu: Kaşe-imza alanlı resmi mutabakat yazısı çıkarır.\n• Excel: Tüm hareketleri bilgisayara indirir.'}
            />
          </div>
        </div>

        {/* Uyarı / Risk Notu */}
        {/* Uyarı / Risk Notu / Kredi Limiti / Ticari Koşullar / IBAN */}
        {(cari.iban || Number(cari.kredi_limiti || 0) > 0 || Number(cari.vade_gun || 0) > 0 || Number(cari.sabit_iskonto || 0) > 0) && (
          <div className="mx-5 mt-3 flex flex-wrap items-center gap-2 text-[11px]">
            {isCreditLimitExceeded(cari) && (
              <span className="px-2 py-1 rounded-lg bg-rose-600/25 border border-rose-500/50 text-rose-300 font-bold uppercase tracking-wide flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                Limit Aşıldı ({formatCariTl(cari.kredi_limiti, false)})
              </span>
            )}
            {!isCreditLimitExceeded(cari) && Number(cari.kredi_limiti || 0) > 0 && (
              <span className="px-2 py-1 rounded-lg bg-[#141414] border border-white/10 text-white/70 font-mono">
                Limit: {formatCariTl(cari.kredi_limiti, false)}
              </span>
            )}
            {Number(cari.vade_gun || 0) > 0 && (
              <span className="px-2 py-1 rounded-lg bg-[#141414] border border-white/10 text-sky-300 font-mono">
                Vade: {cari.vade_gun} gün
              </span>
            )}
            {Number(cari.sabit_iskonto || 0) > 0 && (
              <span className="px-2 py-1 rounded-lg bg-[#141414] border border-white/10 text-amber-300 font-mono">
                İskonto: %{cari.sabit_iskonto}
              </span>
            )}
            {cari.iban && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(formatIban(cari.iban))
                    notify('success', 'IBAN panoya kopyalandı.')
                  } catch {}
                }}
                className="px-2.5 py-1 rounded-lg bg-[#141414] hover:bg-white/10 border border-emerald-500/35 text-emerald-300 font-mono flex items-center gap-1.5"
                title="IBAN numarasını kopyala"
              >
                <Copy className="w-3 h-3" />
                {cari.banka_adi ? `${cari.banka_adi}: ` : ''}
                {formatIban(cari.iban)}
              </button>
            )}
          </div>
        )}

        {(cari.uyari_metni || cari.risk_notu) && (
          <div className="mx-5 mt-3 rounded-lg bg-amber-500/10 border border-amber-500/35 px-3.5 py-2 text-xs text-amber-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>{cari.risk_notu || cari.uyari_metni}</div>
          </div>
        )}

        {/* Finansal Özet Kartları */}
        <div className="px-5 pt-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5">
            <div className="text-[10px] uppercase tracking-wider text-white/50 font-semibold">
              Güncel Bakiye ({cari.aktif_yil})
            </div>
            <div
              className={`font-display font-black text-lg sm:text-xl mt-1 tabular-nums ${
                bakiyeStatus.type === 'alacak'
                  ? 'text-brand-red'
                  : bakiyeStatus.type === 'borc'
                    ? 'text-emerald-400'
                    : 'text-white/70'
              }`}
            >
              {formatCariTl(bakiyeStatus.absValue)}
            </div>
            {cari.doviz_bakiyeler &&
              Object.entries(cari.doviz_bakiyeler)
                .filter(([, v]) => Math.abs(v.bakiye) > 0.01)
                .map(([cur, v]) => (
                  <div key={cur} className="text-[11px] font-mono font-bold text-sky-400 mt-0.5 tabular-nums">
                    {formatCariCurrency(Math.abs(v.bakiye), cur)}{' '}
                    <span className="opacity-70">{v.bakiye > 0.01 ? 'B' : 'A'}</span>
                  </div>
                ))}
            <div className="text-[11px] text-white/50 mt-0.5">{bakiyeStatus.shortLabel}</div>
          </div>

          <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5">
            <div className="text-[10px] uppercase tracking-wider text-white/50 font-semibold">
              Seçili Dönem Borç
            </div>
            <div className="font-mono font-bold text-base sm:text-lg text-white mt-1 tabular-nums">
              {formatCariTl(data?.donemOzeti.borc ?? cari.aktif_borc)}
            </div>
            <div className="text-[11px] text-white/45 mt-0.5">
              {data?.donemOzeti.hareketSayisi ?? cari.hareket_sayisi} hareket
            </div>
          </div>

          <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5">
            <div className="text-[10px] uppercase tracking-wider text-white/50 font-semibold">
              Seçili Dönem Alacak
            </div>
            <div className="font-mono font-bold text-base sm:text-lg text-emerald-400 mt-1 tabular-nums">
              {formatCariTl(data?.donemOzeti.alacak ?? cari.aktif_alacak)}
            </div>
            <div className="text-[11px] text-white/45 mt-0.5">Tahsilat &amp; ödeme</div>
          </div>

          <div className="bg-[#141414] border border-white/10 rounded-xl p-3.5">
            <div className="text-[10px] uppercase tracking-wider text-white/50 font-semibold">
              Dönem Fatura Ciro
            </div>
            <div className="font-mono font-bold text-base sm:text-lg text-sky-400 mt-1 tabular-nums">
              {formatCariTl(
                (data?.donemOzeti.satisToplam || 0) > 0
                  ? data?.donemOzeti.satisToplam
                  : data?.donemOzeti.alisToplam || 0
              )}
            </div>
            <div className="text-[11px] text-white/45 mt-0.5">
              {data?.donemOzeti.faturaSayisi ?? 0} fatura • {data?.donemOzeti.kalemSayisi ?? 0} ürün satırı
            </div>
          </div>
        </div>

        {/* Aktif Yıl FIFO Vade / Yaşlandırma Şeridi */}
        {data?.aging && data.aging.toplamAcik > 0.01 && (
          <div className="mx-5 mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-white/45 font-semibold uppercase tracking-wider text-[10px] mr-1">
              Yaşlandırma ({cari.aktif_yil}):
            </span>
            {data.aging.vadesiGelmemis > 0.01 && (
              <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-mono">
                Vadesi Gelmemiş: {formatCariTl(data.aging.vadesiGelmemis, false)}
              </span>
            )}
            {data.aging.gun_0_30 > 0.01 && (
              <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 font-mono">
                0–30g: {formatCariTl(data.aging.gun_0_30, false)}
              </span>
            )}
            {data.aging.gun_31_60 > 0.01 && (
              <span className="px-2 py-0.5 rounded bg-orange-500/15 border border-orange-500/35 text-orange-300 font-mono">
                31–60g: {formatCariTl(data.aging.gun_31_60, false)}
              </span>
            )}
            {data.aging.gun_61_90 > 0.01 && (
              <span className="px-2 py-0.5 rounded bg-red-500/15 border border-red-500/35 text-red-400 font-mono">
                61–90g: {formatCariTl(data.aging.gun_61_90, false)}
              </span>
            )}
            {data.aging.gun_90_plus > 0.01 && (
              <span className="px-2 py-0.5 rounded bg-rose-600/25 border border-rose-500/50 text-rose-300 font-mono font-bold">
                90+g: {formatCariTl(data.aging.gun_90_plus, false)}
              </span>
            )}
          </div>
        )}

        {selectedYil === 'tumu' && (
          <div className="mx-5 mt-2 text-[11px] text-sky-400/80">
            Not: &quot;Tüm Yıllar&quot; görünümünde yürüyen bakiyeler her yıl için kendi devir kaydından ayrı hesaplanır; güncel bakiye kartı daima {cari.aktif_yil} aktif yılını gösterir.
          </div>
        )}

        {/* Yıl ve Tarih Filtresi */}
        <div className="px-5 pt-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(data?.availableYears || [2026]).map((y) => (
              <button
                key={y}
                type="button"
                onClick={() => setSelectedYil(String(y))}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold border transition-colors ${
                  selectedYil === String(y)
                    ? 'bg-brand-red border-brand-red text-white'
                    : 'bg-[#181818] border-white/10 text-white/65 hover:text-white'
                }`}
              >
                {y}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSelectedYil('tumu')}
              className={`px-3 py-1.5 rounded-lg text-xs font-display font-bold uppercase border transition-colors ${
                selectedYil === 'tumu'
                  ? 'bg-brand-red border-brand-red text-white'
                  : 'bg-[#181818] border-white/10 text-white/65 hover:text-white'
              }`}
            >
              Tüm Yıllar
            </button>
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <Calendar className="w-3.5 h-3.5 text-white/40" />
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="input-dark rounded-lg px-2 py-1 text-xs font-mono w-32"
            />
            <span className="text-white/30">—</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="input-dark rounded-lg px-2 py-1 text-xs font-mono w-32"
            />
            {(fromDate || toDate) && (
              <button
                type="button"
                onClick={() => {
                  setFromDate('')
                  setToDate('')
                }}
                className="text-brand-red hover:underline px-1"
              >
                Temizle
              </button>
            )}
          </div>
        </div>

        {/* Alt Sekmeler */}
        <div className="px-5 pt-3 border-b border-white/10 flex overflow-x-auto gap-1">
          {(
            [
              { id: 'ekstre' as SubTab, label: `Hesap Ekstresi (${data?.hareketler.length ?? 0})`, icon: List },
              { id: 'urunler' as SubTab, label: `Aldığı / Sattığı Ürünler (${data?.kalemler.length ?? 0})`, icon: Package },
              { id: 'faturalar' as SubTab, label: `Faturalar (${data?.faturalar.length ?? 0})`, icon: FileText },
              { id: 'cekler' as SubTab, label: `Çek & Senet (${data?.cekSenetler?.length ?? 0})`, icon: CreditCard },
              { id: 'notlar' as SubTab, label: `Notlar (${data?.notlar.length ?? 0})`, icon: StickyNote },
            ] as const
          ).map((t) => {
            const Icon = t.icon
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-display font-bold uppercase tracking-wider border-b-2 whitespace-nowrap transition-colors ${
                  subTab === t.id
                    ? 'border-brand-red text-white'
                    : 'border-transparent text-white/45 hover:text-white/80'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            )
          })}
        </div>

        {/* Gövde */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <div className="space-y-2.5 animate-pulse">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-12 rounded-xl bg-white/[0.04] border border-white/[0.05]" />
              ))}
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-sm flex items-center justify-between gap-3">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => loadDetail()}
                className="px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-xs font-semibold flex items-center gap-1.5 shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Tekrar Dene
              </button>
            </div>
          ) : subTab === 'ekstre' ? (
            <div className="space-y-3">
              {showHareketForm && (
                <form
                  onSubmit={handleAddHareket}
                  className="bg-[#161616] border border-emerald-500/35 rounded-xl p-3.5 space-y-2.5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end">
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                        İşlem Türü
                      </label>
                      <select
                        value={hareketTipi}
                        onChange={(e) => setHareketTipi(e.target.value)}
                        className="input-dark rounded-lg px-2.5 py-2 text-xs"
                      >
                        <option value="banka_tahsilat">Banka / Havale Tahsilatı (-)</option>
                        <option value="nakit_tahsilat">Nakit Tahsilat (-)</option>
                        <option value="pos_tahsilat">Kredi Kartı / POS (-)</option>
                        <option value="alacak_dekontu">Alacak Dekontu (-)</option>
                        <option value="banka_odeme">Banka / Havale Ödeme (+)</option>
                        <option value="nakit_odeme">Nakit Ödeme (+)</option>
                        <option value="borc_dekontu">Borç Dekontu (+)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                        Para Birimi
                      </label>
                      <select
                        value={hareketParaBirimi}
                        onChange={(e) => {
                          const next = e.target.value as 'TRY' | 'EUR' | 'USD'
                          setHareketParaBirimi(next)
                          if (next === 'TRY') setHareketKur('')
                          else setHareketKur(String(next === 'EUR' ? liveRates.EUR : liveRates.USD))
                        }}
                        className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono"
                      >
                        <option value="TRY">₺ TRY</option>
                        <option value="EUR">€ EUR</option>
                        <option value="USD">$ USD</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                        Tutar ({hareketParaBirimi}) *
                      </label>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        required
                        value={hareketTutar}
                        onChange={(e) => setHareketTutar(e.target.value)}
                        placeholder="0.00"
                        className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono"
                      />
                    </div>
                    {hareketParaBirimi !== 'TRY' ? (
                      <div>
                        <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                          Kur (₺) *
                        </label>
                        <input
                          type="number"
                          min="0.0001"
                          step="0.0001"
                          required
                          value={hareketKur}
                          onChange={(e) => setHareketKur(e.target.value)}
                          placeholder="56.20"
                          className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono"
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                          Tarih
                        </label>
                        <input
                          type="date"
                          value={hareketTarih}
                          onChange={(e) => setHareketTarih(e.target.value)}
                          className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-[10px] uppercase text-white/50 font-semibold mb-1">
                        Kasa / Banka Kanalı
                      </label>
                      <input
                        list="cari-odeme-kanallari"
                        value={hareketKanal}
                        onChange={(e) => setHareketKanal(e.target.value)}
                        placeholder="Seçin veya yazın"
                        className="input-dark rounded-lg px-2.5 py-2 text-xs"
                      />
                      <datalist id="cari-odeme-kanallari">
                        {(data?.odemeKanallari && data.odemeKanallari.length > 0
                          ? data.odemeKanallari
                          : ['GENEL KASA', 'AKBANK - TL', 'KUVEYT TÜRK - TL', 'ZİRAAT TL', 'QNB POS']
                        ).map((k) => (
                          <option key={k} value={k} />
                        ))}
                      </datalist>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {hareketParaBirimi !== 'TRY' && (
                      <input
                        type="date"
                        value={hareketTarih}
                        onChange={(e) => setHareketTarih(e.target.value)}
                        className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono w-36"
                      />
                    )}
                    <input
                      type="text"
                      value={hareketEvrakNo}
                      onChange={(e) => setHareketEvrakNo(e.target.value)}
                      placeholder="Dekont #"
                      className="input-dark rounded-lg px-2.5 py-2 text-xs font-mono w-28 shrink-0"
                    />
                    <input
                      type="text"
                      value={hareketAciklama}
                      onChange={(e) => setHareketAciklama(e.target.value)}
                      placeholder="Açıklama (örn: Ziraat Havale / Tahsilat)"
                      className="input-dark rounded-lg px-2.5 py-2 text-xs flex-1 min-w-[160px]"
                    />
                    {hareketParaBirimi !== 'TRY' && Number(hareketTutar) > 0 && Number(hareketKur) > 0 && (
                      <span className="text-[11px] font-mono text-sky-400 font-semibold whitespace-nowrap">
                        ≈ {formatCariTl(Number(hareketTutar) * Number(hareketKur))}
                      </span>
                    )}
                    <button
                      type="submit"
                      disabled={savingHareket || !(Number(hareketTutar) > 0)}
                      className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold whitespace-nowrap"
                    >
                      {savingHareket ? '...' : 'Kaydet'}
                    </button>
                  </div>
                </form>
              )}
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={movementSearch}
                    onChange={(e) => setMovementSearch(e.target.value)}
                    placeholder="Evrak no, işlem türü, banka/kasa veya açıklama ara..."
                    className="input-dark rounded-lg pl-9 pr-3 py-2 text-xs"
                  />
                </div>
                <select
                  value={movementFilter}
                  onChange={(e) => setMovementFilter(e.target.value as MovementFilter)}
                  className="input-dark rounded-lg sm:w-44 px-3 py-2 text-xs"
                >
                  <option value="hepsi">Tüm İşlemler</option>
                  <option value="fatura">Sadece Faturalar</option>
                  <option value="tahsilat">Sadece Tahsilatlar</option>
                  <option value="odeme">Sadece Ödemeler</option>
                  <option value="ceksenet">Çek &amp; Senet</option>
                  <option value="devir">Devir Kayıtları</option>
                </select>
              </div>

              {filteredMovements.length === 0 ? (
                <div className="py-12 text-center text-white/40 text-sm border border-dashed border-white/10 rounded-xl">
                  Seçili dönemde hareket bulunmuyor.
                </div>
              ) : (
                <div className="bg-[#141414] border border-white/10 rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#181818] text-white/55 uppercase tracking-wider font-display text-[10px]">
                        <tr>
                          <th className="px-3 py-2.5">Tarih</th>
                          <th className="px-3 py-2.5">Evrak</th>
                          <th className="px-3 py-2.5">İşlem</th>
                          <th className="px-3 py-2.5">Açıklama / Kanal</th>
                          <th className="px-3 py-2.5 text-right">Borç</th>
                          <th className="px-3 py-2.5 text-right">Alacak</th>
                          <th className="px-3 py-2.5 text-right">
                            <span className="inline-flex items-center justify-end gap-1">
                              Bakiye
                              <CariHelpTip
                                title="Bakiye (B / A) Nedir?"
                                description={'(B) Borçlu: Firma size borçlu demektir (Alacağımız).\n(A) Alacaklı: Siz firmaya borçlusunuz demektir (Borcumuz).\n0,00 ₺ ise hesap kapalıdır.'}
                              />
                            </span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {filteredMovements.map((m) => {
                          const linkedItems = m.fatura_blkodu
                            ? kalemlerByFaturaKey.get(`${m.yil}-${m.fatura_blkodu}`) || []
                            : []
                          const isExpanded = expandedHareketId === m.id
                          return (
                            <Fragment key={m.id}>
                              <tr
                                onClick={() =>
                                  linkedItems.length > 0 &&
                                  setExpandedHareketId(isExpanded ? null : m.id)
                                }
                                className={`hover:bg-white/[0.03] transition-colors ${
                                  linkedItems.length > 0 ? 'cursor-pointer' : ''
                                }`}
                              >
                                <td className="px-3 py-2.5 font-mono text-white/70 whitespace-nowrap">
                                  <div>{new Date(m.tarih).toLocaleDateString('tr-TR')}</div>
                                  {m.vade_tarihi &&
                                    m.vade_tarihi.slice(0, 10) !== m.tarih.slice(0, 10) && (
                                      <div className="text-[10px] text-amber-400/75">
                                        V: {new Date(m.vade_tarihi).toLocaleDateString('tr-TR')}
                                      </div>
                                    )}
                                </td>
                                <td className="px-3 py-2.5 font-mono text-white/60 whitespace-nowrap">
                                  {m.evrak_no || '—'}
                                </td>
                                <td className="px-3 py-2.5 whitespace-nowrap">
                                  <span className="inline-flex items-center gap-1 font-semibold text-white">
                                    {m.islem_turu}
                                    {m.kaynak === 'web_teklif' && (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 font-bold uppercase">
                                        Teklif
                                      </span>
                                    )}
                                    {m.kaynak === 'web_manuel' && (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/35 font-bold uppercase">
                                        Web
                                      </span>
                                    )}
                                    {m.kaynak === 'web_virman' && (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/35 font-bold uppercase">
                                        Virman
                                      </span>
                                    )}
                                    {m.kaynak === 'web_fatura' && (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35 font-bold uppercase">
                                        Web Fatura
                                      </span>
                                    )}
                                    {m.kaynak === 'web_ceksenet' && (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/35 font-bold uppercase">
                                        Çek/Senet
                                      </span>
                                    )}
                                    {m.kaynak === 'web_magaza' && (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/35 font-bold uppercase">
                                        Mağaza POS
                                      </span>
                                    )}
                                    {linkedItems.length > 0 && (
                                      <span className="text-[10px] text-sky-400 bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 rounded font-mono flex items-center gap-0.5">
                                        {linkedItems.length} ürün
                                        {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                      </span>
                                    )}
                                    {(m.kaynak === 'web_teklif' ||
                                      m.kaynak === 'web_manuel' ||
                                      m.kaynak === 'web_virman' ||
                                      (m.kaynak === 'web_fatura' && m.islem_turu_kodu === 9)) && (
                                      <button
                                        type="button"
                                        title={
                                          m.kaynak === 'web_teklif'
                                            ? 'Aktarımı geri al (stok iade)'
                                            : m.kaynak === 'web_fatura'
                                              ? 'Faturayı geri al (stok iade)'
                                              : m.kaynak === 'web_virman'
                                                ? 'Virmanı her iki cariden geri al'
                                                : 'Manuel hareketi sil'
                                        }
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          handleRevertMovement(m)
                                        }}
                                        className="ml-1 p-1 rounded hover:bg-red-500/20 text-white/40 hover:text-red-400 transition-colors"
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                      </button>
                                    )}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 text-white/60 max-w-[220px] truncate">
                                  {[m.aciklama, m.odeme_kanali].filter(Boolean).join(' • ') || '—'}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-white whitespace-nowrap">
                                  {m.borc > 0 ? (
                                    <>
                                      <div>{formatCariTl(m.borc)}</div>
                                      {m.doviz_borc > 0 && m.doviz_birimi && m.doviz_birimi !== 'TRY' && (
                                        <div className="text-[10px] text-sky-400/85">
                                          {formatCariCurrency(m.doviz_borc, m.doviz_birimi)}
                                          {m.doviz_kuru ? ` · ${Number(m.doviz_kuru).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}` : ''}
                                        </div>
                                      )}
                                    </>
                                  ) : '—'}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-400 whitespace-nowrap">
                                  {m.alacak > 0 ? (
                                    <>
                                      <div>{formatCariTl(m.alacak)}</div>
                                      {m.doviz_alacak > 0 && m.doviz_birimi && m.doviz_birimi !== 'TRY' && (
                                        <div className="text-[10px] text-sky-400/85">
                                          {formatCariCurrency(m.doviz_alacak, m.doviz_birimi)}
                                          {m.doviz_kuru ? ` · ${Number(m.doviz_kuru).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}` : ''}
                                        </div>
                                      )}
                                    </>
                                  ) : '—'}
                                </td>
                                <td
                                  className={`px-3 py-2.5 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                                    m.bakiye > 0.01
                                      ? 'text-brand-red'
                                      : m.bakiye < -0.01
                                        ? 'text-emerald-400'
                                        : 'text-white/50'
                                  }`}
                                >
                                  {formatCariTl(Math.abs(m.bakiye))}{' '}
                                  <span className="text-[10px] opacity-75">
                                    {m.bakiye > 0.01 ? 'B' : m.bakiye < -0.01 ? 'A' : ''}
                                  </span>
                                </td>
                              </tr>
                              {isExpanded && linkedItems.length > 0 && (
                                <tr key={`${m.id}-exp`} className="bg-[#0B0B0B]">
                                  <td colSpan={7} className="px-4 py-3">
                                    <div className="text-[10px] uppercase tracking-wider text-sky-400 font-bold mb-2">
                                      Fatura İçeriği ({linkedItems.length} Kalem)
                                    </div>
                                    <div className="grid gap-1.5">
                                      {linkedItems.map((k) => (
                                        <div
                                          key={k.id}
                                          className="flex items-center justify-between gap-3 bg-[#141414] border border-white/5 rounded-lg px-3 py-1.5 text-xs"
                                        >
                                          <div className="min-w-0">
                                            <span className="text-white font-medium">{k.urun_adi}</span>
                                            {k.stok_kodu && (
                                              <span className="ml-2 font-mono text-[10px] text-white/40">
                                                {k.stok_kodu}
                                              </span>
                                            )}
                                          </div>
                                          <div className="font-mono text-right whitespace-nowrap text-white/80">
                                            <span className="text-white/50 mr-2">
                                              {k.miktar} {k.birim || 'AD'} × {formatCariTl(k.birim_fiyat_tl)}
                                            </span>
                                            <strong className="text-white">
                                              {formatCariTl(k.kdvli_toplam_tl || k.toplam_tl)}
                                            </strong>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : subTab === 'urunler' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Ürün adı, stok kodu veya fatura no ara..."
                    className="input-dark rounded-lg pl-9 pr-3 py-2 text-xs"
                  />
                </div>
                <div className="flex bg-[#181818] border border-white/10 rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => setProductView('ozet')}
                    className={`px-3 py-1.5 rounded-md text-[11px] font-display font-bold uppercase flex items-center gap-1 ${
                      productView === 'ozet' ? 'bg-brand-red text-white' : 'text-white/60 hover:text-white'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" /> Ürün Bazlı Özet
                  </button>
                  <button
                    type="button"
                    onClick={() => setProductView('satirlar')}
                    className={`px-3 py-1.5 rounded-md text-[11px] font-display font-bold uppercase flex items-center gap-1 ${
                      productView === 'satirlar' ? 'bg-brand-red text-white' : 'text-white/60 hover:text-white'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" /> Kronolojik Satırlar
                  </button>
                </div>
              </div>

              {productView === 'ozet' ? (
                filteredProductSummary.length === 0 ? (
                  <div className="py-12 text-center text-white/40 text-sm border border-dashed border-white/10 rounded-xl">
                    Seçili dönemde ürün kaydı bulunmuyor.
                  </div>
                ) : (
                  <div className="bg-[#141414] border border-white/10 rounded-xl overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#181818] text-white/55 uppercase tracking-wider font-display text-[10px]">
                          <tr>
                            <th className="px-3 py-2.5">Ürün / Hizmet</th>
                            <th className="px-3 py-2.5">Tür</th>
                            <th className="px-3 py-2.5 text-right">Toplam Adet</th>
                            <th className="px-3 py-2.5 text-right">Ort. Fiyat</th>
                            <th className="px-3 py-2.5 text-right">Toplam Tutar</th>
                            <th className="px-3 py-2.5 text-right">Son İşlem</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {filteredProductSummary.map((u) => (
                            <tr key={u.key} className="hover:bg-white/[0.03]">
                              <td className="px-3 py-2.5">
                                <div className="text-white font-semibold">{u.urun_adi}</div>
                                <div className="text-[10px] font-mono text-white/45">
                                  {u.stok_kodu || 'Kodsuz'} • {u.belge_sayisi} fatura
                                </div>
                              </td>
                              <td className="px-3 py-2.5">
                                <span
                                  className={`text-[10px] px-2 py-0.5 rounded font-semibold ${
                                    u.fatura_turu.includes('Satış')
                                      ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                                      : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                                  }`}
                                >
                                  {u.fatura_turu}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono font-bold text-white whitespace-nowrap">
                                {u.toplam_miktar} {u.birim || 'AD'}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono text-white/70 whitespace-nowrap">
                                {formatCariTl(u.ortalama_birim_tl)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-400 whitespace-nowrap">
                                {formatCariTl(u.toplam_tl)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono text-white/55 whitespace-nowrap">
                                {new Date(u.son_tarih).toLocaleDateString('tr-TR')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )
              ) : filteredProductLines.length === 0 ? (
                <div className="py-12 text-center text-white/40 text-sm border border-dashed border-white/10 rounded-xl">
                  Seçili dönemde ürün satırı bulunmuyor.
                </div>
              ) : (
                <div className="bg-[#141414] border border-white/10 rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#181818] text-white/55 uppercase tracking-wider font-display text-[10px]">
                        <tr>
                          <th className="px-3 py-2.5">Tarih</th>
                          <th className="px-3 py-2.5">Belge</th>
                          <th className="px-3 py-2.5">Ürün / Hizmet</th>
                          <th className="px-3 py-2.5 text-right">Miktar</th>
                          <th className="px-3 py-2.5 text-right">Birim</th>
                          <th className="px-3 py-2.5 text-right">Toplam</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {filteredProductLines.map((k) => (
                          <tr key={k.id} className="hover:bg-white/[0.03]">
                            <td className="px-3 py-2.5 font-mono text-white/65 whitespace-nowrap">
                              {new Date(k.tarih).toLocaleDateString('tr-TR')}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-white/55 whitespace-nowrap">
                              <div>{k.fatura_no || '—'}</div>
                              <div className="text-[10px] text-white/35">{k.fatura_turu}</div>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="text-white font-medium">{k.urun_adi}</div>
                              {k.stok_kodu && (
                                <div className="text-[10px] font-mono text-white/40">{k.stok_kodu}</div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-white whitespace-nowrap">
                              {k.miktar} {k.birim || 'AD'}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-white/70 whitespace-nowrap">
                              {formatCariTl(k.birim_fiyat_tl)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-white whitespace-nowrap">
                              {formatCariTl(k.kdvli_toplam_tl || k.toplam_tl)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : subTab === 'faturalar' ? (
            <div className="space-y-2.5">
              {(data?.faturalar || []).length === 0 ? (
                <div className="py-12 text-center text-white/40 text-sm border border-dashed border-white/10 rounded-xl">
                  Seçili dönemde fatura kaydı bulunmuyor.
                </div>
              ) : (
                (data?.faturalar || []).map((f) => {
                  const isOpen = expandedFaturaId === f.id
                  const lines = f.kalemler || []
                  return (
                    <div
                      key={f.id}
                      className="bg-[#141414] border border-white/10 rounded-xl overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedFaturaId(isOpen ? null : f.id)}
                        className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-white/[0.03] text-left"
                      >
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-mono text-xs font-bold text-white">
                            {f.fatura_no || `Fatura #${f.kaynak_blkodu}`}
                          </span>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded font-semibold ${
                              f.fatura_turu.includes('Satış')
                                ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                                : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                            }`}
                          >
                            {f.fatura_turu}
                          </span>
                          {f.kaynak === 'web_teklif' && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 font-bold uppercase">
                              Teklif
                            </span>
                          )}
                          {f.kaynak === 'web_fatura' && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35 font-bold uppercase">
                              Web Fatura
                            </span>
                          )}
                          <span className="text-xs font-mono text-white/50">
                            {new Date(f.tarih).toLocaleDateString('tr-TR')}
                          </span>
                          <span className="text-[11px] text-white/40">{lines.length} kalem</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(e) => {
                              e.stopPropagation()
                              handlePrintFatura(f)
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.stopPropagation()
                                handlePrintFatura(f)
                              }
                            }}
                            className="text-[10px] px-2 py-1 rounded bg-[#181818] hover:bg-white/10 border border-white/10 text-white/80 font-semibold flex items-center gap-1"
                            title="Logolu A4 Fatura / Bilgi Fişi Yazdır"
                          >
                            <Printer className="w-3 h-3 text-brand-red" /> Yazdır
                          </span>
                          {f.kaynak === 'web_fatura' && (
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={(e) => {
                                e.stopPropagation()
                                handleRevertDirectInvoice(f.id)
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.stopPropagation()
                                  handleRevertDirectInvoice(f.id)
                                }
                              }}
                              className="text-[10px] px-2 py-1 rounded bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-red-400 font-semibold flex items-center gap-1"
                              title="Faturayı geri al ve stokları eski haline döndür"
                            >
                              <RotateCcw className="w-3 h-3" /> Geri Al
                            </span>
                          )}
                          {f.kaynak === 'web_teklif' && f.teklif_id && (
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={(e) => {
                                e.stopPropagation()
                                handleRevertQuoteTransfer(f.teklif_id!)
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.stopPropagation()
                                  handleRevertQuoteTransfer(f.teklif_id!)
                                }
                              }}
                              className="text-[10px] px-2 py-1 rounded bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 font-semibold flex items-center gap-1"
                            >
                              <RotateCcw className="w-3 h-3" /> Geri Al
                            </span>
                          )}
                          <span className="font-mono font-black text-sm text-white tabular-nums">
                            {formatCariTl(f.genel_toplam)}
                          </span>
                          {isOpen ? (
                            <ChevronUp className="w-4 h-4 text-white/50" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-white/50" />
                          )}
                        </div>
                      </button>

                      {isOpen && (
                        <div className="border-t border-white/10 bg-[#0B0B0B] p-4 space-y-3">
                          {f.aciklama && (
                            <div className="text-xs text-white/60">
                              <strong className="text-white/80">Açıklama:</strong> {f.aciklama}
                            </div>
                          )}
                          <div className="space-y-1.5">
                            {lines.map((k) => (
                              <div
                                key={k.id}
                                className="flex items-center justify-between gap-3 bg-[#141414] border border-white/5 rounded-lg px-3 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="text-white font-medium">{k.urun_adi}</div>
                                  <div className="text-[10px] font-mono text-white/40">
                                    {k.stok_kodu || 'Kodsuz'} • KDV %{k.kdv_orani}
                                  </div>
                                </div>
                                <div className="font-mono text-right whitespace-nowrap">
                                  <span className="text-white/50 mr-2">
                                    {k.miktar} {k.birim || 'AD'} × {formatCariTl(k.birim_fiyat_tl)}
                                  </span>
                                  <strong className="text-white">
                                    {formatCariTl(k.kdvli_toplam_tl || k.toplam_tl)}
                                  </strong>
                                </div>
                              </div>
                            ))}
                          </div>
                          <div className="flex flex-wrap justify-end gap-4 pt-2 border-t border-white/10 text-xs font-mono">
                            <span className="text-white/55">Ara: {formatCariTl(f.ara_toplam)}</span>
                            {f.iskonto_toplam > 0 && (
                              <span className="text-amber-400">İsk: -{formatCariTl(f.iskonto_toplam)}</span>
                            )}
                            <span className="text-white/55">KDV: {formatCariTl(f.kdv_toplam)}</span>
                            <span className="text-white font-bold">
                              Toplam: {formatCariTl(f.genel_toplam)}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          ) : subTab === 'cekler' ? (
            <div className="space-y-2.5">
              {(data?.cekSenetler || []).length === 0 ? (
                <div className="py-10 px-4 text-center text-white/45 text-sm border border-dashed border-white/10 rounded-xl space-y-3">
                  <div>Seçili dönemde bu cariye ait çek veya senet kaydı bulunmuyor.</div>
                  <button
                    type="button"
                    onClick={() => setCekModalState({ mode: 'create', evrak: null })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-xs font-display font-bold uppercase tracking-wider"
                  >
                    <Plus className="w-3.5 h-3.5" /> Yeni Çek / Senet Ekle
                  </button>
                </div>
              ) : (
                <div className="bg-[#141414] border border-white/10 rounded-xl overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-white/5 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-white/55">Firma Çek &amp; Senetleri</span>
                    <button
                      type="button"
                      onClick={() => setCekModalState({ mode: 'create', evrak: null })}
                      className="px-2.5 py-1 rounded-lg bg-brand-red hover:bg-brand-red-dark text-white text-[10px] font-bold uppercase tracking-wider flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" /> Yeni Evrak
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#181818] text-white/55 uppercase tracking-wider font-display text-[10px]">
                        <tr>
                          <th className="px-3 py-2.5">Evrak No</th>
                          <th className="px-3 py-2.5">Tür / Banka</th>
                          <th className="px-3 py-2.5">Vade Tarihi</th>
                          <th className="px-3 py-2.5">Durum</th>
                          <th className="px-3 py-2.5 text-right">Tutar</th>
                          <th className="px-3 py-2.5 text-right">Kalan</th>
                          <th className="px-3 py-2.5 text-right">İşlem</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {(data?.cekSenetler || []).map((cs) => {
                          const todayIso = new Date().toISOString().slice(0, 10)
                          const isOverdue = cs.acik_mi && cs.vade_tarihi && cs.vade_tarihi.slice(0, 10) < todayIso
                          return (
                            <tr key={cs.id} className="hover:bg-white/[0.03]">
                              <td className="px-3 py-2.5 font-mono font-bold text-white whitespace-nowrap">
                                {cs.evrak_no || '—'}
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="text-white font-medium flex items-center gap-1.5">
                                  {cs.evrak_turu}
                                  {cs.protesto_oldu && (
                                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-red-600/30 text-red-300 border border-red-500/50 font-bold">
                                      PROTESTO
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-white/40">
                                  {[cs.banka_adi, cs.banka_subesi, cs.kasa_adi].filter(Boolean).join(' • ') || '—'}
                                </div>
                              </td>
                              <td
                                className={`px-3 py-2.5 font-mono whitespace-nowrap ${
                                  isOverdue ? 'text-red-400 font-bold' : 'text-white/75'
                                }`}
                              >
                                {cs.vade_tarihi ? new Date(cs.vade_tarihi).toLocaleDateString('tr-TR') : '—'}
                                {isOverdue && <span className="block text-[9px] text-red-400">VADESİ GEÇMİŞ</span>}
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <span
                                  className={`text-[10px] px-2 py-0.5 rounded font-semibold border ${
                                    cs.acik_mi
                                      ? isOverdue
                                        ? 'bg-red-500/15 text-red-400 border-red-500/35'
                                        : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                      : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                                  }`}
                                >
                                  {cs.evrak_durumu}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono text-white whitespace-nowrap">
                                {formatCariTl(cs.tutar)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono font-bold whitespace-nowrap text-amber-400">
                                {cs.acik_mi ? formatCariTl(cs.kalan_tutar || cs.tutar) : '0,00 ₺'}
                              </td>
                              <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setCekModalState({ mode: 'action', evrak: cs })}
                                  className="px-2 py-1 rounded bg-[#181818] hover:bg-purple-500/20 border border-white/10 text-[10px] font-bold text-purple-300"
                                >
                                  İşlem
                                </button>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <form
                onSubmit={handleAddNote}
                className="bg-[#141414] border border-white/10 rounded-xl p-4 space-y-3"
              >
                <div className="text-xs font-display font-bold uppercase tracking-wider text-white">
                  Yeni Takip Notu / Ödeme Sözü Ekle
                </div>
                <textarea
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  rows={2}
                  placeholder="Örn: Cuma günü 50.000 TL havale göndereceklerini belirttiler."
                  className="input-dark rounded-lg text-sm resize-none"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="date"
                    value={noteDate}
                    onChange={(e) => setNoteDate(e.target.value)}
                    className="input-dark rounded-lg px-3 py-2 text-xs font-mono w-auto"
                    title="Hatırlatma Tarihi"
                  />
                  <select
                    value={notePriority}
                    onChange={(e) =>
                      setNotePriority(e.target.value as 'dusuk' | 'normal' | 'yuksek')
                    }
                    className="input-dark rounded-lg px-3 py-2 text-xs w-auto"
                  >
                    <option value="dusuk">Düşük Öncelik</option>
                    <option value="normal">Normal Öncelik</option>
                    <option value="yuksek">Yüksek Öncelik</option>
                  </select>
                  <button
                    type="submit"
                    disabled={savingNote || !noteText.trim()}
                    className="ml-auto px-4 py-2 rounded-lg bg-brand-red hover:bg-brand-red-dark disabled:opacity-40 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" /> Kaydet
                  </button>
                </div>
              </form>

              {(data?.notlar || []).length === 0 ? (
                <div className="py-10 text-center text-white/40 text-sm border border-dashed border-white/10 rounded-xl">
                  Bu cari için kayıtlı takip notu bulunmuyor.
                </div>
              ) : (
                <div className="space-y-2">
                  {(data?.notlar || []).map((n) => (
                    <div
                      key={n.id}
                      className={`bg-[#141414] border rounded-xl p-3.5 flex items-start justify-between gap-3 ${
                        n.tamamlandi ? 'border-white/5 opacity-60' : 'border-white/10'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-[10px]">
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold uppercase border ${
                              n.oncelik === 'yuksek'
                                ? 'bg-red-500/15 text-red-400 border-red-500/35'
                                : n.oncelik === 'dusuk'
                                  ? 'bg-white/5 text-white/50 border-white/10'
                                  : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                            }`}
                          >
                            {n.oncelik === 'yuksek'
                              ? 'Yüksek'
                              : n.oncelik === 'dusuk'
                                ? 'Düşük'
                                : 'Normal'}
                          </span>
                          {n.hatirlatma_tarihi && (
                            <span className="font-mono text-sky-400">
                              Hatırlatma: {new Date(n.hatirlatma_tarihi).toLocaleDateString('tr-TR')}
                            </span>
                          )}
                          <span className="text-white/35">
                            {new Date(n.created_at).toLocaleDateString('tr-TR')}
                          </span>
                        </div>
                        <p className={`text-sm ${n.tamamlandi ? 'line-through text-white/45' : 'text-white/90'}`}>
                          {n.not_metni}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleNote(n)}
                          className={`p-1.5 rounded-lg border ${
                            n.tamamlandi
                              ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
                              : 'bg-[#181818] border-white/10 text-white/50 hover:text-emerald-400'
                          }`}
                          title={n.tamamlandi ? 'Tekrar aç' : 'Tamamlandı işaretle'}
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteNote(n.id)}
                          className="p-1.5 rounded-lg bg-[#181818] border border-white/10 text-white/40 hover:text-red-400"
                          title="Sil"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {showQuoteModal && (
        <CariQuoteTransferModal
          sirket={sirket}
          authFetch={authFetch}
          fixedCari={cari}
          onClose={() => setShowQuoteModal(false)}
          onTransferred={async (info) => {
            notify('success', `Teklif aktarıldı (${formatCariTl(info.toplam_tutar)}).`)
            const activeYilStr = String(cari.aktif_yil || 2026)
            if (selectedYil !== activeYilStr && selectedYil !== 'tumu') {
              setSelectedYil(activeYilStr)
            } else {
              await loadDetail()
            }
            onNotesChanged()
          }}
        />
      )}

      {cekModalState && (
        <CariCekSenetModal
          mode={cekModalState.mode}
          sirket={sirket}
          fixedCari={{ cari_kodu: cari.cari_kodu, unvan: cari.unvan }}
          evrak={cekModalState.evrak}
          odemeKanallari={data?.odemeKanallari || []}
          authFetch={authFetch}
          onClose={() => setCekModalState(null)}
          onSuccess={async (msg) => {
            notify('success', msg)
            await loadDetail()
            onNotesChanged()
          }}
        />
      )}

      {showInvoiceModal && (
        <CariDirectInvoiceModal
          sirket={sirket}
          cari={cari}
          odemeKanallari={data?.odemeKanallari || []}
          authFetch={authFetch}
          onClose={() => setShowInvoiceModal(false)}
          onCreated={async (f) => {
            notify('success', `${f.fatura_turu} kaydedildi (#${f.fatura_no}).`)
            await loadDetail()
            onNotesChanged()
          }}
        />
      )}

      {showVirmanModal && (
        <CariVirmanModal
          sirket={sirket}
          initialBorclanan={cari}
          authFetch={authFetch}
          onClose={() => setShowVirmanModal(false)}
          onSuccess={async (msg) => {
            notify('success', msg)
            await loadDetail()
            onNotesChanged()
          }}
        />
      )}

      {showEditModal && (
        <CariCreateModal
          sirket={sirket}
          editCari={cari}
          authFetch={authFetch}
          onClose={() => setShowEditModal(false)}
          onCreated={async (_item, meta) => {
            setShowEditModal(false)
            if (meta?.v4MigrationPending) {
              notify(
                'info',
                'Temel bilgiler kaydedildi. Kredi limiti / Vade / IBAN alanları için cari-programi-v4-migration.sql dosyasını Supabase\'de çalıştırın.'
              )
            } else {
              notify('success', 'Cari kart güncellendi.')
            }
            await loadDetail()
            onNotesChanged()
          }}
        />
      )}
    </div>
  )
}
