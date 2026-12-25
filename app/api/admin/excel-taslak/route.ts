import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { revalidatePath, revalidateTag } from 'next/cache'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { verifyAdmin } from '@/lib/admin-auth'
import { buildBrandIndex, resolveCanonicalBrand } from '@/lib/brand-normalizer'
import { generateProductSlug } from '@/lib/excel-parser'
import { normalizeParaBirimi } from '@/lib/kur'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function chunkArray<T>(arr: T[], size = 60): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size))
  }
  return out
}

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

async function getAdminUser(request: Request): Promise<{ id: string; email: string | null } | null> {
  try {
    const authHeader = request.headers.get('Authorization') || request.headers.get('authorization')
    if (authHeader?.startsWith('Bearer ')) {
      const user = await verifyAdmin(request)
      return user ? { id: user.id, email: user.email ?? null } : null
    }

    const cookieStore = cookies()
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll()
          },
          setAll() {},
        },
      }
    )

    const {
      data: { user },
      error,
    } = await supabase.auth.getUser()
    if (error || !user) return null

    const { data: adminRow } = await supabaseAdmin
      .from('site_admins')
      .select('user_id')
      .eq('user_id', user.id)
      .maybeSingle()

    if (!adminRow?.user_id) return null
    return { id: user.id, email: user.email ?? null }
  } catch {
    return null
  }
}

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  if (error.code === '42P01' || error.code === 'PGRST205') return true
  const msg = (error.message || '').toLowerCase()
  return msg.includes('excel_urun_taslaklari') || msg.includes('excel_import_partileri')
}

function migrationResponse() {
  return NextResponse.json(
    {
      migrationRequired: true,
      error:
        'Veritabanında Excel aktarım tabloları bulunamadı. Lütfen excel-import-migration.sql dosyasını Supabase SQL Editor\'de çalıştırın.',
    },
    { status: 503 }
  )
}

async function fetchSummaryViaRpcOrFallback(partiId?: string | null): Promise<{
  counts: { beklemede: number; yayinlandi: number; yoksayildi: number; hepsi: number }
  partiler: Array<Record<string, any>>
  markalar: string[]
  existingBrands: string[]
}> {
  // 1) Tek sorguda zero-egress PostgreSQL RPC
  const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc('get_excel_import_summary', {
    p_parti_id: partiId || null,
  })

  if (!rpcErr && rpcData && typeof rpcData === 'object') {
    const rawExisting: string[] = Array.isArray(rpcData.existingBrands) ? rpcData.existingBrands : []
    const brandIndex = buildBrandIndex(rawExisting)
    const canonicalExisting = Array.from(brandIndex.values()).sort((a, b) => a.localeCompare(b, 'tr-TR'))
    return {
      counts: rpcData.counts || { beklemede: 0, yayinlandi: 0, yoksayildi: 0, hepsi: 0 },
      partiler: Array.isArray(rpcData.partiler) ? rpcData.partiler : [],
      markalar: Array.isArray(rpcData.markalar) ? rpcData.markalar : [],
      existingBrands: canonicalExisting,
    }
  }

  // 2) RPC henüz çalıştırılmamışsa N+1'siz tek geçişli fallback
  const [partilerRes, allDraftStatusRes, existingRawBrands] = await Promise.all([
    supabaseAdmin
      .from('excel_import_partileri')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(40),
    supabaseAdmin
      .from('excel_urun_taslaklari')
      .select('parti_id, durum, marka')
      .limit(10000),
    fetchAllExistingBrandsFallback(),
  ])

  const counts = { beklemede: 0, yayinlandi: 0, yoksayildi: 0, hepsi: 0 }
  const partiStats = new Map<string, { beklemede: number; yayinlandi: number }>()
  const draftBrandSet = new Set<string>()

  for (const row of allDraftStatusRes.data || []) {
    const matchParti = !partiId || row.parti_id === partiId
    if (matchParti) {
      counts.hepsi += 1
      if (row.durum === 'beklemede') counts.beklemede += 1
      else if (row.durum === 'yayinlandi') counts.yayinlandi += 1
      else if (row.durum === 'yoksayildi') counts.yoksayildi += 1
    }
    if (row.parti_id) {
      const cur = partiStats.get(row.parti_id) || { beklemede: 0, yayinlandi: 0 }
      if (row.durum === 'beklemede') cur.beklemede += 1
      else if (row.durum === 'yayinlandi') cur.yayinlandi += 1
      partiStats.set(row.parti_id, cur)
    }
    if (row.marka && String(row.marka).trim()) {
      draftBrandSet.add(String(row.marka).trim())
    }
  }

  const partiler = (partilerRes.data || []).map((p) => {
    const st = partiStats.get(p.id) || { beklemede: 0, yayinlandi: 0 }
    return {
      ...p,
      bekleyen_sayisi: st.beklemede,
      yayinlanan_sayisi: st.yayinlandi,
    }
  })

  const brandIndex = buildBrandIndex(existingRawBrands)
  return {
    counts,
    partiler,
    markalar: Array.from(draftBrandSet).sort((a, b) => a.localeCompare(b, 'tr-TR')),
    existingBrands: Array.from(brandIndex.values()).sort((a, b) => a.localeCompare(b, 'tr-TR')),
  }
}

