'use client'

import Link from 'next/link'
import StaffNav from '@/components/StaffNav'
import CateringOrderForm from '@/components/CateringOrderForm'

export default function NewCateringOrderPage() {
  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-8">
      <div className="mx-auto max-w-4xl">
        <StaffNav />
        <Link href="/catering-orders" className="text-sm underline">
          ← Catering orders
        </Link>
        <h1 className="mb-5 mt-1 text-3xl font-semibold text-[#2a1a1a]">New catering order</h1>
        <CateringOrderForm />
      </div>
    </main>
  )
}
