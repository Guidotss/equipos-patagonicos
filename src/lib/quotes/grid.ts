// src/lib/quotes/grid.ts
// Lógica de la grilla de ítems del editor: filas de sección, cantidades y precios escritos o pegados, totales y
// adónde va el foco después de agregar o borrar, y los errores de guardado de cada fila. Pura (UI y Vitest). Las
// reglas de las secciones al mover o renombrar están en el reducer (editor.ts).
import type { AmountFormat } from '@/lib/format/amount-input'
import { formatAmountTable, parsePrice } from '@/lib/format/amounts'
import type { ItemEditor } from './editor/types'

type ItemGrid = Pick<ItemEditor, 'clave' | 'seccion'>

export type RowSection = {
  type: 'seccion'
  key: string
  index: number
  section: string
  number: number
}
export type RowGrid = RowSection | { type: 'item'; index: number }

/**
 * Filas a dibujar. Si algún ítem tiene sección (la plantilla por jornada), cada grupo consecutivo de la misma
 * sección lleva un encabezado, igual que en el PDF; `clave` e `indice` son los de su primer ítem.
 */
export function rowsGrid(items: ItemGrid[]): RowGrid[] {
  const withSections = items.some((item) => item.seccion.trim() !== '')
  const rows: RowGrid[] = []
  let number = 0
  items.forEach((item, index) => {
    if (
      withSections &&
      (index === 0 || items[index - 1].seccion !== item.seccion)
    ) {
      number += 1
      rows.push({
        type: 'seccion',
        key: item.clave,
        index,
        section: item.seccion,
        number,
      })
    }
    rows.push({ type: 'item', index })
  })
  return rows
}

/** Cantidad escrita al estilo argentino ("1", "2,5"): un número mayor a 0, o null. */
export function readQuantity(text: string): number | null {
  const quantity = parsePrice(text)
  return quantity !== null && quantity > 0 ? quantity : null
}

/** Precio escrito o pegado → texto de la celda ("39000000" → "39.000.000,00"); null si no es un monto. */
function priceText(text: string): string | null {
  const price = parsePrice(text)
  return price === null ? null : formatAmountTable(price)
}

/** Cómo queda la celda Precio al salir: "39000000" → "39.000.000,00". Lo que no es un monto queda igual. */
export function normalizePrice(text: string): string {
  return priceText(text) ?? text.trim()
}

/**
 * Precio unitario en `AmountInput`: se lee con `parsePrice` («2.5» es 2,50 y «1.000» es mil) y el editor guarda el
 * texto de la celda con formato ("1.950.000,00"), el mismo que deja `normalizePrice`.
 */
export const QUOTE_PRICE: AmountFormat = {
  display: priceText,
  value: priceText,
}

const roundAmount = (value: number) => Math.round(value * 100) / 100

/** Cantidad × precio, redondeado a centavos; null si falta alguno o no se entiende. */
export function totalLine(
  item: Pick<ItemEditor, 'cantidad' | 'precio' | 'isComplimentary'>,
): number | null {
  const quantity = readQuantity(item.cantidad)
  const price = item.isComplimentary ? 0 : parsePrice(item.precio)
  if (quantity === null || price === null) return null
  return roundAmount(quantity * price)
}

/** Total de la cotización (solo si todas las líneas tienen total, como el PDF) y cuántos ítems no tienen precio. */
export function totalGeneral(
  items: Pick<ItemEditor, 'cantidad' | 'precio' | 'isComplimentary'>[],
): {
  total: number | null
  withoutPrice: number
} {
  const withoutPrice = items.filter(
    (item) => !item.isComplimentary && parsePrice(item.precio) === null,
  ).length
  const totals = items.map((item) => totalLine(item))
  if (items.length === 0 || totals.some((total) => total === null))
    return { total: null, withoutPrice }
  return {
    total: roundAmount(
      totals.reduce<number>((sum, total) => sum + (total ?? 0), 0),
    ),
    withoutPrice,
  }
}

/** Nombre para una sección nueva que no se confunda ni se pegue con las que ya hay. */
export function nameSectionNew(items: ItemGrid[]): string {
  const groups = items.filter(
    (item, index) => index === 0 || items[index - 1].seccion !== item.seccion,
  ).length
  const names = new Set(items.map((item) => item.seccion))
  let number = groups + 1
  while (names.has(`Sección ${number}`)) number += 1
  return `Sección ${number}`
}

export type FocusRequest =
  /** La fila que quedó después de esta (Enter, Duplicar fila). */
  | { type: 'siguiente'; key: string }
  /** Esta fila (la vecina de una que se borró). */
  | { type: 'item'; key: string }
  /** La última fila (+ Agregar ítem). */
  | { type: 'ultimo' }
  /** El nombre de la última sección (+ Agregar sección). */
  | { type: 'seccionUltima' }

export type FocusDestination = {
  key: string
  field: 'descripcion' | 'seccion'
}

/**
 * Adónde va el foco después de un cambio en la grilla. Se calcula con la lista ya actualizada porque las claves
 * nuevas las pone el reducer.
 */
