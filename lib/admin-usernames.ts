/**
 * Yönetici giriş kullanıcı adı / takma ad çözümleyici.
 * Şifre içermez; yalnızca kullanıcı adını Supabase Auth e-posta adresine eşler.
 */
const ADMIN_USERNAME_TO_EMAIL: Record<string, string> = {
  mustafaakdag: 'mustafaakdag@akdagelektronik.com.tr',
  'mustafa akdag': 'mustafaakdag@akdagelektronik.com.tr',
  'mustafa akdağ': 'mustafaakdag@akdagelektronik.com.tr',
  'mustafaakdag@akdagelektronik.com.tr': 'mustafaakdag@akdagelektronik.com.tr',
}

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function resolveAdminLoginEmail(identifier: string): string | null {
  const normalized = String(identifier || '').trim().toLocaleLowerCase('tr-TR')
  if (!normalized || normalized.length > 200) return null

  const mapped = ADMIN_USERNAME_TO_EMAIL[normalized]
  if (mapped) return mapped

  // Standart e-posta adreslerini (ör. ahmetakdag1355@gmail.com) küçük harfle kabul et
  const asciiLower = String(identifier || '').trim().toLowerCase()
  if (SIMPLE_EMAIL_RE.test(asciiLower)) return asciiLower

  return null
}
