import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { bayiBasvuruSchema } from '@/lib/api-schemas'
import { rateLimit } from '@/lib/rate-limit'
import { getClientIp } from '@/lib/request-ip'
import { sendEmail } from '@/lib/send-email'

const supabaseAdmin = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req)
    if (!(await rateLimit(`bayi-basvuru:${ip}`, 5, 60 * 60_000))) {
      return NextResponse.json(
        { error: 'Çok fazla başvuru denemesi yaptınız. Lütfen daha sonra tekrar deneyin.' },
        { status: 429 }
      )
    }

    const raw = await req.json()
    const parsed = bayiBasvuruSchema.safeParse(raw)
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message || 'Lütfen tüm zorunlu alanları doğru doldurun.'
      return NextResponse.json({ error: firstIssue }, { status: 400 })
    }

    const { firma_adi, yetkili_adi, vergi_dairesi, vergi_no, telefon, email, sehir, mesaj } = parsed.data
    const normalizedEmail = email.toLowerCase()
    const db = supabaseAdmin()

    // Mükerrer bekleyen başvuru kontrolü
    const { data: existing } = await db
      .from('bayi_basvurular')
      .select('id, durum')
      .ilike('email', normalizedEmail)
      .eq('durum', 'beklemede')
      .maybeSingle()

    if (existing) {
      return NextResponse.json(
        { error: 'Bu e-posta adresiyle incelenmekte olan bir bayi başvurunuz zaten mevcuttur.' },
        { status: 409 }
      )
    }

    const structuredMessage = `[Vergi Dairesi: ${vergi_dairesi} | Vergi No: ${vergi_no}]${mesaj ? `\n${mesaj}` : ''}`

    const { data: inserted, error: dbErr } = await db
      .from('bayi_basvurular')
      .insert({
        firma_adi,
        yetkili_adi,
        telefon,
        email: normalizedEmail,
        sehir,
        mesaj: structuredMessage,
        durum: 'beklemede',
      })
      .select('id')
      .single()

    if (dbErr || !inserted) {
      console.error('[bayi-basvuru] DB kayıt hatası:', dbErr)
      return NextResponse.json({ error: 'Başvuru kaydedilemedi. Lütfen tekrar deneyin.' }, { status: 500 })
    }

    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://akdagelektronik.com').replace(/\/$/, '')
    const adminEmail = process.env.ADMIN_EMAIL || 'info@akdagelektronik.com.tr'

    // Yönetici ve başvuru sahibine e-posta bildirimi (e-posta hatası kaydı bozmaz)
    try {
      await sendEmail(
        adminEmail,
        `🏢 Yeni B2B Bayi Başvurusu: ${firma_adi} (${sehir})`,
        `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;background:#f8fafc;color:#0f172a;border:1px solid #e2e8f0;">
          <h2 style="color:#DA291C;margin-top:0;">Yeni B2B Bayi Başvurusu</h2>
          <table style="width:100%;border-collapse:collapse;font-size:14px;">
            <tr><td style="padding:6px 0;font-weight:bold;width:140px;">Firma Ünvanı:</td><td>${escapeHtml(firma_adi)}</td></tr>
            <tr><td style="padding:6px 0;font-weight:bold;">Yetkili Adı:</td><td>${escapeHtml(yetkili_adi)}</td></tr>
            <tr><td style="padding:6px 0;font-weight:bold;">Vergi Dairesi:</td><td>${escapeHtml(vergi_dairesi)}</td></tr>
            <tr><td style="padding:6px 0;font-weight:bold;">Vergi No / TCKN:</td><td>${escapeHtml(vergi_no)}</td></tr>
            <tr><td style="padding:6px 0;font-weight:bold;">Telefon:</td><td>${escapeHtml(telefon)}</td></tr>
            <tr><td style="padding:6px 0;font-weight:bold;">E-posta:</td><td>${escapeHtml(normalizedEmail)}</td></tr>
            <tr><td style="padding:6px 0;font-weight:bold;">Şehir:</td><td>${escapeHtml(sehir)}</td></tr>
            ${mesaj ? `<tr><td style="padding:6px 0;font-weight:bold;vertical-align:top;">Not:</td><td>${escapeHtml(mesaj)}</td></tr>` : ''}
          </table>
          <div style="margin-top:20px;">
            <a href="${siteUrl}/admin" style="display:inline-block;background:#DA291C;color:#ffffff;padding:10px 20px;text-decoration:none;font-weight:bold;">Admin Panelinde İncele</a>
          </div>
        </div>`
      )

      await sendEmail(
        normalizedEmail,
        'Bayi Başvurunuz Alındı | Akdağ Elektronik',
        `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;background:#0f0f0f;color:#f5f5f5;border:1px solid #262626;">
          <h2 style="color:#DA291C;margin-top:0;">AKDAĞ ELEKTRONİK — B2B Bayilik</h2>
          <p>Sayın <strong>${escapeHtml(yetkili_adi)}</strong>,</p>
          <p><strong>${escapeHtml(firma_adi)}</strong> adına iletmiş olduğunuz B2B bayi başvurunuz tarafımıza ulaşmıştır.</p>
          <p>Vergi ve firma bilgileriniz ekibimizce incelendikten sonra onay durumunuz ve B2B panel giriş bilgileriniz bu e-posta adresine iletilecektir.</p>
          <p style="color:#a3a3a3;font-size:13px;margin-top:24px;">Sorularınız için: +90 352 231 69 15 — info@akdagelektronik.com.tr</p>
        </div>`
      )
    } catch (mailErr) {
      console.error('[bayi-basvuru] Bildirim e-postası gönderilemedi:', mailErr)
    }

    return NextResponse.json({ success: true, id: inserted.id })
  } catch (e) {
    console.error('Bayi başvuru hatası:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
