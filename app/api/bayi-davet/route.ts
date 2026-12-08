import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { bayiDavetSchema } from '@/lib/api-schemas'
import { rateLimit } from '@/lib/rate-limit'
import { getClientIp } from '@/lib/request-ip'
import { bayiOnaylandiHTML } from '@/lib/email'
import { sendEmail } from '@/lib/send-email'

const createAdminDb = () =>
  createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )

async function isAdmin(req: NextRequest, db: ReturnType<typeof createAdminDb>): Promise<boolean> {
  const authHeader = req.headers.get('Authorization')
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null
  if (!token) return false
  const { data: { user }, error } = await db.auth.getUser(token)
  if (error || !user) return false
  const { data } = await db
    .from('site_admins')
    .select('user_id')
    .eq('user_id', user.id)
    .maybeSingle()
  return !!data
}

async function findAuthUserByEmail(db: ReturnType<typeof createAdminDb>, email: string) {
  const target = email.trim().toLowerCase()
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 })
    if (error || !data?.users?.length) break
    const match = data.users.find((u) => u.email?.trim().toLowerCase() === target)
    if (match) return match
    if (data.users.length < 1000) break
  }
  return null
}

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req)
    if (!(await rateLimit(`bayi-davet:${ip}`, 15, 60_000))) {
      return NextResponse.json({ error: 'Çok fazla istek.' }, { status: 429 })
    }

    const supabaseAdmin = createAdminDb()

    // Zorunlu Admin Yetki Kontrolü
    if (!(await isAdmin(req, supabaseAdmin))) {
      return NextResponse.json({ error: 'Yetkisiz erişim. Yalnızca yöneticiler bayi davet edebilir.' }, { status: 401 })
    }

    const raw = await req.json()
    const parsed = bayiDavetSchema.safeParse(raw)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Geçersiz veri' }, { status: 400 })
    }

    const { email, firma_adi, yetkili_adi, sehir, telefon } = parsed.data

    const origin = req.headers.get('origin') || process.env.NEXT_PUBLIC_SITE_URL || 'https://akdagelektronik.com'
    const siteUrl = origin.replace(/\/$/, '')

    // Kriptografik geçici şifre ile kullanıcı oluştur (kullanıcı /bayi/sifre-sifirla üzerinden kendi şifresini belirler)
    const tempPassword = crypto.randomBytes(16).toString('base64url') + 'Aa1!'
    const { data: inviteData, error: inviteErr } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: tempPassword,
      email_confirm: true,
      user_metadata: { firma_adi, yetkili_adi: yetkili_adi || '' },
    })

    if (inviteErr) {
      if (inviteErr.message.toLowerCase().includes('already been registered')) {
        const user = await findAuthUserByEmail(supabaseAdmin, email)
        if (!user) {
          return NextResponse.json({ error: 'Kayıtlı kullanıcı bulunamadı.' }, { status: 404 })
        }

        const { error: upsertErr } = await supabaseAdmin.from('bayiler').upsert(
          {
            user_id: user.id,
            firma_adi,
            yetkili_adi: yetkili_adi || '',
            telefon: telefon || '',
            sehir: sehir || '',
            onaylandi: true,
          },
          { onConflict: 'user_id' }
        )

        if (upsertErr) {
          return NextResponse.json({ error: upsertErr.message }, { status: 400 })
        }

        await sendEmail(
          email,
          'Bayi Hesabınız Onaylandı 🎉 | Akdağ Elektronik',
          bayiOnaylandiHTML({
            firma_adi,
            yetkili_adi: yetkili_adi || '',
            panel_url: `${siteUrl}/bayi/panel`,
            otp_url: `${siteUrl}/bayi/sifre-sifirla`,
            is_yeni_kullanici: false,
          })
        )

        return NextResponse.json({ success: true, note: 'Mevcut kullanıcı güncellendi ve bilgilendirildi' })
      }
      return NextResponse.json({ error: inviteErr.message }, { status: 400 })
    }

    if (!inviteData?.user?.id) {
      return NextResponse.json({ error: 'Davet oluşturulamadı' }, { status: 400 })
    }

    const { error: dbErr } = await supabaseAdmin.from('bayiler').insert({
      user_id: inviteData.user.id,
      firma_adi,
      yetkili_adi: yetkili_adi || '',
      telefon: telefon || '',
      sehir: sehir || '',
      onaylandi: true,
    })

    if (dbErr) {
      return NextResponse.json({ error: dbErr.message }, { status: 400 })
    }

    await sendEmail(
      email,
      'Bayi Hesabınız Onaylandı 🎉 | Akdağ Elektronik',
      bayiOnaylandiHTML({
        firma_adi,
        yetkili_adi: yetkili_adi || '',
        panel_url: `${siteUrl}/bayi/panel`,
        otp_url: `${siteUrl}/bayi/sifre-sifirla`,
        is_yeni_kullanici: true,
      })
    )

    return NextResponse.json({ success: true })
  } catch (e) {
    console.error('Bayi davet:', e)
    return NextResponse.json({ error: 'Sunucu hatası' }, { status: 500 })
  }
}
