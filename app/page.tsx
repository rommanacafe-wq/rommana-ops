import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'

// Signed in → straight to Home; otherwise the login page.
export default async function HomePage() {
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  redirect(data.user ? '/dashboard' : '/login')
}
