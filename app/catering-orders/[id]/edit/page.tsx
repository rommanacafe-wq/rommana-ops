'use client'

import Link from 'next/link'
import { useParams } from 'next/navigation'
import StaffNav from '@/components/StaffNav'
import CateringOrderForm from '@/components/CateringOrderForm'

export default function EditCateringOrderPage() {
  const params = useParams()
  const id = String(params.id)
  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-8">
      <div className="mx-auto max-w-4xl">
        <StaffNav />
        <Link href={`/catering-orders/${id}`} className="text-sm underline">
          ← Back to order
        </Link>
        <h1 className="mb-5 mt-1 text-3xl font-semibold text-[#2a1a1a]">Edit catering order</h1>
        <CateringOrderForm orderId={id} />
      </div>
    </main>
  )
}