export function focusDestination(
  request: FocusRequest,
  items: ItemGrid[],
): FocusDestination | null {
  switch (request.type) {
    case 'siguiente': {
      const index = items.findIndex((item) => item.clave === request.key)
      const next = index === -1 ? undefined : items[index + 1]
      return next ? { key: next.clave, field: 'descripcion' } : null
    }
    case 'item':
      return items.some((item) => item.clave === request.key)
        ? { key: request.key, field: 'descripcion' }
        : null
    case 'ultimo': {
      const last = items.at(-1)
      return last ? { key: last.clave, field: 'descripcion' } : null
    }
    case 'seccionUltima': {
      let index = items.length - 1
      if (index < 0) return null
      while (index > 0 && items[index - 1].seccion === items[index].seccion)
        index -= 1
      return { key: items[index].clave, field: 'seccion' }
    }
  }
}

/** El ítem que recibe el foco cuando se borra otro: el anterior; si era el primero, el siguiente. */
export function neighborOnRemove(
  items: ItemGrid[],
  key: string,
): string | null {
  const index = items.findIndex((item) => item.clave === key)
  if (index === -1) return null
  return (items[index - 1] ?? items[index + 1])?.clave ?? null
}

/**
 * El orden que recuerda la grilla para «Deshacer»: las claves de ahora, con las de las filas que ya no están puestas
 * detrás de la que tenían arriba en `previous` (o al principio). Se actualiza en cada borrado, así un ítem borrado
 * después de otro sabe dónde estaba aquel (ver restoreItem en el reducer).
 */
export function orderWithRemoved(
  previous: string[],
  current: string[],
): string[] {
  const present = new Set(current)
  const result = [...current]
  let anchor: string | null = null
  for (const key of previous) {
    if (!present.has(key) && !result.includes(key)) {
      result.splice(anchor === null ? 0 : result.indexOf(anchor) + 1, 0, key)
    }
    anchor = key
  }
  return result
}

/** Las otras filas de la racha (sección consecutiva) de `key`: al deshacer su borrado vuelve con el nombre de ellas. */
export function sectionMates(items: ItemGrid[], key: string): string[] {
  const index = items.findIndex((item) => item.clave === key)
  if (index < 0) return []
  const section = items[index].seccion
  let start = index
  while (start > 0 && items[start - 1].seccion === section) start--
  let end = index
  while (end < items.length - 1 && items[end + 1].seccion === section) end++
  return items
    .slice(start, end + 1)
    .map((item) => item.clave)
    .filter((other) => other !== key)
}

/**
 * Texto del aviso al eliminar un ítem: nombra la descripción (recortada), no el número, que cambia en cuanto se borra
 * o se mueve otra fila.
 */
export function removedItemMessage(description: string): string {
  const text = description.replace(/\s+/g, ' ').trim()
  if (!text) return 'Se eliminó un ítem sin descripción'
  if (text.length <= 48) return `Se eliminó «${text}»`
  // Recortada en la última palabra entera que entra.
  const cut = text.slice(0, 48)
  const space = cut.lastIndexOf(' ')
  return `Se eliminó «${(space > 0 ? cut.slice(0, space) : cut).replace(/[\s(,.;:-]+$/, '')}…»`
}

/** Las claves de la racha concreta, aunque otra sección tenga el mismo nombre. */
export function sectionItemKeys(items: ItemGrid[], key: string): string[] {
  const start = items.findIndex((item) => item.clave === key)
  if (start < 0) return []
  const keys: string[] = []
  for (
    let index = start;
    index < items.length && items[index].seccion === items[start].seccion;
    index++
  ) {
    keys.push(items[index].clave)
  }
  return keys
}

/** Al borrar una sección, enfoca el vecino anterior que sobrevive; si no hay, el siguiente. */
export function neighborAfterRemoval(
  items: ItemGrid[],
  itemKeys: string[],
): string | null {
  const removedKeys = new Set(itemKeys)
  const first = items.findIndex((item) => removedKeys.has(item.clave))
  if (first < 0) return null
  return (
    items.slice(0, first).findLast((item) => !removedKeys.has(item.clave))
      ?.clave ??
    items.slice(first + 1).find((item) => !removedKeys.has(item.clave))
      ?.clave ??
    null
  )
}

/** Celdas de un ítem que pueden traer un error de guardado. */
export type FieldGrid =
  'seccion' | 'descripcion' | 'cantidad' | 'precio' | 'unidad'
export type ErrorsItem = Partial<Record<FieldGrid, string>>

const PATH_CELL = /^items\.(\d+)\.(seccion|descripcion|cantidad|precio|unidad)$/

/**
 * Errores de guardado de los ítems por clave de fila. Las rutas ('items.2.precio') usan la posición de cada ítem en
 * lo que se mandó a guardar, así que `claves` son las de esos ítems (en ese orden), no las de la lista que haya cuando
 * vuelve la respuesta: así la marca queda en el ítem que la tuvo aunque mientras tanto o después se agregue,
 * duplique, mueva o borre otro.
 */
export function errorsByKey(
  errors: Record<string, string>,
  keys: string[],
): Record<string, ErrorsItem> {
  const byKey: Record<string, ErrorsItem> = {}
  for (const [path, message] of Object.entries(errors)) {
    const parts = PATH_CELL.exec(path)
    const key = parts ? keys[Number(parts[1])] : undefined
    if (!parts || key === undefined) continue
    byKey[key] = { ...byKey[key], [parts[2] as FieldGrid]: message }
  }
  return byKey
}
