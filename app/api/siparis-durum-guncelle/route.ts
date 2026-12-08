import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import {
  siparisOnaylandiHTML,
  siparisHazirlaniyorHTML,
  siparisKargolandiHTML,
  siparisTeslimEdildiHTML,
  siparisIptalHTML,
} from '@/lib/email'
import { sendEmail } from '@/lib/send-email'
import { applyMasterStockChange } from '@/lib/stock-sync'

const supabaseAdmin = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

/** Gelen Authorization: Bearer <token> token'ından admin olup olmadığını doğrular. */
async function isAdmin(req: NextRequest): Promise<boolean> {
  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return false
  const token = authHeader.replace('Bearer ', '')
  const db = supabaseAdmin()
  const { data: { user }, error } = await db.auth.getUser(token)
  if (error || !user) return false
  const { data } = await db
    .from('site_admins')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle()
  return !!data
}

export async function POST(req: NextRequest) {
  try {
    // Yetki kontrolü — sadece adminler sipariş durumunu güncelleyebilir
    if (!(await isAdmin(req))) {
      return NextResponse.json({ error: 'Yetkisiz erişim' }, { status: 401 })
    }

    const { id, durum, kargo_takip_no } = await req.json()
    const ALLOWED_DURUMLAR = ['beklemede', 'onaylandi', 'hazirlaniyor', 'kargolandi', 'teslim_edildi', 'iptal']
    if (!id || !ALLOWED_DURUMLAR.includes(durum)) {
      return NextResponse.json({ error: 'Geçersiz sipariş ID veya durum değeri' }, { status: 400 })
    }
    const db = supabaseAdmin()

    // 1. Sipariş bilgilerini al
    const { data: siparis, error: getErr } = await db
      .from('siparisler')
      .select('siparis_no, email, ad_soyad, durum, urunler')
      .eq('id', id)
      .single()

    if (getErr || !siparis) {
      return NextResponse.json({ error: 'Sipariş bulunamadı' }, { status: 404 })
    }

    const eskiDurum = siparis.durum
    const yeniDurum = durum

    // 2. Stok Yönetimi (Merkezi stok motoru ile — taslak siparişlerde stok hiç düşülmediğinden geri eklenmez)
    if (eskiDurum !== 'iptal' && eskiDurum !== 'taslak' && yeniDurum === 'iptal') {
      for (const item of (siparis.urunler as any[])) {
        if (!item.urun_id || !item.adet) continue
        await applyMasterStockChange({
          urunId: item.urun_id,
          delta: Math.abs(Number(item.adet)),
          kaynak: 'iade_iptal',
          referansNo: siparis.siparis_no,
          aciklama: `Akdağ B2B Sipariş İptali (${siparis.siparis_no})`,
        })
      }
    } else if (eskiDurum === 'iptal' && yeniDurum !== 'iptal' && yeniDurum !== 'taslak') {
      for (const item of (siparis.urunler as any[])) {
        if (!item.urun_id || !item.adet) continue
        await applyMasterStockChange({
          urunId: item.urun_id,
          delta: -Math.abs(Number(item.adet)),
          kaynak: 'akdag_b2b',
          referansNo: siparis.siparis_no,
          aciklama: `İptalden Yeniden Aktifleştirme (${siparis.siparis_no})`,
        })
      }
    }

    // 3. Durumu güncelle
    const updateData: any = { durum: yeniDurum, updated_at: new Date().toISOString() }
    if (kargo_takip_no) updateData.kargo_takip_no = kargo_takip_no

    const { error: updErr } = await db
      .from('siparisler')
      .update(updateData)
      .eq('id', id)

    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 400 })
    }

    // 4. Durum e-postası gönder
    const emailParams = { siparis_no: siparis.siparis_no, ad_soyad: siparis.ad_soyad }

    const durumEmailMap: Record<string, { subject: string; html: string } | null> = {
      onaylandi: {
        subject: `Siparişiniz Onaylandı — ${siparis.siparis_no} | Akdağ Elektronik`,
        html: siparisOnaylandiHTML(emailParams),
      },
      hazirlaniyor: {
        subject: `Siparişiniz Hazırlanıyor — ${siparis.siparis_no} | Akdağ Elektronik`,
        html: siparisHazirlaniyorHTML(emailParams),
      },
      kargolandi: {
        subject: `Siparişiniz Kargoya Verildi — ${siparis.siparis_no} | Akdağ Elektronik`,
        html: siparisKargolandiHTML({ ...emailParams, kargo_takip_no: kargo_takip_no || undefined }),
      },
      teslim_edildi: {
        subject: `Siparişiniz Teslim Edildi 🎉 — ${siparis.siparis_no} | Akdağ Elektronik`,
        html: siparisTeslimEdildiHTML(emailParams),
      },
      iptal: {
        subject: `Siparişiniz İptal Edildi — ${siparis.siparis_no} | Akdağ Elektronik`,
        html: siparisIptalHTML(emailParams),
      },
    }

    const emailData = durumEmailMap[yeniDurum]
    if (emailData) {
      try {
        await sendEmail(siparis.email, emailData.subject, emailData.html)
      } catch (mailErr) {
        console.error('[siparis-durum-guncelle] E-posta gönderilemedi:', (mailErr as Error).message)
      }
    }

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error('Sipariş durum güncelleme hatası:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
