'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/utils/supabase/client'

export type StaffProfile = {
  id: string
  first_name: string | null
  role: 'admin' | 'manager' | 'staff'
}

// Loads the signed-in staff member (redirects to /login if signed out).
export function useStaff() {
  const router = useRouter()
  const [profile, setProfile] = useState<StaffProfile | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const supabase = createClient()
    let cancelled = false
    ;(async () => {
      const { data } = await supabase.auth.getUser()
      if (!data.user) {
        router.replace('/login')
        return
      }
      const { data: p } = await supabase
        .from('profiles')
        .select('id, first_name, role, is_active')
        .eq('id', data.user.id)
        .single()
      if (p && p.is_active === false) {
        router.replace('/dashboard') // shows the "waiting for approval" screen
        return
      }
      if (!cancelled) {
        setProfile((p as StaffProfile) ?? { id: data.user.id, first_name: null, role: 'staff' })
        setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [router])

  const isManager = profile?.role === 'admin' || profile?.role === 'manager'
  return { profile, isManager, loading }
}
