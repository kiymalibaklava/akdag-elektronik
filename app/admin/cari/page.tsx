import type { Metadata } from 'next'
import AdminCariClient from '@/components/cari/AdminCariClient'

export const metadata: Metadata = {
  title: 'Akdağ Cari | Yönetim Paneli',
  robots: { index: false, follow: false },
}

export default function AdminCariPage() {
  return <AdminCariClient />
}
