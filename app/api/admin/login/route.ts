import { createClient } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/admin-auth'
import { resolveAdminLoginEmail } from '@/lib/admin-usernames'
import { rateLimit } from '@/lib/rate-limit'
import { getClientIp } from '@/lib/request-ip'

export const dynamic = 'force-dynamic'

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
}

const GENERIC_AUTH_ERROR = 'Kullanıcı adı/e-posta veya şifre hatalı.'
const WINDOW_MS = 15 * 60_000 // 15 dakika
const MAX_ATTEMPTS = 8

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request)
    const body = await request.json().catch(() => null)
    const rawIdentifier = typeof body?.identifier === 'string' ? body.identifier : ''
    const password = typeof body?.password === 'string' ? body.password : ''

    const identifier = rawIdentifier.trim()
    if (!identifier || !password || identifier.length > 200 || password.length > 200) {
      return NextResponse.json(
        { error: 'Lütfen kullanıcı adı/e-posta ve şifre giriniz.' },
        { status: 400, headers: NO_STORE_HEADERS }
      )
    }

    const acctKey = identifier.toLowerCase()

    // Çift katmanlı brute-force koruması: IP bazlı + hesap bazlı
    const [ipAllowed, acctAllowed] = await Promise.all([
      rateLimit(`admin-login:ip:${ip}`, MAX_ATTEMPTS, WINDOW_MS),
      rateLimit(`admin-login:acct:${acctKey}`, MAX_ATTEMPTS, WINDOW_MS),
    ])

    if (!ipAllowed || !acctAllowed) {
      return NextResponse.json(
        {
          error:
            'Çok fazla başarısız giriş denemesi. Güvenlik nedeniyle 15 dakika sonra tekrar deneyin.',
        },
        { status: 429, headers: NO_STORE_HEADERS }
      )
    }

    const email = resolveAdminLoginEmail(identifier)
    if (!email) {
      return NextResponse.json(
        { error: GENERIC_AUTH_ERROR },
        { status: 401, headers: NO_STORE_HEADERS }
      )
    }

    const anonClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )

    const { data, error } = await anonClient.auth.signInWithPassword({
      email,
      password,
    })

    if (error || !data?.user || !data?.session) {
      return NextResponse.json(
        { error: GENERIC_AUTH_ERROR },
        { status: 401, headers: NO_STORE_HEADERS }
      )
    }

    // Yalnızca site_admins tablosunda bulunan kullanıcılar oturum alabilir
    const adminClient = createAdminClient()
    const { data: adminRow, error: adminErr } = await adminClient
      .from('site_admins')
      .select('user_id')
      .eq('user_id', data.user.id)
      .maybeSingle()

    if (adminErr || !adminRow?.user_id) {
      return NextResponse.json(
        { error: 'Bu hesap yönetici yetkisine sahip değildir.' },
        { status: 403, headers: NO_STORE_HEADERS }
      )
    }

    return NextResponse.json(
      {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    )
  } catch {
    return NextResponse.json(
      { error: 'Giriş işlemi sırasında bir hata oluştu.' },
      { status: 500, headers: NO_STORE_HEADERS }
    )
  }
}
