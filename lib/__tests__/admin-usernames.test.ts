import { describe, it, expect } from 'vitest'
import { resolveAdminLoginEmail } from '../admin-usernames'

describe('resolveAdminLoginEmail', () => {
  it('resolves MustafaAkdag username variants to the admin auth email', () => {
    expect(resolveAdminLoginEmail('MustafaAkdag')).toBe('mustafaakdag@akdagelektronik.com.tr')
    expect(resolveAdminLoginEmail('mustafaakdag')).toBe('mustafaakdag@akdagelektronik.com.tr')
    expect(resolveAdminLoginEmail('  Mustafa Akdağ  ')).toBe('mustafaakdag@akdagelektronik.com.tr')
    expect(resolveAdminLoginEmail('Mustafa Akdag')).toBe('mustafaakdag@akdagelektronik.com.tr')
    expect(resolveAdminLoginEmail('mustafaakdag@akdagelektronik.com.tr')).toBe(
      'mustafaakdag@akdagelektronik.com.tr'
    )
  })

  it('passes valid email addresses through lowercased and trimmed', () => {
    expect(resolveAdminLoginEmail('  AhmetAkdag1355@gmail.com  ')).toBe(
      'ahmetakdag1355@gmail.com'
    )
  })

  it('rejects empty, invalid, or overly long identifiers', () => {
    expect(resolveAdminLoginEmail('')).toBeNull()
    expect(resolveAdminLoginEmail('   ')).toBeNull()
    expect(resolveAdminLoginEmail('unknownuser')).toBeNull()
    expect(resolveAdminLoginEmail('bad email@test.com')).toBeNull()
    expect(resolveAdminLoginEmail('a'.repeat(201) + '@test.com')).toBeNull()
  })
})
