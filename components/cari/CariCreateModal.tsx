'use client'

import { useState } from 'react'
import { Building2, Loader2, ShieldAlert, X } from 'lucide-react'
import type { CariHesapRow } from '@/lib/cari-utils'

interface Props {
  sirket: string
  editCari?: CariHesapRow | null
  authFetch: (url: string, init?: RequestInit) => Promise<Response>
  onClose: () => void
  onCreated: (cari: CariHesapRow, meta?: { v4MigrationPending?: boolean }) => void
}

export default function CariCreateModal({
  sirket,
  editCari = null,
  authFetch,
  onClose,
  onCreated,
}: Props) {
  const isEdit = Boolean(editCari)
  const isWolvoxLocked = Boolean(editCari && editCari.kaynak !== 'web')

  const [unvan, setUnvan] = useState(editCari?.unvan || '')
  const [yetkili, setYetkili] = useState(editCari?.yetkili || '')
  const [grubu, setGrubu] = useState(editCari?.grubu || 'Müşteri')
  const [cepTelefonu, setCepTelefonu] = useState(editCari?.cep_telefonu || '')
  const [telefon1, setTelefon1] = useState(editCari?.telefon1 || '')
  const [email, setEmail] = useState(editCari?.email || '')
  const [vergiDairesi, setVergiDairesi] = useState(editCari?.vergi_dairesi || '')
  const [vergiNo, setVergiNo] = useState(editCari?.vergi_no || '')
  const [il, setIl] = useState(editCari?.il || 'Kayseri')
  const [ilce, setIlce] = useState(editCari?.ilce || '')
  const [adres, setAdres] = useState(editCari?.adres || '')
  const [riskli, setRiskli] = useState(Boolean(editCari?.riskli))
  const [riskNotu, setRiskNotu] = useState(editCari?.risk_notu || '')
  const [uyariMetni, setUyariMetni] = useState(editCari?.uyari_metni || '')
  const [krediLimiti, setKrediLimiti] = useState(
    editCari?.kredi_limiti ? String(editCari.kredi_limiti) : ''
  )
  const [vadeGun, setVadeGun] = useState(
    editCari?.vade_gun ? String(editCari.vade_gun) : ''
  )
  const [sabitIskonto, setSabitIskonto] = useState(
    editCari?.sabit_iskonto ? String(editCari.sabit_iskonto) : ''
  )
  const [bankaAdi, setBankaAdi] = useState(editCari?.banka_adi || '')
  const [iban, setIban] = useState(editCari?.iban || '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isWolvoxLocked && !unvan.trim()) {
      setError('Firma veya kişi ünvanı zorunludur.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const url = isEdit
        ? `/api/admin/cari/${encodeURIComponent(editCari!.cari_kodu)}`
        : '/api/admin/cari'
      const method = isEdit ? 'PATCH' : 'POST'
      const v4Extras = {
        kredi_limiti: krediLimiti ? Number(krediLimiti) : 0,
        vade_gun: vadeGun ? Number(vadeGun) : 0,
        sabit_iskonto: sabitIskonto ? Number(sabitIskonto) : 0,
        banka_adi: bankaAdi.trim(),
        iban: iban.trim(),
      }
      const bodyPayload = isWolvoxLocked
        ? {
            sirket_kodu: sirket,
            riskli,
            risk_notu: riskNotu.trim(),
            uyari_metni: uyariMetni.trim(),
            ...v4Extras,
          }
        : {
            sirket_kodu: sirket,
            unvan: unvan.trim(),
            yetkili: yetkili.trim(),
            grubu: grubu.trim(),
            cep_telefonu: cepTelefonu.trim(),
            telefon1: telefon1.trim(),
            email: email.trim(),
            vergi_dairesi: vergiDairesi.trim(),
            vergi_no: vergiNo.trim(),
            il: il.trim(),
            ilce: ilce.trim(),
            adres: adres.trim(),
            riskli,
            risk_notu: riskNotu.trim(),
            uyari_metni: uyariMetni.trim(),
            ...v4Extras,
          }

      const res = await authFetch(url, {
        method,
        body: JSON.stringify(bodyPayload),
      })
      const json = await res.json()
      if (!res.ok) {
        setError(json.error || 'İşlem kaydedilemedi.')
        return
      }
      onCreated(json.item as CariHesapRow, {
        v4MigrationPending: Boolean(json.v4MigrationPending),
      })
    } catch {
      setError('Bağlantı hatası oluştu.')
    } finally {
      setSaving(false)
    }
  }

  const fieldClass =
    'w-full bg-[#18181D] border border-white/[0.09] focus:border-brand-red/70 rounded-xl px-3.5 py-2.5 text-white placeholder-white/30 outline-none transition-colors disabled:opacity-50 disabled:cursor-not-allowed'

  return (
    <div className="cari-root fixed inset-0 z-[120] bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="bg-[#141414] border border-white/10 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col shadow-2xl">
        <div className="px-6 py-4 border-b border-white/[0.08] bg-[#141418] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-brand-red/15 border border-brand-red/30 flex items-center justify-center">
              <Building2 className="w-4 h-4 text-brand-red" />
            </div>
            <div>
              <h2 className="font-display font-bold text-base uppercase tracking-wider text-white">
                {isEdit ? 'Cari Kartı Düzenle' : 'Yeni Firma / Cari Ekle'}
              </h2>
              <p className="text-[11px] text-white/45">
                {isWolvoxLocked ? (
                  <>
                    Ana kart bilgileri <span className="font-mono text-white/70">{editCari?.cari_kodu}</span> kaynak sistemden senkronlanır. Risk &amp; uyarı alanları güncellenebilir.
                  </>
                ) : isEdit ? (
                  <>
                    Web cari kartı (<span className="font-mono text-sky-400">{editCari?.cari_kodu}</span>) bilgilerini güncelleyin.
                  </>
                ) : (
                  <>
                    Otomatik <span className="font-mono text-sky-400">WEB-XXXX</span> kodu atanır ve senkronizasyonda korunur.
                  </>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] text-white/60 hover:text-white transition-colors"
            aria-label="Kapat"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs">
              {error}
            </div>
          )}

          {isWolvoxLocked && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-200/90 text-xs flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <span>
                <strong>{editCari?.unvan}</strong> kartı merkez veritabanından geldiği için ünvan ve iletişim alanları salt okunurdur. Aşağıdaki risk ve uyarı notlarını güvenle düzenleyebilirsiniz.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {!isWolvoxLocked && (
              <>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1.5">
                    Firma Ünvanı / Ad Soyad *
                  </label>
                  <input
                    type="text"
                    required
                    value={unvan}
                    onChange={(e) => setUnvan(e.target.value)}
                    placeholder="Örn: Erciyes Ses Işık Ltd. Şti."
                    className={`${fieldClass} text-sm`}
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1.5">
                    Yetkili Kişi
                  </label>
                  <input
                    type="text"
                    value={yetkili}
                    onChange={(e) => setYetkili(e.target.value)}
                    placeholder="Ad Soyad"
                    className={`${fieldClass} text-xs`}
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1.5">
                    Grup
                  </label>
                  <select
                    value={grubu}
                    onChange={(e) => setGrubu(e.target.value)}
                    className={`${fieldClass} text-xs`}
                  >
                    <option value="Müşteri">Müşteri</option>
                    <option value="Tedarikçi">Tedarikçi</option>
                    <option value="Bayi">Bayi</option>
                    <option value="Kurumsal / Proje">Kurumsal / Proje</option>
                    <option value="Kamu / Okul">Kamu / Okul</option>
                    <option value="Web Cari">Web Cari</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1.5">
                    Cep Telefonu
                  </label>
                  <input
                    type="text"
                    value={cepTelefonu}
                    onChange={(e) => setCepTelefonu(e.target.value)}
                    placeholder="05XX XXX XX XX"
                    className={`${fieldClass} text-xs font-mono`}
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1.5">
                    Sabit Telefon
                  </label>
                  <input
                    type="text"
                    value={telefon1}
                    onChange={(e) => setTelefon1(e.target.value)}
                    placeholder="0352 XXX XX XX"
                    className={`${fieldClass} text-xs font-mono`}
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1.5">
                    E-posta
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="muhasebe@firma.com"
                    className={`${fieldClass} text-xs`}
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1.5">
                    Vergi Dairesi
                  </label>
                  <input
                    type="text"
                    value={vergiDairesi}
                    onChange={(e) => setVergiDairesi(e.target.value)}
                    placeholder="Erciyes V.D."
                    className={`${fieldClass} text-xs`}
                  />
                </div>

                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1.5">
                    Vergi No / TCKN
                  </label>
                  <input
                    type="text"
                    value={vergiNo}
                    onChange={(e) => setVergiNo(e.target.value)}
                    placeholder="10 veya 11 hane"
                    className={`${fieldClass} text-xs font-mono`}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1.5">
                      İl
                    </label>
                    <input
                      type="text"
                      value={il}
                      onChange={(e) => setIl(e.target.value)}
                      className={`${fieldClass} text-xs`}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1.5">
                      İlçe
                    </label>
                    <input
                      type="text"
                      value={ilce}
                      onChange={(e) => setIlce(e.target.value)}
                      className={`${fieldClass} text-xs`}
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1.5">
                    Adres
                  </label>
                  <input
                    type="text"
                    value={adres}
                    onChange={(e) => setAdres(e.target.value)}
                    placeholder="Açık adres"
                    className={`${fieldClass} text-xs`}
                  />
                </div>
              </>
            )}

            <div className="sm:col-span-2">
              <div className="pt-2 border-t border-white/[0.07] text-[10px] uppercase tracking-wider text-sky-400 font-bold mb-2">
                Ticari Koşullar &amp; Banka (IBAN)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1">
                    Kredi Limiti (TL)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={krediLimiti}
                    onChange={(e) => setKrediLimiti(e.target.value)}
                    placeholder="0 = Limitsiz"
                    className={`${fieldClass} text-xs font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1">
                    Standart Vade (Gün)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={vadeGun}
                    onChange={(e) => setVadeGun(e.target.value)}
                    placeholder="Örn: 30"
                    className={`${fieldClass} text-xs font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1">
                    Sabit İskonto (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    value={sabitIskonto}
                    onChange={(e) => setSabitIskonto(e.target.value)}
                    placeholder="Örn: 10"
                    className={`${fieldClass} text-xs font-mono`}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-2.5">
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1">
                    Banka Adı
                  </label>
                  <input
                    type="text"
                    value={bankaAdi}
                    onChange={(e) => setBankaAdi(e.target.value)}
                    placeholder="Örn: Ziraat Bankası"
                    className={`${fieldClass} text-xs`}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1">
                    IBAN
                  </label>
                  <input
                    type="text"
                    value={iban}
                    onChange={(e) => setIban(e.target.value)}
                    placeholder="TR00 0000 0000 0000 0000 0000 00"
                    className={`${fieldClass} text-xs font-mono uppercase`}
                  />
                </div>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1.5">
                Uyarı Metni
              </label>
              <input
                type="text"
                value={uyariMetni}
                onChange={(e) => setUyariMetni(e.target.value)}
                placeholder="Örn: Vade 30 gün, teslimatta irsaliye imzalat"
                className={`${fieldClass} text-xs`}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[10px] uppercase tracking-wider text-white/50 font-semibold mb-1.5">
                Risk Notu (Opsiyonel)
              </label>
              <input
                type="text"
                value={riskNotu}
                onChange={(e) => setRiskNotu(e.target.value)}
                placeholder="Riskli işaretlendiyse sebebini yazın"
                className={`${fieldClass} text-xs`}
              />
            </div>

            <label className="sm:col-span-2 flex items-center gap-2.5 text-xs text-white/80 cursor-pointer select-none bg-[#18181D] border border-white/[0.07] rounded-xl px-3.5 py-2.5">
              <input
                type="checkbox"
                checked={riskli}
                onChange={(e) => setRiskli(e.target.checked)}
                className="accent-brand-red w-4 h-4"
              />
              Bu cari hesabı <strong className="text-red-400">Riskli</strong> olarak işaretle
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-4 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-semibold text-white/75 transition-colors"
            >
              İptal
            </button>
            <button
              type="submit"
              disabled={saving || (!isWolvoxLocked && !unvan.trim())}
              className="px-5 py-2.5 rounded-xl bg-brand-red hover:bg-brand-red-dark disabled:opacity-40 text-white text-xs font-display font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {isEdit ? 'Değişiklikleri Kaydet' : 'Firmayı Kaydet'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
