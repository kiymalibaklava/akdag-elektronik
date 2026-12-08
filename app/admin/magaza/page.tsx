import type { Metadata } from 'next'
import TabletMagazaClient from '@/components/TabletMagazaClient'

export const metadata: Metadata = {
  title: 'Tablet Mağaza Asistanı & Barkod POS | Akdağ Elektronik',
  manifest: '/manifest-magaza.json',
  appleWebApp: {
    capable: true,
    title: 'Akdağ Mağaza',
    statusBarStyle: 'default',
  },
  robots: { index: false, follow: false },
}

export default function AdminMagazaPage() {
  return <TabletMagazaClient />
}
