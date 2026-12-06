'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { getApiUrl } from '@/lib/runtime-config'

export default function RootPage() {
  const router = useRouter()

  useEffect(() => {
    // The Electron shell appends ?apiUrl=<chosen backend port> to this entry
    // URL. Capture it (getApiUrl persists it for the session) before routing
    // on to the dashboard, otherwise the backend port would be lost.
    getApiUrl()
    router.replace('/dashboard')
  }, [router])

  return null
}
