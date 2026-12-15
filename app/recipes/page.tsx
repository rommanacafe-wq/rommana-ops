'use client'

import { PANS, madeBatches } from '@/lib/pans'
import StaffNav from '@/components/StaffNav'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { amountInItemUnits } from '@/lib/units'
import { createClient } from '@/utils/supabase/client'

type InventoryItem = {
  id: string
  name: string
  unit: string
  cost?: number | null
  cost_per_unit?: number | null
  purchase_quantity?: number | null
  purchase_unit?: string | null
  package_size?: number | null
  package_size_unit?: string | null
}

type RecipeIngredient = {
  id: string
  inventory_item_id: string
  quantity: number
  unit: string
  inventory_items?: {
    id: string
    name: string
    unit: string
  } | null
}

type RecipeStep = {
  id: string
  step_number: number
  instruction: string
}

type Recipe = {
  id: string
  name: string
  recipe_type: string
  category: string | null
  yield_quantity: number
  yield_unit: string
  shelf_life_days: number | null
  selling_price: number | null
  internal_notes: string | null
  status: string | null
  pan_size?: string | null
  make_ahead_days?: number | null
  make_ahead_type?: string | null
  output_inventory_item_id?: string | null
  is_active?: boolean | null
  created_at: string
  recipe_ingredients?: RecipeIngredient[]
  recipe_steps?: RecipeStep[]
}

type IngredientRow = {
  inventory_item_id: string
  search: string
  quantity: string
  unit: string
  // kept as-is when saving so drink sizes, "2 pumps" etc. aren't lost
  size_label?: string | null
  display_amount?: string | null
  is_optional?: boolean
  deduct_stock?: boolean
  notes?: string | null
}

type StepRow = {
  instruction: string
  step_title?: string | null
  time_minutes?: number | null
  quality_note?: string | null
  reference_media_url?: string | null
}

const recipeTypes = [
  { value: 'food', label: 'Menu Item' },
  { value: 'drink', label: 'Drink' },
  { value: 'dessert', label: 'Dessert' },
  { value: 'prep_batch', label: 'Prep Batch' },
  { value: 'event_prep_item', label: 'Event Prep Item' },
  { value: 'catering_tray', label: 'Catering Tray' },
  { value: 'wholesale', label: 'Wholesale' },
]
const recipeStatuses = ['Draft', 'Testing', 'Finalized']

const categoryOptions = [
  'Drinks',
  'Syrup',
  'Filling',
  'Desserts',
  'Baked Goods',
  'Sandwiches',
  'Salads',
  'Waffles',
  'Manaeesh',
  'Cookies',
  'Croissants',
  'Kunafa',
]

const yieldUnitOptions = [
  'ml',
  'L',
  'g',
  'kg',
  'lb',
  'oz',
  'piece',
  'bag',
  'box',
  'tray',
  'slice',
  'jar',
  'bottle',
  'pan',
  'batch',
  'serving',
  'quarter tray',
  'half tray',
  'full tray',
  'cake',
]

