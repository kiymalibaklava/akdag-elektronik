import { describe, it, expect } from 'vitest'
import {
  DEFAULT_KUR,
  dovizToTL,
  formatFiyat,
  normalizeParaBirimi,
  type KurData,
} from '../kur'

const testKur: KurData = {
  USD: 50,
  EUR: 55,
  guncelleme: null,
}

describe('kur helpers', () => {
  describe('normalizeParaBirimi', () => {
    it('normalizes USD variants', () => {
      expect(normalizeParaBirimi('USD')).toBe('USD')
      expect(normalizeParaBirimi(' usd ')).toBe('USD')
      expect(normalizeParaBirimi('$')).toBe('USD')
      expect(normalizeParaBirimi('US$')).toBe('USD')
      expect(normalizeParaBirimi('dolar')).toBe('USD')
    })

    it('normalizes EUR variants', () => {
      expect(normalizeParaBirimi('EUR')).toBe('EUR')
      expect(normalizeParaBirimi(' eur ')).toBe('EUR')
      expect(normalizeParaBirimi('€')).toBe('EUR')
      expect(normalizeParaBirimi('euro')).toBe('EUR')
    })

    it('normalizes TRY variants', () => {
      expect(normalizeParaBirimi('TRY')).toBe('TRY')
      expect(normalizeParaBirimi('tl')).toBe('TRY')
      expect(normalizeParaBirimi('₺')).toBe('TRY')
      expect(normalizeParaBirimi(' YTL ')).toBe('TRY')
    })

    it('falls back when empty or unknown', () => {
      expect(normalizeParaBirimi(null)).toBe('TRY')
      expect(normalizeParaBirimi('')).toBe('TRY')
      expect(normalizeParaBirimi('   ', 'USD')).toBe('USD')
      expect(normalizeParaBirimi('GBP', 'EUR')).toBe('EUR')
    })
  })

  describe('dovizToTL', () => {
    it('converts USD, EUR, symbols and lowercase codes correctly', () => {
      expect(dovizToTL(1.48, 'USD', testKur)).toBe(74)
      expect(dovizToTL(80, '$', testKur)).toBe(4000)
      expect(dovizToTL(2.2, ' usd ', testKur)).toBe(110)
      expect(dovizToTL(10, '€', testKur)).toBe(550)
      expect(dovizToTL(163000, 'TRY', testKur)).toBe(163000)
      expect(dovizToTL(163000, 'TL', testKur)).toBe(163000)
    })

    it('rounds fractional TL upward', () => {
      expect(dovizToTL(1.48, 'USD', { USD: 51.4, EUR: 55, guncelleme: null })).toBe(77)
      expect(dovizToTL(1.65, 'USD', { USD: 51.4, EUR: 55, guncelleme: null })).toBe(85)
    })

    it('returns 0 for zero, negative, or non-finite values', () => {
      expect(dovizToTL(0, 'USD', testKur)).toBe(0)
      expect(dovizToTL(-5, 'USD', testKur)).toBe(0)
      expect(dovizToTL(Number.NaN, 'USD', testKur)).toBe(0)
      expect(dovizToTL(Number.POSITIVE_INFINITY, 'EUR', testKur)).toBe(0)
    })

    it('exports a valid DEFAULT_KUR fallback', () => {
      expect(DEFAULT_KUR.USD).toBeGreaterThan(0)
      expect(DEFAULT_KUR.EUR).toBeGreaterThan(0)
    })
  })

  describe('formatFiyat', () => {
    it('formats currencies using normalized codes', () => {
      expect(formatFiyat(80, '$')).toBe('$80,00')
      expect(formatFiyat(100, 'eur')).toBe('€100,00')
      expect(formatFiyat(163000, 'TL')).toBe('163.000 ₺')
    })
  })
})