async function fetchAllExistingBrandsFallback(): Promise<string[]> {
  const brands: string[] = []
  let from = 0
  const pageSize = 1000
  while (from < 20000) {
    const { data, error } = await supabaseAdmin
      .from('urunler')
      .select('marka')
      .not('marka', 'is', null)
      .range(from, from + pageSize - 1)
    if (error || !data || data.length === 0) break
    for (const row of data) {
      if (row.marka && String(row.marka).trim()) {
        brands.push(String(row.marka).trim())
      }
    }
    if (data.length < pageSize) break
    from += pageSize
  }
  return brands
}

async function fetchExistingBrandsFast(): Promise<string[]> {
  const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc('get_excel_import_summary', {
    p_parti_id: null,
  })
  if (!rpcErr && rpcData && Array.isArray(rpcData.existingBrands)) {
    return rpcData.existingBrands
  }
  return fetchAllExistingBrandsFallback()
}

function revalidateCatalog() {
  try {
    revalidatePath('/')
    revalidatePath('/urunler')
    revalidatePath('/urunler', 'layout')
    revalidateTag('products')
  } catch {}
}

export async function GET(request: Request) {
  const admin = await getAdminUser(request)
  if (!admin) {
    return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const durum = (searchParams.get('durum') || 'beklemede').trim()
  const partiId = (searchParams.get('parti_id') || '').trim()
  const marka = (searchParams.get('marka') || '').trim()
  const search = (searchParams.get('search') || '').trim()
  const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1)
  const pageSize = Math.min(100, Math.max(10, parseInt(searchParams.get('pageSize') || '30', 10) || 30))
  const includeMeta = searchParams.get('includeMeta') !== '0'

  let query = supabaseAdmin.from('excel_urun_taslaklari').select('*', { count: 'exact' })

  if (durum !== 'hepsi') query = query.eq('durum', durum)
  if (partiId) query = query.eq('parti_id', partiId)
  if (marka) query = query.eq('marka', marka)
  if (search) {
    const safe = search.replace(/[%_,()]/g, '').trim()
    if (safe) {
      query = query.or(
        `urun_adi.ilike.%${safe}%,urun_kodu.ilike.%${safe}%,marka.ilike.%${safe}%,barkod.ilike.%${safe}%`
      )
    }
  }

  const from = (page - 1) * pageSize
  const to = from + pageSize - 1

  const { data: items, count, error } = await query
    .order('satir_no', { ascending: true })
    .order('created_at', { ascending: true })
    .range(from, to)

  if (isMissingTableError(error)) return migrationResponse()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Sayfadaki ürün kodlarını canlı urunler tablosuyla büyük/küçük harf duyarsız eşleştir
  const rawCodes = Array.from(
    new Set(
      (items || [])
        .map((r) => (r.urun_kodu ? String(r.urun_kodu).trim() : ''))
        .filter(Boolean)
    )
  )
  const lookupVariants = Array.from(
    new Set(rawCodes.flatMap((c) => [c, c.toUpperCase(), c.toLowerCase()]))
  )
  const existingByCode = new Map<
    string,
    { id: string; ad: string; fiyat: number | null; para_birimi: string | null; foto_sayisi: number }
  >()

  if (lookupVariants.length > 0) {
    for (const part of chunkArray(lookupVariants, 60)) {
      const { data: matched } = await supabaseAdmin
        .from('urunler')
        .select('id, ad, model_kodu, fiyat, para_birimi, fotograflar')
        .in('model_kodu', part)

      for (const m of matched || []) {
        const k = String(m.model_kodu || '').trim().toUpperCase()
        if (!k) continue
        existingByCode.set(k, {
          id: m.id,
          ad: m.ad,
          fiyat: m.fiyat ?? null,
          para_birimi: m.para_birimi ?? null,
          foto_sayisi: Array.isArray(m.fotograflar) ? m.fotograflar.length : 0,
        })
      }
    }
  }

  const enrichedItems = (items || []).map((row) => ({
    ...row,
    existing_product: row.urun_kodu
      ? existingByCode.get(String(row.urun_kodu).trim().toUpperCase()) || null
      : null,
  }))

  const meta = includeMeta ? await fetchSummaryViaRpcOrFallback(partiId || null) : null

  return NextResponse.json({
    data: enrichedItems,
    total: count || 0,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil((count || 0) / pageSize)),
    ...(meta
      ? {
          counts: meta.counts,
          partiler: meta.partiler,
          markalar: meta.markalar,
          existingBrands: meta.existingBrands,
        }
      : {}),
  })
}

