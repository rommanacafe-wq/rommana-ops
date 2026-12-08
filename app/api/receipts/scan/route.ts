import { generateText, Output } from 'ai'
import { z } from 'zod'
import { createClient } from '@/utils/supabase/server'
import { PURCHASE_CATEGORIES } from '@/lib/purchases'

// Reading a photo takes a few seconds; give it room.
export const maxDuration = 60

const MODEL = process.env.RECEIPT_MODEL || 'anthropic/claude-haiku-5.5'

const receiptSchema = z.object({
  store: z.string().nullable().describe('Store name as printed, e.g. "Costco Business Centre", "A1 Cash & Carry"'),
  date: z.string().nullable().describe('Purchase date as YYYY-MM-DD'),
  subtotal: z.number().nullable(),
  tax: z.number().nullable().describe('Total of all taxes (HST/GST/PST)'),
  total: z.number().nullable(),
  payment_method: z.string().nullable().describe('e.g. "Visa", "Debit", "Cash", "Mastercard"'),
  hst_number: z.string().nullable().describe('The store\'s GST/HST registration number if printed, e.g. "12345 6789 RT0001"'),
  lines: z.array(
    z.object({
      description: z.string().describe('Readable item name; expand receipt abbreviations where obvious'),
      item_id: z.string().nullable().describe('id from the stock list if it is clearly the same product, else null'),
      category: z.enum(PURCHASE_CATEGORIES),
      quantity: z.number().nullable().describe('How much was bought, in `unit`'),
      unit: z.string().nullable().describe('One of: pc, g, kg, ml, L, or the matched item\'s own unit'),
      line_total: z.number().nullable().describe('Price paid for this line after any line discount, before tax'),
    })
  ),
})

export async function POST(req: Request) {
  try {
    const supabase = await createClient()
    const { data: isMgr } = await supabase.rpc('is_manager_or_admin')
    if (!isMgr) return Response.json({ error: 'Managers only.' }, { status: 403 })

    const { purchase_id } = await req.json()
    const { data: purchase, error: pErr } = await supabase
      .from('purchases')
      .select('id, receipt_path, status')
      .eq('id', purchase_id)
      .single()
    if (pErr || !purchase?.receipt_path) return Response.json({ error: 'Receipt not found.' }, { status: 404 })
    if (purchase.status === 'saved') return Response.json({ error: 'This purchase is already saved.' }, { status: 400 })

    const { data: file, error: dErr } = await supabase.storage.from('receipts').download(purchase.receipt_path)
    if (dErr || !file) return Response.json({ error: 'Could not open the photo.' }, { status: 400 })
    const image = new Uint8Array(await file.arrayBuffer())

    const [{ data: items }, { data: sups }] = await Promise.all([
      supabase.from('inventory_items').select('id, name, unit, package_size, package_size_unit').eq('is_active', true).neq('category', 'prep_batch'),
      supabase.from('suppliers').select('id, name, charges_hst, hst_number'),
    ])
    const stockList = (items ?? [])
      .filter((i) => i.name !== 'Water')
      .map((i) => `${i.id} | ${i.name} | counted in ${i.unit}${i.package_size ? ` (1 ${i.unit} = ${i.package_size} ${i.package_size_unit})` : ''}`)
      .join('\n')

    const { output } = await generateText({
      model: MODEL,
      output: Output.object({ schema: receiptSchema }),
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `This is a purchase receipt for Rommana Café, a café in Kitchener, Ontario. Read every purchased line.

Rules:
- One entry per product line. Skip deposit/eco-fee lines by folding them into the product's line_total; skip subtotal/tax/total/payment lines (put those in the header fields).
- If a line has a discount/coupon right under it, subtract it from that product's line_total.
- quantity + unit should say how much product was bought, e.g. a "20x50 ct" case of cups = 1000 pc, a 20 kg bag of sugar = 20 kg, "2 x 3.8 L" lemon juice = 7.6 L, 2 cartons of 1 L cream = 2 L. Use the item's own counting unit only if that is clearer.
- item_id: match to the stock list below only when it is clearly the same product; otherwise null.
- category: Ingredients (food & drink used in recipes), Packaging (cups, lids, containers, bags, wrap), Cleaning & paper, Drinks for resale (cans/bottles sold as is), Equipment & smallwares, Other.
- Dates as YYYY-MM-DD. Money as plain numbers.

Stock list (id | name | unit):
${stockList}`,
            },
            { type: 'image', image, mediaType: 'image/jpeg' },
          ],
        },
      ],
    })

    const ids = new Set((items ?? []).map((i) => i.id))
    const storeName = output.store?.trim() || null
    const lower = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
    const supplier =
      storeName &&
      (sups ?? []).find((s) => {
        const a = lower(s.name)
        const b = lower(storeName)
        return b.includes(a) || a.includes(b) || (a.startsWith('costco') && b.includes('costco'))
      })

    await supabase
      .from('purchases')
      .update({
        store_name: storeName,
        supplier_id: supplier ? supplier.id : null,
        purchase_date: /^\d{4}-\d{2}-\d{2}$/.test(output.date ?? '') ? output.date : undefined,
        subtotal: output.subtotal,
        tax: supplier && supplier.charges_hst === false ? 0 : output.tax,
        hst_number: output.hst_number || (supplier ? supplier.hst_number : null),
        total: output.total,
        payment_method: output.payment_method,
      })
      .eq('id', purchase_id)

    // remember the store's HST number for next time
    if (supplier && output.hst_number && !supplier.hst_number) {
      await supabase.from('suppliers').update({ hst_number: output.hst_number }).eq('id', supplier.id)
    }

    await supabase.from('purchase_lines').delete().eq('purchase_id', purchase_id)
    const lines = output.lines.map((l, n) => {
      const itemId = l.item_id && ids.has(l.item_id) ? l.item_id : null
      return {
        purchase_id,
        line_no: n + 1,
        description: l.description,
        inventory_item_id: itemId,
        category: l.category,
        quantity: l.quantity,
        unit: l.unit,
        line_total: l.line_total,
        update_price: !!itemId && l.quantity != null && l.line_total != null,
        add_to_stock: false,
      }
    })
    if (lines.length) {
      const { error } = await supabase.from('purchase_lines').insert(lines)
      if (error) return Response.json({ error: error.message }, { status: 400 })
    }
    return Response.json({ ok: true, lines: lines.length })
  } catch (error) {
    const m = error instanceof Error ? error.message : 'Could not read the receipt.'
    const friendly = /gateway|auth|credit|unauthor|api key/i.test(m)
      ? 'The receipt reader isn’t switched on yet (AI Gateway). You can still type the receipt in by hand.'
      : m
    return Response.json({ error: friendly }, { status: 500 })
  }
}