export default function RecipesPage() {
  const supabase = createClient()

  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([])
  const [unitCosts, setUnitCosts] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [pageError, setPageError] = useState('')
  const [message, setMessage] = useState('')

  const [name, setName] = useState('')
  const [recipeType, setRecipeType] = useState<string>(recipeTypes[0].value)
  const [category, setCategory] = useState('')
  const [yieldQuantity, setYieldQuantity] = useState('')
  const [yieldUnit, setYieldUnit] = useState('')
  const [shelfLifeDays, setShelfLifeDays] = useState('')
  const [sellingPrice, setSellingPrice] = useState('')
  const [internalNotes, setInternalNotes] = useState('')
  const [status, setStatus] = useState('draft')
  const [submitting, setSubmitting] = useState(false)

  const [ingredients, setIngredients] = useState<IngredientRow[]>([
    { inventory_item_id: '', search: '', quantity: '', unit: '' },
  ])
  const [steps, setSteps] = useState<StepRow[]>([{ instruction: '' }])

  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null)
  const [loadingSelectedRecipe, setLoadingSelectedRecipe] = useState(false)
  const [editMessage, setEditMessage] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)

  const [editName, setEditName] = useState('')
  const [editRecipeType, setEditRecipeType] = useState<string>(recipeTypes[0].value)
  const [editCategory, setEditCategory] = useState('')
  const [editYieldQuantity, setEditYieldQuantity] = useState('')
  const [editYieldUnit, setEditYieldUnit] = useState('')
  const [editShelfLifeDays, setEditShelfLifeDays] = useState('')
  const [editSellingPrice, setEditSellingPrice] = useState('')
  const [editInternalNotes, setEditInternalNotes] = useState('')
  const [editStatus, setEditStatus] = useState('draft')
  const [editPanSize, setEditPanSize] = useState('')
  const [editMakeAhead, setEditMakeAhead] = useState('')
  const [editMakeAheadType, setEditMakeAheadType] = useState('')
  const [editIngredients, setEditIngredients] = useState<IngredientRow[]>([
    { inventory_item_id: '', search: '', quantity: '', unit: '' },
  ])
  const [editSteps, setEditSteps] = useState<StepRow[]>([{ instruction: '' }])
  const [activePicker, setActivePicker] = useState<string | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [listType, setListType] = useState<'menu' | 'catering' | 'prep' | 'drink'>('menu')
  const [listCat, setListCat] = useState<string | null>(null)
  const [listSearch, setListSearch] = useState('')
  const [showHidden, setShowHidden] = useState(false)

  async function loadPage() {
    try {
      setLoading(true)
      setPageError('')

      const { data: recipesData, error: recipesError } = await supabase
        .from('recipes')
        .select(`
          id,
          name,
          recipe_type,
          category,
          yield_quantity,
          yield_unit,
          shelf_life_days,
          selling_price,
          internal_notes,
          status,
          is_active,
          pan_size,
          output_inventory_item_id,
          created_at,
          recipe_ingredients (
            id
          )
        `)
        .order('created_at', { ascending: false })

      if (recipesError) {
        throw new Error(recipesError.message)
      }

      const { data: inventoryData, error: inventoryError } = await supabase
        .from('inventory_items')
        .select(
  'id, name, unit, cost, cost_per_unit, purchase_quantity, purchase_unit, package_size, package_size_unit'
)
        .order('name', { ascending: true })

      if (inventoryError) {
        throw new Error(inventoryError.message)
      }

      setRecipes((recipesData as Recipe[]) ?? [])
      setInventoryItems((inventoryData as InventoryItem[]) ?? [])
      supabase.rpc('item_unit_costs').then(({ data }) => {
        const m: Record<string, number> = {}
        ;((data as { id: string; unit_cost: number | null }[]) ?? []).forEach((r) => {
          if (r.unit_cost != null) m[r.id] = Number(r.unit_cost)
        })
        setUnitCosts(m)
      })
    } catch (error) {
      setPageError(
        error instanceof Error ? error.message : 'Failed to load recipes page.'
      )
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadPage()
  }, [])

  function addIngredientRow() {
    setIngredients((prev) => [
      ...prev,
      { inventory_item_id: '', search: '', quantity: '', unit: '' },
    ])
  }

  function removeIngredientRow(index: number) {
    setIngredients((prev) => prev.filter((_, i) => i !== index))
  }

  function updateIngredientRow(
    index: number,
    field: keyof IngredientRow,
    value: string
  ) {
    setIngredients((prev) =>
      prev.map((row, i) => {
        if (i !== index) return row
        // a changed amount makes the old wording ("2 pumps") wrong, so drop it
        if (field === 'quantity' || field === 'unit') return { ...row, [field]: value, display_amount: null }
        return { ...row, [field]: value }
      })
    )
  }

  function addStepRow() {
    setSteps((prev) => [...prev, { instruction: '' }])
  }

  function removeStepRow(index: number) {
    setSteps((prev) => prev.filter((_, i) => i !== index))
  }

  function updateStepRow(index: number, value: string) {
    setSteps((prev) =>
      prev.map((row, i) => (i === index ? { ...row, instruction: value } : row))
    )
  }

  function resetForm() {
    setName('')
    setRecipeType(recipeTypes[0].value)
    setCategory('')
    setYieldQuantity('')
    setYieldUnit('')
    setShelfLifeDays('')
    setSellingPrice('')
    setInternalNotes('')
    setStatus('draft')
    setIngredients([{ inventory_item_id: '', search: '', quantity: '', unit: '' }])
    setSteps([{ instruction: '' }])
  }

  function renderInventoryPicker(
    row: IngredientRow,
    onSearchChange: (value: string) => void,
    onSelect: (item: InventoryItem) => void,
    pickerId: string
  ) {
    const query = row.search.trim().toLowerCase()

    const filteredItems =
      query.length === 0
        ? []
        : inventoryItems
            .filter((item) => item.name.toLowerCase().includes(query))
            .slice(0, 8)

    const showDropdown =
      activePicker === pickerId && query.length > 0 && filteredItems.length > 0

    return (
      <div className="relative">
        <input
          value={row.search}
          onFocus={() => setActivePicker(pickerId)}
          onBlur={() => {
            setTimeout(() => {
              setActivePicker((current) => (current === pickerId ? null : current))
            }, 150)
          }}
          onChange={(e) => {
            onSearchChange(e.target.value)
          }}
          placeholder="Search inventory item"
          className="w-full rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
        />

        {showDropdown ? (
          <div className="absolute z-20 mt-2 max-h-60 w-full overflow-y-auto rounded-2xl border border-[#d9cbbd] bg-white shadow-lg">
            {filteredItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onSelect(item)
                  setActivePicker(null)
                }}
                className="block w-full border-b border-[#f3ece3] px-4 py-3 text-left text-sm text-[#2a1a1a] hover:bg-[#faf7f2]"
              >
                <div className="font-medium">{item.name}</div>
                <div className="text-xs text-[#6b5a52]">
                  {item.unit}
                  {item.package_size && item.package_size_unit
                    ? ` • ${item.package_size} ${item.package_size_unit}/${item.unit}`
                    : ''}
                </div>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    )
  }

  function getInventoryItemById(itemId: string) {
    return inventoryItems.find((item) => item.id === itemId)
  }

  function getUnitGroup(unit: string | null | undefined) {
    if (!unit) return null

    const normalized = unit.trim().toLowerCase()

    if (
      normalized === 'g' ||
      normalized === 'kg' ||
      normalized === 'lb' ||
      normalized === 'oz'
    ) return 'mass'
    if (normalized === 'ml' || normalized === 'l') return 'volume'
    if (
      normalized === 'piece' ||
      normalized === 'bag' ||
      normalized === 'box' ||
      normalized === 'tray' ||
      normalized === 'slice' ||
      normalized === 'jar' ||
      normalized === 'bottle' ||
      normalized === 'pan' ||
      normalized === 'batch' ||
      normalized === 'serving'
    ) {
      return 'count'
    }

    return normalized
  }

  function normalizeToBaseUnit(value: number, unit: string | null | undefined) {
    if (!unit) return null

    const normalized = unit.trim().toLowerCase()

    if (normalized === 'kg') return value * 1000
    if (normalized === 'g') return value
    if (normalized === 'lb') return value * 453.59237
    if (normalized === 'oz') return value * 28.349523125
    if (normalized === 'l') return value * 1000
    if (normalized === 'ml') return value

    return value
  }

  function areUnitsCompatible(
    purchaseUnit: string | null | undefined,
    usageUnit: string | null | undefined
  ) {
    return getUnitGroup(purchaseUnit) === getUnitGroup(usageUnit)
  }

  function getUsablePurchasedQuantity(item: InventoryItem | undefined) {
    if (!item) return null

    const purchaseQuantity = Number(item.purchase_quantity)
    const packageSize = Number(item.package_size)

    if (
      item.package_size &&
      item.package_size_unit &&
      !Number.isNaN(purchaseQuantity) &&
      !Number.isNaN(packageSize)
    ) {
      return {
        quantity: purchaseQuantity * packageSize,
        unit: item.package_size_unit,
      }
    }

    if (!Number.isNaN(purchaseQuantity) && item.purchase_unit) {
      return {
        quantity: purchaseQuantity,
        unit: item.purchase_unit,
      }
    }

    return null
  }

  // Cost of using `quantityUsed unit` of an item: converts to the item's own unit (e.g. g → tub),
  // then uses the same cost per unit as the Costs page (made-in-house items costed from their recipe).
  function getIngredientUsageCost(
    inventoryItem: InventoryItem | undefined,
    quantityUsed: string,
    usageUnit?: string
  ) {
    if (!inventoryItem) return null
    const qtyUsed = Number(quantityUsed)
    if (Number.isNaN(qtyUsed)) return null
    const unitCost = unitCosts[inventoryItem.id] ?? Number(inventoryItem.cost_per_unit)
    if (!unitCost || unitCost <= 0) return null
    // a made item used by the tray / batch: cost = that many batches of the recipe that makes it
    const maker = recipes.find((r) => r.output_inventory_item_id === inventoryItem.id && r.is_active !== false)
    const b = maker ? madeBatches(qtyUsed, usageUnit, maker) : null
    const amt = amountInItemUnits(
      { unit: inventoryItem.unit ?? '', package_size: inventoryItem.package_size, package_size_unit: inventoryItem.package_size_unit },
      b != null && maker ? b * Number(maker.yield_quantity) : qtyUsed,
      b != null && maker ? maker.yield_unit : usageUnit || inventoryItem.unit
    )
    return amt === null ? null : amt * unitCost
  }

  function getRecipeTotalCost(rows: IngredientRow[]) {
    return rows.reduce((sum, row) => {
      const item = getInventoryItemById(row.inventory_item_id)
      const usageCost = getIngredientUsageCost(item, row.quantity, row.unit)
      return sum + (usageCost || 0)
    }, 0)
  }

  function getCostPerYield(totalCost: number, yieldQuantityValue: string) {
    const qty = Number(yieldQuantityValue)
    if (Number.isNaN(qty) || qty <= 0) return null
    return totalCost / qty
  }

  function getMargin(costPerYield: number | null, sellingPriceValue: string) {
    const price = Number(sellingPriceValue)
    if (costPerYield === null || Number.isNaN(price)) return null
    return price - costPerYield
  }

  const estimatedRecipeCost = getRecipeTotalCost(ingredients)
  const estimatedCostPerYield = getCostPerYield(estimatedRecipeCost, yieldQuantity)
  const estimatedMargin = getMargin(estimatedCostPerYield, sellingPrice)

  const editEstimatedRecipeCost = getRecipeTotalCost(editIngredients)
  const editEstimatedCostPerYield = getCostPerYield(
    editEstimatedRecipeCost,
    editYieldQuantity
  )
  const editEstimatedMargin = getMargin(editEstimatedCostPerYield, editSellingPrice)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setSubmitting(true)
    setMessage('')

    try {
      if (!name.trim() || !recipeType || !yieldUnit.trim() || Number(yieldQuantity) <= 0) {
        setMessage('Name, recipe type, yield quantity, and yield unit are required.')
        return
      }

      const { data: recipe, error: recipeError } = await supabase
        .from('recipes')
        .insert([
          {
            name: name.trim(),
            recipe_type: recipeType,
            category: category.trim() || null,
            yield_quantity: Number(yieldQuantity),
            yield_unit: yieldUnit.trim(),
            shelf_life_days: shelfLifeDays === '' ? null : Number(shelfLifeDays),
            selling_price: sellingPrice === '' ? null : Number(sellingPrice),
            internal_notes: internalNotes.trim() || null,
            status,
          },
        ])
        .select()
        .single()

      if (recipeError) {
        setMessage(recipeError.message)
        return
      }

      const ingredientRows = ingredients
        .filter(
          (item) =>
            item.inventory_item_id &&
            item.quantity !== '' &&
            !Number.isNaN(Number(item.quantity)) &&
            item.unit.trim()
        )
        .map((item) => ({
          recipe_id: recipe.id,
          inventory_item_id: item.inventory_item_id,
          quantity: Number(item.quantity),
          unit: item.unit.trim(),
        }))

      if (ingredientRows.length > 0) {
        const { error: ingredientsError } = await supabase
          .from('recipe_ingredients')
          .insert(ingredientRows)

        if (ingredientsError) {
          setMessage(ingredientsError.message)
          return
        }
      }

      const stepRows = steps
        .filter((step) => step.instruction.trim())
        .map((step, index) => ({
          recipe_id: recipe.id,
          step_number: index + 1,
          instruction: step.instruction.trim(),
        }))

      if (stepRows.length > 0) {
        const { error: stepsError } = await supabase
          .from('recipe_steps')
          .insert(stepRows)

        if (stepsError) {
          setMessage(stepsError.message)
          return
        }
      }

      setMessage(`${name} saved successfully.`)
      resetForm()
      await loadPage()
    } finally {
      setSubmitting(false)
    }
  }

  async function openRecipe(recipeId: string) {
    try {
      setLoadingSelectedRecipe(true)
      setEditMessage('')

      const { data, error } = await supabase
        .from('recipes')
        .select(`
          id,
          name,
          recipe_type,
          category,
          yield_quantity,
          yield_unit,
          shelf_life_days,
          selling_price,
          internal_notes,
          status,
          pan_size,
          make_ahead_days,
          make_ahead_type,
          created_at,
          recipe_ingredients (
            id,
            inventory_item_id,
            quantity,
            unit,
            size_label,
            display_amount,
            is_optional,
            deduct_stock,
            notes,
            inventory_items (
              id,
              name,
              unit
            )
          ),
          recipe_steps (
            id,
            step_number,
            instruction,
            step_title,
            time_minutes,
            quality_note,
            reference_media_url
          )
        `)
        .eq('id', recipeId)
        .single()

      if (error) throw new Error(error.message)

      const raw = data as any

      const recipe: Recipe = {
        ...raw,
        recipe_ingredients: (raw.recipe_ingredients || []).map((ing: any) => ({
          ...ing,
          inventory_items: Array.isArray(ing.inventory_items)
            ? ing.inventory_items[0] ?? null
            : ing.inventory_items,
        })),
        recipe_steps: raw.recipe_steps || [],
      }

      const normalizedIngredients: IngredientRow[] =
        recipe.recipe_ingredients && recipe.recipe_ingredients.length > 0
          ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
            recipe.recipe_ingredients.map((ingredient: any) => ({
              inventory_item_id: ingredient.inventory_item_id,
              search: ingredient.inventory_items?.name || '',
              quantity: String(ingredient.quantity),
              unit: ingredient.unit,
              size_label: ingredient.size_label ?? null,
              display_amount: ingredient.display_amount ?? null,
              is_optional: ingredient.is_optional ?? false,
              deduct_stock: ingredient.deduct_stock ?? true,
              notes: ingredient.notes ?? null,
            }))
          : [{ inventory_item_id: '', search: '', quantity: '', unit: '' }]

      const sortedSteps =
        recipe.recipe_steps && recipe.recipe_steps.length > 0
          ? [...recipe.recipe_steps].sort((a, b) => a.step_number - b.step_number)
          : []

      const normalizedSteps: StepRow[] =
        sortedSteps.length > 0
          ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
            sortedSteps.map((step: any) => ({
              instruction: step.instruction,
              step_title: step.step_title ?? null,
              time_minutes: step.time_minutes ?? null,
              quality_note: step.quality_note ?? null,
              reference_media_url: step.reference_media_url ?? null,
            }))
          : [{ instruction: '' }]

      setSelectedRecipe(recipe)
      setEditName(recipe.name)
      setEditRecipeType(recipe.recipe_type)
      setEditCategory(recipe.category || '')
      setEditYieldQuantity(String(recipe.yield_quantity))
      setEditYieldUnit(recipe.yield_unit)
      setEditShelfLifeDays(
        recipe.shelf_life_days === null ? '' : String(recipe.shelf_life_days)
      )
      setEditSellingPrice(
        recipe.selling_price === null ? '' : String(recipe.selling_price)
      )
      setEditInternalNotes(recipe.internal_notes || '')
      setEditStatus(recipe.status || 'draft')
      setEditPanSize(recipe.pan_size || '')
      setEditMakeAhead(recipe.make_ahead_days ? String(recipe.make_ahead_days) : '')
      setEditMakeAheadType(recipe.make_ahead_type || '')
      setEditIngredients(normalizedIngredients)
      setEditSteps(normalizedSteps)
    } catch (error) {
      setEditMessage(
        error instanceof Error ? error.message : 'Failed to load recipe.'
      )
    } finally {
      setLoadingSelectedRecipe(false)
    }
  }

  function closeRecipeModal() {
    setSelectedRecipe(null)
    setEditMessage('')
  }

  function addEditIngredientRow() {
    setEditIngredients((prev) => [
      ...prev,
      { inventory_item_id: '', search: '', quantity: '', unit: '' },
    ])
  }

  function removeEditIngredientRow(index: number) {
    setEditIngredients((prev) => prev.filter((_, i) => i !== index))
  }

  function updateEditIngredientRow(
    index: number,
    field: keyof IngredientRow,
    value: string
  ) {
    setEditIngredients((prev) =>
      prev.map((row, i) => {
        if (i !== index) return row
        return { ...row, [field]: value }
      })
    )
  }

  function addEditStepRow() {
    setEditSteps((prev) => [...prev, { instruction: '' }])
  }

  function removeEditStepRow(index: number) {
    setEditSteps((prev) => prev.filter((_, i) => i !== index))
  }

  function updateEditStepRow(index: number, value: string) {
    setEditSteps((prev) =>
      prev.map((row, i) => (i === index ? { ...row, instruction: value } : row))
    )
  }

  async function handleUpdateRecipe(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!selectedRecipe) return

    if (selectedRecipe.recipe_type === 'drink' || editRecipeType === 'drink') {
      setEditMessage('Drinks are edited on Bar → Edit drinks (/bar/manage) so the per-size amounts are kept.')
      return
    }

    setSavingEdit(true)
    setEditMessage('')

    try {
      if (
        !editName.trim() ||
        !editRecipeType ||
        !editYieldUnit.trim() ||
        Number(editYieldQuantity) <= 0
      ) {
        setEditMessage('Name, recipe type, yield quantity, and yield unit are required.')
        return
      }

      const { error: recipeError } = await supabase
        .from('recipes')
        .update({
          name: editName.trim(),
          recipe_type: editRecipeType,
          category: editCategory.trim() || null,
          yield_quantity: Number(editYieldQuantity),
          yield_unit: editYieldUnit.trim(),
          shelf_life_days: editShelfLifeDays === '' ? null : Number(editShelfLifeDays),
          selling_price: editSellingPrice === '' ? null : Number(editSellingPrice),
          internal_notes: editInternalNotes.trim() || null,
          status: editStatus,
          pan_size: editPanSize || null,
          make_ahead_days: Number(editMakeAhead) > 0 ? Number(editMakeAhead) : null,
          make_ahead_type: Number(editMakeAhead) > 0 ? editMakeAheadType || 'full' : null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', selectedRecipe.id)

      if (recipeError) {
        setEditMessage(recipeError.message)
        return
      }

      const { error: deleteIngredientsError } = await supabase
        .from('recipe_ingredients')
        .delete()
        .eq('recipe_id', selectedRecipe.id)

      if (deleteIngredientsError) {
        setEditMessage(deleteIngredientsError.message)
        return
      }

      const ingredientRows = editIngredients
        .filter(
          (item) =>
            item.inventory_item_id &&
            item.quantity !== '' &&
            !Number.isNaN(Number(item.quantity)) &&
            item.unit.trim()
        )
        .map((item) => ({
          recipe_id: selectedRecipe.id,
          inventory_item_id: item.inventory_item_id,
          quantity: Number(item.quantity),
          unit: item.unit.trim(),
          size_label: item.size_label ?? null,
          display_amount: item.display_amount ?? null,
          is_optional: item.is_optional ?? false,
          deduct_stock: item.deduct_stock ?? true,
          notes: item.notes ?? null,
        }))

      if (ingredientRows.length > 0) {
        const { error: ingredientsError } = await supabase
          .from('recipe_ingredients')
          .insert(ingredientRows)

        if (ingredientsError) {
          setEditMessage(ingredientsError.message)
          return
        }
      }

      const { error: deleteStepsError } = await supabase
        .from('recipe_steps')
        .delete()
        .eq('recipe_id', selectedRecipe.id)

      if (deleteStepsError) {
        setEditMessage(deleteStepsError.message)
        return
      }

      const stepRows = editSteps
        .filter((step) => step.instruction.trim())
        .map((step, index) => ({
          recipe_id: selectedRecipe.id,
          step_number: index + 1,
          instruction: step.instruction.trim(),
          step_title: step.step_title ?? null,
          time_minutes: step.time_minutes ?? null,
          quality_note: step.quality_note ?? null,
          reference_media_url: step.reference_media_url ?? null,
        }))

      if (stepRows.length > 0) {
        const { error: stepsError } = await supabase
          .from('recipe_steps')
          .insert(stepRows)

        if (stepsError) {
          setEditMessage(stepsError.message)
          return
        }
      }

      await loadPage()
      closeRecipeModal()
    } finally {
      setSavingEdit(false)
    }
  }

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-8">
      <div className="mx-auto max-w-7xl"><StaffNav /></div>
      <div className="mx-auto max-w-7xl">
        <div className="mb-6">
          <p className="mb-2 text-sm uppercase tracking-[0.2em] text-[#620b0b]">
            Rommana Ops
          </p>
          <h1 className="text-3xl font-semibold text-[#2a1a1a]">Recipes</h1>
          <p className="mt-2 text-sm text-[#6b5a52]">
            Pick a section, then tap a recipe to edit it.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className={`mb-4 rounded-2xl px-5 py-3 font-semibold ${showAdd ? 'border border-[#d9cbbd] bg-white' : 'bg-[#620b0b] text-white'}`}
        >
          {showAdd ? 'Close new recipe' : '+ New recipe'}
        </button>

        {showAdd ? (
        <div className="mb-6 rounded-3xl border border-[#e7ddd1] bg-white p-6 shadow-sm">
          <h2 className="mb-4 text-lg font-semibold text-[#2a1a1a]">Add Recipe</h2>

          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="grid gap-3 md:grid-cols-4">
              <input
                placeholder="Recipe name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                required
              />

              <select
                value={recipeType}
                onChange={(e) => setRecipeType(e.target.value)}
                className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
              >
                {recipeTypes.map((type) => (
                  <option key={type.value} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>

              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
              >
                <option value="">Select Category</option>
                {categoryOptions.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>

              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
              >
                {recipeStatuses.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>

              <input
                placeholder="Yield quantity"
                type="number"
                step="0.01"
                value={yieldQuantity}
                onChange={(e) => setYieldQuantity(e.target.value)}
                className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                required
              />

              <select
                value={yieldUnit}
                onChange={(e) => setYieldUnit(e.target.value)}
                className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                required
              >
                <option value="">Select Yield Unit</option>
                {yieldUnitOptions.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>

              <input
                placeholder="Shelf life days"
                type="number"
                value={shelfLifeDays}
                onChange={(e) => setShelfLifeDays(e.target.value)}
                className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
              />

              <input
                placeholder="Selling price (optional)"
                type="number"
                step="0.01"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium text-[#2a1a1a]">
                Notes
              </label>
              <textarea
                value={internalNotes}
                onChange={(e) => setInternalNotes(e.target.value)}
                rows={3}
                placeholder="Draft notes, prep notes, storage notes, serving notes..."
                className="w-full rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
              />
            </div>

            <div className="rounded-2xl border border-[#e7ddd1] p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-lg font-semibold text-[#2a1a1a]">Ingredients</h3>
                <button
                  type="button"
                  onClick={addIngredientRow}
                  className="rounded-xl border border-[#d9cbbd] px-3 py-2 text-sm"
                >
                  Add Ingredient
                </button>
              </div>

              <div className="space-y-3">
                {ingredients.map((row, index) => {
                  const item = getInventoryItemById(row.inventory_item_id)
                  const usageCost = getIngredientUsageCost(item, row.quantity, row.unit)

                  return (
                    <div
                      key={index}
                      className="grid gap-3 md:grid-cols-[2fr_1fr_1fr_auto]"
                    >
                      <div>
                        {renderInventoryPicker(
                          row,
                          (searchValue) => {
                            updateIngredientRow(index, 'search', searchValue)
                            updateIngredientRow(index, 'inventory_item_id', '')
                          },
                          (item) => {
                            updateIngredientRow(index, 'inventory_item_id', item.id)
                            updateIngredientRow(index, 'search', item.name)
                            if (!row.unit) {
                              updateIngredientRow(index, 'unit', item.package_size_unit || item.unit || '')
                            }
                          },
                          `inventory-list-add-${index}`
                        )}
                      </div>

                      <div>
                        <input
                          placeholder="Quantity"
                          type="number"
                          step="0.01"
                          value={row.quantity}
                          onChange={(e) =>
                            updateIngredientRow(index, 'quantity', e.target.value)
                          }
                          className="w-full rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                        />
                        <div className="mt-1 text-xs text-[#6b5a52]">
                          {usageCost === null
                            ? 'No cost data'
                            : `Usage cost: $${usageCost.toFixed(4)}`}
                        </div>
                      </div>

                      <select
                        value={row.unit}
                        onChange={(e) =>
                          updateIngredientRow(index, 'unit', e.target.value)
                        }
                        className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                      >
                        <option value="">Select Unit</option>
                        {yieldUnitOptions.map((item) => (
                          <option key={item} value={item}>
                            {item}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => removeIngredientRow(index)}
                        disabled={ingredients.length === 1}
                        className="rounded-xl border border-[#d9cbbd] px-3 py-2 text-sm disabled:opacity-50"
                      >
                        Remove
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>

            <div className="rounded-2xl bg-[#faf7f2] px-4 py-4 text-sm text-[#2a1a1a]">
              <div className="font-medium">Recipe Cost Summary</div>
              <div className="mt-2 space-y-1 text-[#6b5a52]">
                <div>Total recipe cost: ${estimatedRecipeCost.toFixed(4)}</div>
                <div>
                  Cost per yield:{' '}
                  {estimatedCostPerYield === null
                    ? '—'
                    : `$${estimatedCostPerYield.toFixed(4)} / ${yieldUnit || 'unit'}`}
                </div>
                <div>
                  Margin:{' '}
                  {estimatedMargin === null ? '—' : `$${estimatedMargin.toFixed(4)}`}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-[#e7ddd1] p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-lg font-semibold text-[#2a1a1a]">Steps</h3>
                <button
                  type="button"
                  onClick={addStepRow}
                  className="rounded-xl border border-[#d9cbbd] px-3 py-2 text-sm"
                >
                  Add Step
                </button>
              </div>

              <div className="space-y-3">
                {steps.map((step, index) => (
                  <div key={index} className="grid gap-3 md:grid-cols-[auto_1fr_auto]">
                    <div className="flex items-center rounded-2xl bg-[#faf7f2] px-4 py-3 text-sm text-[#2a1a1a]">
                      Step {index + 1}
                    </div>

                    <input
                      placeholder="Instruction"
                      value={step.instruction}
                      onChange={(e) => updateStepRow(index, e.target.value)}
                      className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                    />

                    <button
                      type="button"
                      onClick={() => removeStepRow(index)}
                      disabled={steps.length === 1}
                      className="rounded-xl border border-[#d9cbbd] px-3 py-2 text-sm disabled:opacity-50"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="rounded-2xl bg-[#620b0b] px-5 py-3 text-white disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Save Recipe'}
            </button>
          </form>

          {message ? (
            <div className="mt-4 rounded-2xl border border-[#e7ddd1] bg-[#faf7f2] px-4 py-3 text-sm text-[#2a1a1a]">
              {message}
            </div>
          ) : null}
        </div>
        ) : null}

        {pageError ? (
          <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            Error loading recipes: {pageError}
          </div>
        ) : null}

        {(() => {
          const typeOf = (r: Recipe) =>
            r.recipe_type === 'drink'
              ? 'drink'
              : r.recipe_type === 'prep_batch'
                ? 'prep'
                : r.recipe_type === 'catering_tray' || r.recipe_type === 'wholesale'
                  ? 'catering'
                  : 'menu'
          const visible = recipes.filter((r) => showHidden || r.is_active !== false)
          const q = listSearch.trim().toLowerCase()
          const ofType = visible.filter((r) => typeOf(r) === listType)
          const counts = {
            menu: visible.filter((r) => typeOf(r) === 'menu').length,
            catering: visible.filter((r) => typeOf(r) === 'catering').length,
            prep: visible.filter((r) => typeOf(r) === 'prep').length,
            drink: visible.filter((r) => typeOf(r) === 'drink').length,
          }
          const cats = ofType.reduce<Record<string, Recipe[]>>((acc, r) => {
            ;(acc[r.category || 'No category'] ||= []).push(r)
            return acc
          }, {})
          const catNames = Object.keys(cats).sort()
          const list = q
            ? visible.filter((r) => r.name.toLowerCase().includes(q) || (r.category || '').toLowerCase().includes(q))
            : listCat
              ? (cats[listCat] ?? [])
              : []
          const typeLabel = (t: string) => recipeTypes.find((x) => x.value === t)?.label ?? t

          return (
            <div className="rounded-3xl border border-[#e7ddd1] bg-white p-5 shadow-sm">
              <div className="mb-4 flex flex-wrap items-center gap-2">
                {(
                  [
                    ['menu', '🍽️ Menu items & desserts'],
                    ['catering', '🧺 Catering & wholesale'],
                    ['prep', '🥣 Prep batches'],
                    ['drink', '☕ Drinks'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setListType(k)
                      setListCat(null)
                      setListSearch('')
                    }}
                    className={`rounded-full px-4 py-2 text-sm font-semibold ${
                      listType === k && !q ? 'bg-[#620b0b] text-white' : 'bg-[#faf7f2] text-[#2a1a1a]'
                    }`}
                  >
                    {label} <span className="opacity-70">({counts[k]})</span>
                  </button>
                ))}
                <input
                  value={listSearch}
                  onChange={(e) => setListSearch(e.target.value)}
                  placeholder="Search all recipes…"
                  className="ml-auto min-w-[200px] rounded-2xl border border-[#d9cbbd] px-4 py-2 outline-none focus:border-[#620b0b]"
                />
                <label className="flex items-center gap-1 text-sm text-[#6b5a52]">
                  <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
                  Show hidden
                </label>
              </div>

              {listType === 'drink' && !q ? (
                <p className="mb-4 rounded-2xl bg-[#faf7f2] px-4 py-3 text-sm text-[#6b5a52]">
                  Drinks are edited in{' '}
                  <Link href="/bar/manage" className="font-semibold text-[#620b0b] underline">
                    Bar → Edit drinks
                  </Link>{' '}
                  so the amounts for each size are kept. Tapping a drink below takes you there.
                </p>
              ) : null}

              {loading ? (
                <p className="py-6 text-center text-sm text-[#6b5a52]">Loading recipes...</p>
              ) : !q && !listCat ? (
                catNames.length === 0 ? (
                  <p className="py-6 text-center text-sm text-[#6b5a52]">No recipes here yet.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                    {catNames.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setListCat(c)}
                        className="rounded-2xl border border-[#e7ddd1] bg-[#faf7f2] p-4 text-left hover:border-[#620b0b]"
                      >
                        <p className="text-lg font-semibold text-[#2a1a1a]">{c}</p>
                        <p className="text-sm text-[#6b5a52]">
                          {cats[c].length} recipe{cats[c].length === 1 ? '' : 's'}
                        </p>
                      </button>
                    ))}
                  </div>
                )
              ) : (
                <>
                  {!q ? (
                    <div className="mb-3 flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setListCat(null)}
                        className="rounded-xl border border-[#d9cbbd] px-3 py-2 text-sm"
                      >
                        ← All sections
                      </button>
                      <h2 className="text-lg font-semibold text-[#2a1a1a]">{listCat}</h2>
                    </div>
                  ) : (
                    <p className="mb-3 text-sm text-[#6b5a52]">
                      {list.length} match{list.length === 1 ? '' : 'es'} for “{listSearch.trim()}”
                    </p>
                  )}
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {list.map((recipe) => {
                      const isDrink = recipe.recipe_type === 'drink'
                      const body = (
                        <>
                          <p className="font-semibold text-[#2a1a1a]">
                            {recipe.name}
                            {recipe.is_active === false ? (
                              <span className="ml-2 rounded-full bg-gray-200 px-2 py-0.5 text-[10px] font-bold text-gray-700">HIDDEN</span>
                            ) : null}
                          </p>
                          <p className="text-xs text-[#6b5a52]">
                            {q ? `${typeLabel(recipe.recipe_type)} · ${recipe.category || 'No category'} · ` : ''}
                            makes {recipe.yield_quantity} {recipe.yield_unit} · {recipe.recipe_ingredients?.length || 0} ingredients
                            {recipe.status ? ` · ${recipe.status}` : ''}
                          </p>
                        </>
                      )
                      const cls = 'block rounded-2xl border border-[#e7ddd1] px-4 py-3 text-left hover:border-[#620b0b] hover:bg-[#faf7f2]'
                      return isDrink ? (
                        <Link key={recipe.id} href="/bar/manage" className={cls}>
                          {body}
                        </Link>
                      ) : (
                        <button key={recipe.id} type="button" onClick={() => openRecipe(recipe.id)} className={cls}>
                          {body}
                        </button>
                      )
                    })}
                  </div>
                  {list.length === 0 ? <p className="py-4 text-sm text-[#6b5a52]">Nothing found.</p> : null}
                </>
              )}
            </div>
          )
        })()}

        <div className="mt-6">
          <Link href="/dashboard" className="text-sm text-[#620b0b] underline">
            Back to dashboard
          </Link>
        </div>
      </div>

      {selectedRecipe ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-3xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h2 className="text-2xl font-semibold text-[#2a1a1a]">Edit Recipe</h2>
                <p className="mt-1 text-sm text-[#6b5a52]">
                  Update recipe details, ingredients, and steps.
                </p>
              </div>

              <button
                type="button"
                onClick={closeRecipeModal}
                className="rounded-xl border border-[#d9cbbd] px-3 py-2 text-sm"
              >
                Close
              </button>
            </div>

            {loadingSelectedRecipe ? (
              <p className="text-sm text-[#6b5a52]">Loading recipe...</p>
            ) : (
              <form onSubmit={handleUpdateRecipe} className="space-y-6">
                <div className="grid gap-3 md:grid-cols-4">
                  <input
                    placeholder="Recipe name"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                    required
                  />

                  <select
                    value={editRecipeType}
                    onChange={(e) => setEditRecipeType(e.target.value)}
                    className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                  >
                    {recipeTypes.map((type) => (
                      <option key={type.value} value={type.value}>
                        {type.label}
                      </option>
                    ))}
                  </select>

                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                  >
                    <option value="">Select Category</option>
                    {categoryOptions.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>

                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value)}
                    className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                  >
                    {recipeStatuses.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>

                  <input
                    placeholder="Yield quantity"
                    type="number"
                    step="0.01"
                    value={editYieldQuantity}
                    onChange={(e) => setEditYieldQuantity(e.target.value)}
                    className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                    required
                  />

                  <select
                    value={editYieldUnit}
                    onChange={(e) => setEditYieldUnit(e.target.value)}
                    className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                    required
                  >
                    <option value="">Select Yield Unit</option>
                    {yieldUnitOptions.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>

                  <input
                    placeholder="Shelf life days"
                    type="number"
                    value={editShelfLifeDays}
                    onChange={(e) => setEditShelfLifeDays(e.target.value)}
                    className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                  />

                  <label className="flex flex-col text-sm text-[#6b5a52]">
                    Menu price (one size)
                    <input
                      placeholder="Menu price"
                      type="number"
                      step="0.01"
                      value={editSellingPrice}
                      onChange={(e) => setEditSellingPrice(e.target.value)}
                      className="rounded-2xl border border-[#d9cbbd] px-4 py-3 text-[#2a1a1a] outline-none focus:border-[#620b0b]"
                    />
                    <span className="mt-1 text-xs">Items with sizes (M / L / Iced): change prices in Stock → Costs → ✏️ Menu prices.</span>
                  </label>

                  <select
                    value={editPanSize}
                    onChange={(e) => setEditPanSize(e.target.value)}
                    className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                    title="The tray 1 batch is made in – lets the kitchen scale it to other trays"
                  >
                    <option value="">Tray: not baked in a tray</option>
                    {PANS.map((p) => (
                      <option key={p.key} value={p.key}>
                        1 batch fills: {p.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={editMakeAhead}
                    onChange={(e) => setEditMakeAhead(e.target.value)}
                    className="mt-2 w-full rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                    title="Used by event schedules: mix the dough/batter ahead, bake on bake day"
                  >
                    <option value="">Dough/batter: mix on the day it's baked</option>
                    <option value="1">Can be started 1 day ahead</option>
                    <option value="2">Can be started 2 days ahead</option>
                    <option value="3">Can be started 3 days ahead</option>
                  </select>
                  {Number(editMakeAhead) > 0 && (
                    <select
                      value={editMakeAheadType || 'full'}
                      onChange={(e) => setEditMakeAheadType(e.target.value)}
                      className="mt-2 w-full rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                    >
                      <option value="full">Ahead: the whole dough (baking powder only) – fridge</option>
                      <option value="dry_fat">Ahead: dry mix + fat only, no liquid (has yeast)</option>
                      <option value="dry">Ahead: weigh the dry mix only (batter mixed on the day)</option>
                    </select>
                  )}
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-[#2a1a1a]">
                    Notes
                  </label>
                  <textarea
                    value={editInternalNotes}
                    onChange={(e) => setEditInternalNotes(e.target.value)}
                    rows={3}
                    className="w-full rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                  />
                </div>

                <div className="rounded-2xl border border-[#e7ddd1] p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-lg font-semibold text-[#2a1a1a]">Ingredients</h3>
                    <button
                      type="button"
                      onClick={addEditIngredientRow}
                      className="rounded-xl border border-[#d9cbbd] px-3 py-2 text-sm"
                    >
                      Add Ingredient
                    </button>
                  </div>

                  <div className="space-y-3">
                    {editIngredients.map((row, index) => {
                      const item = getInventoryItemById(row.inventory_item_id)
                      const usageCost = getIngredientUsageCost(item, row.quantity, row.unit)

                      return (
                        <div
                          key={index}
                          className="grid gap-3 md:grid-cols-[2fr_1fr_1fr_auto]"
                        >
                          <div>
                            {(row.size_label || row.display_amount) && (
                              <div className="mb-1 flex flex-wrap gap-1 text-xs">
                                {row.size_label && <span className="rounded-full bg-[#620b0b] px-2 py-0.5 font-semibold text-white">{row.size_label}</span>}
                                {row.display_amount && <span className="rounded-full bg-[#f7f1e8] px-2 py-0.5 text-[#6b5a52]">shows as “{row.display_amount}”</span>}
                              </div>
                            )}
                            {renderInventoryPicker(
                              row,
                              (searchValue) => {
                                updateEditIngredientRow(index, 'search', searchValue)
                                updateEditIngredientRow(index, 'inventory_item_id', '')
                              },
                              (item) => {
                                updateEditIngredientRow(index, 'inventory_item_id', item.id)
                                updateEditIngredientRow(index, 'search', item.name)
                                if (!row.unit) {
                                  updateEditIngredientRow(
                                    index,
                                    'unit',
                                    item.package_size_unit || item.unit || ''
                                  )
                                }
                              },
                              `inventory-list-edit-${index}`
                            )}
                          </div>

                          <div>
                            <input
                              placeholder="Quantity"
                              type="number"
                              step="0.01"
                              value={row.quantity}
                              onChange={(e) =>
                                updateEditIngredientRow(index, 'quantity', e.target.value)
                              }
                              className="w-full rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                            />
                            <div className="mt-1 text-xs text-[#6b5a52]">
                              {usageCost === null
                                ? 'No cost data'
                                : `Usage cost: $${usageCost.toFixed(4)}`}
                            </div>
                          </div>

                          <select
                            value={row.unit}
                            onChange={(e) =>
                              updateEditIngredientRow(index, 'unit', e.target.value)
                            }
                            className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                          >
                            <option value="">Select Unit</option>
                            {yieldUnitOptions.map((item) => (
                              <option key={item} value={item}>
                                {item}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            onClick={() => removeEditIngredientRow(index)}
                            disabled={editIngredients.length === 1}
                            className="rounded-xl border border-[#d9cbbd] px-3 py-2 text-sm disabled:opacity-50"
                          >
                            Remove
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>

                <div className="rounded-2xl bg-[#faf7f2] px-4 py-4 text-sm text-[#2a1a1a]">
                  <div className="font-medium">Recipe Cost Summary</div>
                  <div className="mt-2 space-y-1 text-[#6b5a52]">
                    <div>Total recipe cost: ${editEstimatedRecipeCost.toFixed(4)}</div>
                    <div>
                      Cost per yield:{' '}
                      {editEstimatedCostPerYield === null
                        ? '—'
                        : `$${editEstimatedCostPerYield.toFixed(4)} / ${editYieldUnit || 'unit'}`}
                    </div>
                    <div>
                      Margin:{' '}
                      {editEstimatedMargin === null
                        ? '—'
                        : `$${editEstimatedMargin.toFixed(4)}`}
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-[#e7ddd1] p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-lg font-semibold text-[#2a1a1a]">Steps</h3>
                    <button
                      type="button"
                      onClick={addEditStepRow}
                      className="rounded-xl border border-[#d9cbbd] px-3 py-2 text-sm"
                    >
                      Add Step
                    </button>
                  </div>

                  <div className="space-y-3">
                    {editSteps.map((step, index) => (
                      <div key={index} className="grid gap-3 md:grid-cols-[auto_1fr_auto]">
                        <div className="flex items-center rounded-2xl bg-[#faf7f2] px-4 py-3 text-sm text-[#2a1a1a]">
                          Step {index + 1}
                        </div>

                        <input
                          placeholder="Instruction"
                          value={step.instruction}
                          onChange={(e) => updateEditStepRow(index, e.target.value)}
                          className="rounded-2xl border border-[#d9cbbd] px-4 py-3 outline-none focus:border-[#620b0b]"
                        />

                        <button
                          type="button"
                          onClick={() => removeEditStepRow(index)}
                          disabled={editSteps.length === 1}
                          className="rounded-xl border border-[#d9cbbd] px-3 py-2 text-sm disabled:opacity-50"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-2xl bg-[#620b0b] px-5 py-3 text-white disabled:opacity-60"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </form>
            )}

            {editMessage ? (
              <div className="mt-4 rounded-2xl border border-[#e7ddd1] bg-[#faf7f2] px-4 py-3 text-sm text-[#2a1a1a]">
                {editMessage}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </main>
  )
}