export async function POST(request: Request) {
  const admin = await getAdminUser(request)
  if (!admin) {
    return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
  }

  try {
    const body = await request.json()
    const action = body?.action

    // ── A. PARÇALI EXCEL AKTARIMI (Chunked 200 satır) ──
    if (action === 'import') {
      const rows = Array.isArray(body?.rows) ? body.rows : []
      if (rows.length === 0) {
        return NextResponse.json({ error: 'Aktarılacak satır bulunamadı.' }, { status: 400 })
      }

      const defaultCurrency = normalizeParaBirimi(body?.varsayilan_para_birimi, 'USD')
      const skipExistingDraftCodes = body?.skip_existing_draft_codes !== false
      let partiId: string | null = body?.parti_id ? String(body.parti_id) : null

      if (!partiId) {
        const { data: parti, error: pErr } = await supabaseAdmin
          .from('excel_import_partileri')
          .insert({
            dosya_adi: String(body?.dosya_adi || 'Excel Listesi.xlsx').trim().slice(0, 200),
            tedarikci_adi: body?.tedarikci_adi ? String(body.tedarikci_adi).trim().slice(0, 120) : null,
            varsayilan_para_birimi: defaultCurrency,
            toplam_satir: Math.max(rows.length, Number(body?.toplam_satir) || rows.length),
            olusturan_email: admin.email,
          })
          .select('id')
          .single()

        if (isMissingTableError(pErr)) return migrationResponse()
        if (pErr || !parti) {
          return NextResponse.json({ error: pErr?.message || 'Parti oluşturulamadı.' }, { status: 500 })
        }
        partiId = parti.id
      }

      const existingBrands = await fetchExistingBrandsFast()
      const brandIndex = buildBrandIndex(existingBrands)
      const mergeCounts = new Map<string, { from: string; to: string; count: number; matchedExisting: boolean }>()

      // Mükerrer bekleyen taslak ürün kodu kontrolü (tek sorguda!)
      const existingDraftCodes = new Set<string>()
      if (skipExistingDraftCodes) {
        const incomingCodes: string[] = Array.from(
          new Set(
            rows
              .map((r: Record<string, unknown>) => String(r?.urun_kodu ?? '').trim())
              .filter(Boolean)
          )
        )
        const variants = Array.from(new Set(incomingCodes.flatMap((c) => [c, c.toUpperCase(), c.toLowerCase()])))
        if (variants.length > 0) {
          for (const part of chunkArray(variants, 60)) {
            const { data: dupRows } = await supabaseAdmin
              .from('excel_urun_taslaklari')
              .select('urun_kodu')
              .eq('durum', 'beklemede')
              .in('urun_kodu', part)
            for (const dr of dupRows || []) {
              if (dr.urun_kodu) existingDraftCodes.add(String(dr.urun_kodu).trim().toUpperCase())
            }
          }
        }
      }

      const seenBatchCodes = new Set<string>()
      let skippedDuplicates = 0
      const cleanRows: Array<Record<string, any>> = []

      rows.forEach((r: Record<string, unknown>, idx: number) => {
        const urunAdi = String(r?.urun_adi ?? '').replace(/\s+/g, ' ').trim()
        if (!urunAdi) return

        const rawCode = r?.urun_kodu ? String(r.urun_kodu).trim().slice(0, 100) || null : null
        if (skipExistingDraftCodes && rawCode) {
          const upper = rawCode.toUpperCase()
          if (existingDraftCodes.has(upper) || seenBatchCodes.has(upper)) {
            skippedDuplicates += 1
            return
          }
          seenBatchCodes.add(upper)
        }

        const rawMarka = r?.marka ? String(r.marka).trim() : ''
        const resolved = resolveCanonicalBrand(rawMarka, brandIndex)
        if (rawMarka && resolved.canonical && rawMarka !== resolved.canonical) {
          const mk = `${rawMarka}=>${resolved.canonical}`
          const cur = mergeCounts.get(mk)
          if (cur) cur.count += 1
          else {
            mergeCounts.set(mk, {
              from: rawMarka,
              to: resolved.canonical,
              count: 1,
              matchedExisting: resolved.matchedExisting,
            })
          }
        }

        const pb = normalizeParaBirimi(String(r?.para_birimi || ''), defaultCurrency)
        const bayiPb = normalizeParaBirimi(String(r?.bayi_para_birimi || ''), pb)
        const liste = r?.liste_fiyati !== null && r?.liste_fiyati !== undefined && r?.liste_fiyati !== ''
          ? Number(r.liste_fiyati)
          : null
        const bayi = r?.bayi_fiyati !== null && r?.bayi_fiyati !== undefined && r?.bayi_fiyati !== ''
          ? Number(r.bayi_fiyati)
          : null
        const stok = Number.isFinite(Number(r?.stok_adedi)) ? Math.max(0, Math.round(Number(r.stok_adedi))) : 0

        const fotografUrls = Array.isArray(r?.fotograflar)
          ? (r.fotograflar as unknown[])
              .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
              .map((u) => u.trim())
              .slice(0, 10)
          : []

        cleanRows.push({
          parti_id: partiId,
          satir_no: Number.isFinite(Number(r?.satir_no)) ? Math.round(Number(r.satir_no)) : idx + 1,
          urun_kodu: rawCode,
          marka: resolved.canonical,
          urun_adi: urunAdi.slice(0, 300),
          aciklama: r?.aciklama ? String(r.aciklama).trim() || null : null,
          liste_fiyati: liste !== null && Number.isFinite(liste) && liste >= 0 ? Math.round(liste * 100) / 100 : null,
          para_birimi: pb,
          bayi_fiyati: bayi !== null && Number.isFinite(bayi) && bayi >= 0 ? Math.round(bayi * 100) / 100 : null,
          bayi_para_birimi: bayiPb,
          stok_adedi: stok,
          barkod: r?.barkod ? String(r.barkod).trim().slice(0, 100) || null : null,
          fotograflar: fotografUrls,
          durum: 'beklemede',
        })
      })

      if (cleanRows.length > 0) {
        const { error: insErr } = await supabaseAdmin
          .from('excel_urun_taslaklari')
          .insert(cleanRows)

        if (isMissingTableError(insErr)) return migrationResponse()
        if (insErr) {
          return NextResponse.json({ error: insErr.message }, { status: 500 })
        }
      }

      return NextResponse.json({
        success: true,
        parti_id: partiId,
        inserted: cleanRows.length,
        skipped_duplicates: skippedDuplicates,
        brand_merges: Array.from(mergeCounts.values()).slice(0, 30),
      })
    }

    // ── B. TEKLİ VEYA TOPLU YAYINLAMA (Batch pre-fetch ile minimum sorgu) ──
    if (action === 'publish') {
      const updateIfExists = body?.update_if_exists !== false
      const brandIndex = buildBrandIndex(await fetchExistingBrandsFast())

      let targets: Array<Record<string, any>> = []

      if (body?.id && typeof body.id === 'string') {
        const { data: existingDraft, error } = await supabaseAdmin
          .from('excel_urun_taslaklari')
          .select('*')
          .eq('id', body.id)
          .maybeSingle()

        if (isMissingTableError(error)) return migrationResponse()
        if (!existingDraft) {
          return NextResponse.json({ error: 'Taslak bulunamadı.' }, { status: 404 })
        }

        targets = [
          {
            ...existingDraft,
            ...(body.urun_adi !== undefined ? { urun_adi: body.urun_adi } : {}),
            ...(body.aciklama !== undefined ? { aciklama: body.aciklama } : {}),
            ...(body.marka !== undefined ? { marka: body.marka } : {}),
            ...(body.urun_kodu !== undefined ? { urun_kodu: body.urun_kodu } : {}),
            ...(body.liste_fiyati !== undefined ? { liste_fiyati: body.liste_fiyati } : {}),
            ...(body.para_birimi !== undefined ? { para_birimi: body.para_birimi } : {}),
            ...(body.bayi_fiyati !== undefined ? { bayi_fiyati: body.bayi_fiyati } : {}),
            ...(body.bayi_para_birimi !== undefined ? { bayi_para_birimi: body.bayi_para_birimi } : {}),
            ...(body.stok_adedi !== undefined ? { stok_adedi: body.stok_adedi } : {}),
            ...(body.stok_durumu !== undefined ? { stok_durumu: body.stok_durumu } : {}),
            ...(body.barkod !== undefined ? { barkod: body.barkod } : {}),
            ...(body.raf_kodu !== undefined ? { raf_kodu: body.raf_kodu } : {}),
            ...(body.kategori !== undefined ? { kategori: body.kategori } : {}),
            ...(body.alt_kategori !== undefined ? { alt_kategori: body.alt_kategori } : {}),
            ...(body.urun_tipi !== undefined ? { urun_tipi: body.urun_tipi } : {}),
            ...(Array.isArray(body.fotograflar) ? { fotograflar: body.fotograflar } : {}),
          },
        ]
      } else if (Array.isArray(body?.ids) && body.ids.length > 0) {
        const { data: drafts, error } = await supabaseAdmin
          .from('excel_urun_taslaklari')
          .select('*')
          .in('id', body.ids)
          .neq('durum', 'yayinlandi')

        if (isMissingTableError(error)) return migrationResponse()
        if (error) return NextResponse.json({ error: error.message }, { status: 500 })
        targets = drafts || []
      } else {
        return NextResponse.json({ error: 'Yayınlanacak taslak seçilmedi.' }, { status: 400 })
      }

      // 1) Mevcut ürünleri tek sorguda eşleştir (N+1 yok!)
      const existingByCode = new Map<string, { id: string; fotograflar: string[] | null; slug: string | null }>()
      if (updateIfExists) {
        const codes = Array.from(
          new Set(
            targets.map((t) => String(t.urun_kodu || '').trim()).filter(Boolean)
          )
        )
        const variants = Array.from(new Set(codes.flatMap((c) => [c, c.toUpperCase(), c.toLowerCase()])))
        if (variants.length > 0) {
          for (const part of chunkArray(variants, 60)) {
            const { data: existingRows } = await supabaseAdmin
              .from('urunler')
              .select('id, model_kodu, fotograflar, slug')
              .in('model_kodu', part)
            for (const ex of existingRows || []) {
              const k = String(ex.model_kodu || '').trim().toUpperCase()
              if (k) existingByCode.set(k, { id: ex.id, fotograflar: ex.fotograflar, slug: ex.slug })
            }
          }
        }
      }

      // 2) Aday slug çakışmalarını güvenli parçalarda ön-yükle (N+1 ve URL limiti yok!)
      const candidateSlugs = new Set<string>()
      for (const draft of targets) {
        const base = generateProductSlug(String(draft.urun_adi || '')) || 'urun'
        candidateSlugs.add(base)
        const mk = String(draft.urun_kodu || '').trim()
        if (mk) {
          const cs = generateProductSlug(mk)
          if (cs) candidateSlugs.add(`${base}-${cs}`.slice(0, 150))
        }
      }
      const usedSlugs = new Map<string, string>() // slug -> owner product id
      if (candidateSlugs.size > 0) {
        for (const part of chunkArray(Array.from(candidateSlugs), 60)) {
          const { data: slugRows } = await supabaseAdmin
            .from('urunler')
            .select('id, slug')
            .in('slug', part)
          for (const sr of slugRows || []) {
            if (sr.slug) usedSlugs.set(sr.slug, sr.id)
          }
        }
      }

      const pickUniqueSlug = (urunAdi: string, modelKodu: string | null, ownerId: string | null): string => {
        const cleanBase = generateProductSlug(urunAdi) || 'urun'
        const isFree = (s: string) => !usedSlugs.has(s) || (ownerId !== null && usedSlugs.get(s) === ownerId)
        if (isFree(cleanBase)) {
          usedSlugs.set(cleanBase, ownerId || '__pending__')
          return cleanBase
        }
        if (modelKodu) {
          const codeSlug = `${cleanBase}-${generateProductSlug(modelKodu)}`.slice(0, 150)
          if (isFree(codeSlug)) {
            usedSlugs.set(codeSlug, ownerId || '__pending__')
            return codeSlug
          }
        }
        const fallback = `${cleanBase}-${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 5)}`.slice(0, 150)
        usedSlugs.set(fallback, ownerId || '__pending__')
        return fallback
      }

      let publishedCount = 0
      let updatedCount = 0
      const skipped: Array<{ id: string; urun_adi: string; reason: string }> = []
      const nowIso = new Date().toISOString()

      for (const draft of targets) {
        const urunAdi = String(draft.urun_adi || '').trim()
        const kategori = String(draft.kategori || '').trim()
        const listeNum =
          draft.liste_fiyati !== null && draft.liste_fiyati !== undefined && draft.liste_fiyati !== ''
            ? Number(draft.liste_fiyati)
            : NaN

        if (!urunAdi) {
          skipped.push({ id: draft.id, urun_adi: 'İsimsiz', reason: 'Ürün adı boş.' })
          continue
        }
        if (!kategori) {
          skipped.push({ id: draft.id, urun_adi: urunAdi, reason: 'Ana kategori seçilmemiş.' })
          continue
        }
        if (!Number.isFinite(listeNum) || listeNum < 0) {
          skipped.push({ id: draft.id, urun_adi: urunAdi, reason: 'Geçerli liste fiyatı yok.' })
          continue
        }

        const pb = normalizeParaBirimi(draft.para_birimi, 'USD')
        const bayiPb = normalizeParaBirimi(draft.bayi_para_birimi, pb)
        const bayiNum =
          draft.bayi_fiyati !== null &&
          draft.bayi_fiyati !== undefined &&
          draft.bayi_fiyati !== '' &&
          Number(draft.bayi_fiyati) > 0
            ? Math.round(Number(draft.bayi_fiyati) * 100) / 100
            : null
        const stokAdedi = Math.max(0, Math.round(Number(draft.stok_adedi) || 0))
        const requestedStokDurumu = String(draft.stok_durumu || '').trim()
        const stokDurumu =
          requestedStokDurumu === 'siparise_gore'
            ? 'siparise_gore'
            : requestedStokDurumu === 'tukendi'
              ? 'tukendi'
              : stokAdedi > 0
                ? 'stokta'
                : 'siparise_gore'

        const { canonical: canonicalBrand } = resolveCanonicalBrand(draft.marka, brandIndex)
        const modelKodu = draft.urun_kodu ? String(draft.urun_kodu).trim() || null : null
        const aciklama = String(draft.aciklama || '').trim() || urunAdi
        const draftPhotos = Array.isArray(draft.fotograflar)
          ? draft.fotograflar.filter((u: unknown): u is string => typeof u === 'string' && u.trim().length > 0)
          : []
        const barkod = draft.barkod ? String(draft.barkod).trim() || null : null
        const rafKodu = draft.raf_kodu ? String(draft.raf_kodu).trim() || null : null

        const existingProduct =
          updateIfExists && modelKodu ? existingByCode.get(modelKodu.toUpperCase()) || null : null

        const slug = existingProduct?.slug || pickUniqueSlug(urunAdi, modelKodu, existingProduct?.id || null)

        const productPayload: Record<string, any> = {
          ad: urunAdi,
          slug,
          aciklama,
          kategori,
          alt_kategori: draft.alt_kategori ? String(draft.alt_kategori).trim() || null : null,
          urun_tipi: draft.urun_tipi ? String(draft.urun_tipi).trim() || null : null,
          fiyat: Math.round(listeNum * 100) / 100,
          para_birimi: pb,
          bayi_fiyati: bayiNum,
          bayi_para_birimi: bayiPb,
          stok_adedi: stokAdedi,
          stok_durumu: stokDurumu,
          marka: canonicalBrand,
          model_kodu: modelKodu,
          fiyat_guncelleme: nowIso,
          updated_at: nowIso,
          ...(barkod ? { barkod } : {}),
          ...(rafKodu ? { raf_kodu: rafKodu } : {}),
        }

        let targetProductId: string | null = null

        if (existingProduct) {
          productPayload.fotograflar =
            draftPhotos.length > 0 ? draftPhotos : existingProduct.fotograflar || []
          const { error: uErr } = await supabaseAdmin
            .from('urunler')
            .update(productPayload)
            .eq('id', existingProduct.id)
          if (uErr) {
            skipped.push({ id: draft.id, urun_adi: urunAdi, reason: uErr.message })
            continue
          }
          targetProductId = existingProduct.id
          updatedCount += 1
        } else {
          productPayload.fotograflar = draftPhotos
          const { data: inserted, error: iErr } = await supabaseAdmin
            .from('urunler')
            .insert(productPayload)
            .select('id')
            .single()
          if (iErr || !inserted) {
            skipped.push({ id: draft.id, urun_adi: urunAdi, reason: iErr?.message || 'Kayıt başarısız.' })
            continue
          }
          targetProductId = inserted.id
          publishedCount += 1
        }

        await supabaseAdmin
          .from('excel_urun_taslaklari')
          .update({
            urun_adi: urunAdi,
            aciklama,
            marka: canonicalBrand,
            urun_kodu: modelKodu,
            liste_fiyati: productPayload.fiyat,
            para_birimi: pb,
            bayi_fiyati: bayiNum,
            bayi_para_birimi: bayiPb,
            stok_adedi: stokAdedi,
            barkod,
            raf_kodu: rafKodu,
            kategori,
            alt_kategori: productPayload.alt_kategori,
            urun_tipi: productPayload.urun_tipi,
            fotograflar: productPayload.fotograflar,
            durum: 'yayinlandi',
            yayinlanan_urun_id: targetProductId,
            yayinlanma_tarihi: nowIso,
            updated_at: nowIso,
          })
          .eq('id', draft.id)
      }

      if (publishedCount > 0 || updatedCount > 0) {
        revalidateCatalog()
      }

      return NextResponse.json({
        success: true,
        published_count: publishedCount,
        updated_count: updatedCount,
        skipped,
      })
    }

    return NextResponse.json({ error: 'Geçersiz işlem.' }, { status: 400 })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Sunucu hatası' }, { status: 500 })
  }
}

