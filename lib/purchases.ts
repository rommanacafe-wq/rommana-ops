export const PURCHASE_CATEGORIES = [
  'Ingredients',
  'Packaging',
  'Cleaning & paper',
  'Drinks for resale',
  'Equipment & smallwares',
  'Other',
] as const

export type PurchaseCategory = (typeof PURCHASE_CATEGORIES)[number]

export const BUY_UNITS = ['pc', 'g', 'kg', 'ml', 'L', 'tea bags', 'bag', 'sleeve', 'box', 'case', 'pack', 'can', 'bottle', 'jug', 'carton', 'tub', 'jar', 'block', 'roll', 'bunch', 'tray']

/** Resize a phone photo so uploads are quick and the reader gets a clear image. */
export function shrinkImage(file: File, maxSide = 1800): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not read the photo'))), 'image/jpeg', 0.85)
    }
    img.onerror = () => reject(new Error('Could not read the photo'))
    img.src = url
  })
}
