import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  })

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) {
    return response
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      get(name: string) {
        return request.cookies.get(name)?.value
      },
      set(name: string, value: string, options: Record<string, unknown>) {
        request.cookies.set({ name, value, ...options })
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        })
        response.cookies.set({ name, value, ...options })
      },
      remove(name: string, options: Record<string, unknown>) {
        request.cookies.set({ name, value: '', ...options })
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        })
        response.cookies.set({ name, value: '', ...options })
      },
    },
  })

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (request.nextUrl.pathname.startsWith('/admin')) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive')
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, private')

    if (user) {
      const { data: row, error } = await supabase
        .from('site_admins')
        .select('user_id')
        .eq('user_id', user.id)
        .maybeSingle()

      // Fail-closed: sorgu hatası veya yetkisiz kullanıcı durumunda her zaman ana sayfaya yönlendir
      if (error || !row) {
        const u = new URL('/', request.url)
        u.searchParams.set('yetki', 'admin')
        return NextResponse.redirect(u)
      }
    }
  }

  // #2 — B2B Yönlendirmesi: /hesabim doğrudan /bayi/panel'e yönlendirilir
  if (request.nextUrl.pathname.startsWith('/hesabim')) {
    return NextResponse.redirect(new URL(user ? '/bayi/panel' : '/bayi', request.url))
  }

  // B2B Sepet Koruması: Giriş yapmamış kullanıcılar sepete erişemez, bayi girişine yönlendirilir
  if (request.nextUrl.pathname.startsWith('/sepet') && !user) {
    return NextResponse.redirect(new URL('/bayi', request.url))
  }

  return response
}

export const config = {
  matcher: ['/admin/:path*', '/hesabim', '/hesabim/:path*', '/sepet', '/sepet/:path*'],
}