export async function PATCH(request: Request) {
  const admin = await getAdminUser(request)
  if (!admin) {
    return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
  }

  try {
    const body = await request.json()
    const nowIso = new Date().toISOString()

    if (Array.isArray(body?.ids) && body.ids.length > 0) {
      const patch: Record<string, any> = { updated_at: nowIso }

      if (body.bulk_kategori !== undefined) {
        patch.kategori = body.bulk_kategori ? String(body.bulk_kategori).trim() || null : null
        patch.alt_kategori = body.bulk_alt_kategori ? String(body.bulk_alt_kategori).trim() || null : null
        patch.urun_tipi = body.bulk_urun_tipi ? String(body.bulk_urun_tipi).trim() || null : null
      }
      if (body.bulk_marka !== undefined) {
        const brandIndex = buildBrandIndex(await fetchExistingBrandsFast())
        patch.marka = resolveCanonicalBrand(String(body.bulk_marka || ''), brandIndex).canonical
      }
      if (body.bulk_para_birimi) {
        const pb = normalizeParaBirimi(String(body.bulk_para_birimi), 'USD')
        patch.para_birimi = pb
        patch.bayi_para_birimi = pb
      }
      if (body.durum && ['beklemede', 'yoksayildi'].includes(body.durum)) {
        patch.durum = body.durum
      }

      const { error } = await supabaseAdmin
        .from('excel_urun_taslaklari')
        .update(patch)
        .in('id', body.ids)

      if (isMissingTableError(error)) return migrationResponse()
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ success: true })
    }

    const id = body?.id
    if (!id || typeof id !== 'string') {
      return NextResponse.json({ error: 'Taslak ID zorunludur.' }, { status: 400 })
    }

    const patch: Record<string, any> = { updated_at: nowIso }
    if (body.urun_adi !== undefined) patch.urun_adi = String(body.urun_adi || '').trim()
    if (body.aciklama !== undefined) patch.aciklama = String(body.aciklama || '').trim() || null
    if (body.urun_kodu !== undefined) patch.urun_kodu = String(body.urun_kodu || '').trim() || null
    if (body.marka !== undefined) {
      const brandIndex = buildBrandIndex(await fetchExistingBrandsFast())
      patch.marka = resolveCanonicalBrand(String(body.marka || ''), brandIndex).canonical
    }
    if (body.liste_fiyati !== undefined) {
      const n = Number(body.liste_fiyati)
      patch.liste_fiyati = Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null
    }
    if (body.bayi_fiyati !== undefined) {
      const n = Number(body.bayi_fiyati)
      patch.bayi_fiyati =
        body.bayi_fiyati !== '' && body.bayi_fiyati !== null && Number.isFinite(n) && n >= 0
          ? Math.round(n * 100) / 100
          : null
    }
    if (body.para_birimi !== undefined) patch.para_birimi = normalizeParaBirimi(String(body.para_birimi), 'USD')
    if (body.bayi_para_birimi !== undefined) {
      patch.bayi_para_birimi = normalizeParaBirimi(String(body.bayi_para_birimi), patch.para_birimi || 'USD')
    }
    if (body.stok_adedi !== undefined) {
      patch.stok_adedi = Math.max(0, Math.round(Number(body.stok_adedi) || 0))
    }
    if (body.barkod !== undefined) patch.barkod = String(body.barkod || '').trim() || null
    if (body.raf_kodu !== undefined) patch.raf_kodu = String(body.raf_kodu || '').trim() || null
    if (body.kategori !== undefined) patch.kategori = String(body.kategori || '').trim() || null
    if (body.alt_kategori !== undefined) patch.alt_kategori = String(body.alt_kategori || '').trim() || null
    if (body.urun_tipi !== undefined) patch.urun_tipi = String(body.urun_tipi || '').trim() || null
    if (Array.isArray(body.fotograflar)) {
      patch.fotograflar = body.fotograflar.filter((u: unknown): u is string => typeof u === 'string' && u.trim().length > 0)
    }
    if (body.durum && ['beklemede', 'yoksayildi'].includes(body.durum)) {
      patch.durum = body.durum
    }

    const { data, error } = await supabaseAdmin
      .from('excel_urun_taslaklari')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single()

    if (isMissingTableError(error)) return migrationResponse()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    return NextResponse.json({ success: true, data })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Sunucu hatası' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  const admin = await getAdminUser(request)
  if (!admin) {
    return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
  }

  try {
    const body = await request.json()
    if (body?.parti_id && typeof body.parti_id === 'string') {
      const { error } = await supabaseAdmin
        .from('excel_import_partileri')
        .delete()
        .eq('id', body.parti_id)
      if (isMissingTableError(error)) return migrationResponse()
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ success: true })
    }
    if (Array.isArray(body?.ids) && body.ids.length > 0) {
      const { error } = await supabaseAdmin
        .from('excel_urun_taslaklari')
        .delete()
        .in('id', body.ids)
      if (isMissingTableError(error)) return migrationResponse()
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ success: true })
    }
    if (body?.id && typeof body.id === 'string') {
      const { error } = await supabaseAdmin
        .from('excel_urun_taslaklari')
        .delete()
        .eq('id', body.id)
      if (isMissingTableError(error)) return migrationResponse()
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ success: true })
    }
    return NextResponse.json({ error: 'Silinecek kayıt belirtilmedi.' }, { status: 400 })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Sunucu hatası' }, { status: 500 })
  }
}
