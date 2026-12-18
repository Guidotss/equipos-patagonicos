import { isEditable } from '../actions-status'
import { newKey } from './keys'
import {
  syncDefaultNextUpdate,
  usesNextUpdate,
  withNextUpdate,
} from './next-update'
import { applyTemplate, createEditorBlocks } from './state'
import type { ActionEditor, ItemEditor, StatusEditor } from './types'

function insert<T>(list: T[], position: number, element: T): T[] {
  return [...list.slice(0, position), element, ...list.slice(position)]
}

/** Saca el elemento de `desde` y lo pone en `hasta` (como arrayMove de dnd-kit). */
function move<T>(list: T[], from: number, to: number): T[] {
  const copy = [...list]
  const [element] = copy.splice(from, 1)
  copy.splice(to, 0, element)
  return copy
}

/** Fila vacía: copia sección y unidad de la fila de referencia; sin referencia, la unidad típica del formato. */
function createItem(
  state: StatusEditor,
  reference: ItemEditor | undefined,
  section?: string,
): ItemEditor {
  return {
    clave: newKey(),
    seccion: section ?? reference?.seccion ?? '',
    descripcion: '',
    cantidad: '1',
    precio: '',
    isComplimentary: false,
    unidad:
      reference?.unidad ?? (state.formato === 'jornada' ? 'JORNADA' : 'UNIDAD'),
  }
}

function moveItem(items: ItemEditor[], from: number, to: number): ItemEditor[] {
  const valid = (index: number) =>
    Number.isInteger(index) && index >= 0 && index < items.length
  if (from === to || !valid(from) || !valid(to)) return items
  const list = move(items, from, to)
  const previous = list[to - 1]
  const next = list[to + 1]
  const moved = list[to]
  // Las secciones son rachas de filas consecutivas. Si la fila cae en el medio de otro grupo, se suma a ese grupo:
  // si conservara la suya, partiría el grupo en dos. En el borde entre dos grupos conserva su sección.
  if (
    previous &&
    next &&
    previous.seccion === next.seccion &&
    moved.seccion !== previous.seccion
  ) {
    list[to] = { ...moved, seccion: previous.seccion }
  }
  return list
}

/** Renombra la racha de filas consecutivas con la misma sección que la fila `clave` (no otras rachas iguales). */
function renameSection(
  items: ItemEditor[],
  key: string,
  section: string,
): ItemEditor[] {
  const index = items.findIndex((item) => item.clave === key)
  if (index < 0) return items
  const current = items[index].seccion
  let home = index
  while (home > 0 && items[home - 1].seccion === current) home--
  let end = index
  while (end < items.length - 1 && items[end + 1].seccion === current) end++
  return items.map((item, i) =>
    i >= home && i <= end ? { ...item, seccion: section } : item,
  )
}

/**
 * Bonificar guarda el precio escrito (priceBeforeComplimentary) y desmarcar lo devuelve. Una fila que llega bonificada
 * de la base no lo tiene: al desmarcarla vuelve a pedir el precio.
 */
function updateItem(
  item: ItemEditor,
  changes: Partial<Omit<ItemEditor, 'clave'>>,
): ItemEditor {
  const updated = { ...item, ...changes, clave: item.clave }
  if (updated.isComplimentary) {
    return item.isComplimentary
      ? { ...updated, precio: '0' }
      : { ...updated, precio: '0', priceBeforeComplimentary: item.precio }
  }
  if (item.isComplimentary && changes.isComplimentary === false) {
    const { priceBeforeComplimentary, ...rest } = updated
    return { ...rest, precio: priceBeforeComplimentary ?? '' }
  }
  return updated
}

/**
 * Las filas que siguen en la grilla y estaban más cerca de `key` en `order`, arriba y abajo (las borradas en el medio
 * no cuentan): entre esas dos estaba el ítem al borrarse.
 */
function orderNeighbors(
  items: ItemEditor[],
  key: string,
  order: string[] = [],
): { previous?: string; next?: string } {
  const at = order.indexOf(key)
  if (at < 0) return {}
  const present = new Set(items.map((item) => item.clave))
  const previous = order.slice(0, at).findLast((other) => present.has(other))
  const next = order.slice(at + 1).find((other) => present.has(other))
  return { previous, next }
}

/**
 * Dónde vuelve un ítem borrado: detrás de la fila más cercana que tenía arriba en `order` y que sigue en la grilla; si
 * no queda ninguna, delante de la más cercana que tenía abajo. Así, deshacer varios borrados en cualquier orden, o
 * después de mover otras filas, no lo deja en un lugar ajeno. Sin `order` (o sin vecinas), vuelve a `index`.
 */
function restorePosition(
  items: ItemEditor[],
  index: number,
  neighbors: { previous?: string; next?: string },
): number {
  const positions = new Map(items.map((item, i) => [item.clave, i]))
  if (neighbors.previous !== undefined)
    return (positions.get(neighbors.previous) ?? -1) + 1
  if (neighbors.next !== undefined)
    return positions.get(neighbors.next) ?? items.length
  return Number.isInteger(index)
    ? Math.min(Math.max(index, 0), items.length)
    : items.length
}

/**
 * La sección con la que vuelve: si queda pegado a una fila de su racha al borrarse, la que tenga ahora esa fila
 * (aunque se haya renombrado o movido). Si vuelve justo entre las dos filas que tenía alrededor al borrarse, la suya:
 * así estaba, aunque partiera en dos la sección de ellas (que al borrarlo se había juntado). Si no, y cae en el medio
 * de otra sección, esa (la misma regla que moveItem), para no partirla.
 */
function restoredSection(
  items: ItemEditor[],
  position: number,
  item: ItemEditor,
  neighbors: { previous?: string; next?: string },
  sectionMates: string[] = [],
): string {
  const previous = items[position - 1]
  const next = items[position]
  const mates = new Set(sectionMates)
  const mate = [previous, next].find((row) => row && mates.has(row.clave))
  if (mate) return mate.seccion
  const between =
    previous?.clave === neighbors.previous && next?.clave === neighbors.next
  if (between) return item.seccion
  if (previous && next && previous.seccion === next.seccion)
    return previous.seccion
  return item.seccion
}

/** Vuelve a poner un ítem borrado en su lugar (ver restorePosition y restoredSection). */
function restoreItem(
  items: ItemEditor[],
  action: Extract<ActionEditor, { tipo: 'restoreItem' }>,
): ItemEditor[] {
  const { item } = action
  if (items.some((current) => current.clave === item.clave)) return items
  const neighbors = orderNeighbors(items, item.clave, action.order)
  const position = restorePosition(items, action.index, neighbors)
  const seccion = restoredSection(
    items,
    position,
    item,
    neighbors,
    action.sectionMates,
  )
  return insert(
    items,
    position,
    seccion === item.seccion ? item : { ...item, seccion },
  )
}

/**
 * En una nueva, si los textos empiezan o dejan de usar la próxima actualización (se oculta, se muestra o se edita el
 * bloque que la imprime), el mes precargado la sigue como al cambiar de plantilla: se precarga si falta o se vacía si
 * era el precargado (syncDefaultNextUpdate). Un mes elegido a mano queda; sin el texto de la empresa no se toca.
 */
function followNextUpdate(
  before: StatusEditor,
  after: StatusEditor,
  companyNextUpdate: string | undefined,
): StatusEditor {
  if (
    companyNextUpdate === undefined ||
    usesNextUpdate(before) === usesNextUpdate(after)
  )
    return after
  return syncDefaultNextUpdate(after, companyNextUpdate)
}

/**
 * Todas las transiciones del editor. Pura salvo las claves nuevas (crypto.randomUUID). Si la acción no cambia nada
 * (mover fuera de rango, una clave que ya no existe), devuelve el mismo estado.
 */
export function reduceEditor(
  state: StatusEditor,
  action: ActionEditor,
): StatusEditor {
  switch (action.tipo) {
    case 'campo':
      if (action.campo === 'proximaActualizacion') {
        // Un solo control llena la fecha y el texto del PDF (decisión 7). Vaciarlo borra también el texto: el PDF
        // vuelve al valor de la empresa, igual antes y después de recargar. Mientras no se toque, el texto que trajo
        // la fila se conserva.
        return withNextUpdate(state, action.value)
      }
      return { ...state, [action.campo]: action.value }
    case 'dato':
      return {
        ...state,
        datos: { ...state.datos, [action.campo]: action.value },
      }
    case 'mostrarTotal':
      return { ...state, mostrarTotal: action.value }
    case 'cliente':
      return {
        ...state,
        cliente: action.cliente,
        contactoId: action.contactoId,
      }
    case 'plantilla': {
      const next = applyTemplate(state, action.plantilla)
      // En una nueva, la próxima actualización sigue a la plantilla: se precarga si el texto la usa (decisión 7).
      return action.companyNextUpdate === undefined
        ? next
        : syncDefaultNextUpdate(next, action.companyNextUpdate)
    }
    case 'agregarItem': {
      const index = action.despuesOf
        ? state.items.findIndex((item) => item.clave === action.despuesOf)
        : -1
      const reference = index >= 0 ? state.items[index] : state.items.at(-1)
      const next = createItem(state, reference, action.seccion)
      return {
        ...state,
        items: insert(
          state.items,
          index >= 0 ? index + 1 : state.items.length,
          next,
        ),
      }
    }
    case 'item':
      if (!state.items.some((item) => item.clave === action.clave)) return state
      return {
        ...state,
        items: state.items.map((item) =>
          item.clave === action.clave ? updateItem(item, action.changes) : item,
        ),
      }
    case 'moverItem': {
      const items = moveItem(state.items, action.desde, action.hasta)
      return items === state.items ? state : { ...state, items }
    }
    case 'quitarItem':
      if (!state.items.some((item) => item.clave === action.clave)) return state
      return {
        ...state,
        items: state.items.filter((item) => item.clave !== action.clave),
      }
    case 'restoreItem': {
      // Un «Deshacer» que llega tarde (la cotización ya se aprobó o se rechazó) no agrega filas que no se pueden guardar.
      if (!isEditable(state)) return state
      const items = restoreItem(state.items, action)
      return items === state.items ? state : { ...state, items }
    }
    case 'removeSectionItems': {
      const removedKeys = new Set(action.itemKeys)
      const items = state.items.filter((item) => !removedKeys.has(item.clave))
      return items.length === state.items.length ? state : { ...state, items }
    }
    case 'duplicarItem': {
      const index = state.items.findIndex((item) => item.clave === action.clave)
      if (index < 0) return state
      const copy = { ...state.items[index], clave: newKey() }
      return { ...state, items: insert(state.items, index + 1, copy) }
    }
    case 'renombrarSeccion': {
      const items = renameSection(state.items, action.clave, action.seccion)
      return items === state.items ? state : { ...state, items }
    }
    case 'agregarSeccion': {
      const next = createItem(
        state,
        state.items.at(-1),
        action.nombre.trim() || 'Nueva sección',
      )
      return { ...state, items: [...state.items, next] }
    }
    case 'bloque':
      if (!state.bloques.some((block) => block.clave === action.clave))
        return state
      return followNextUpdate(
        state,
        {
          ...state,
          bloques: state.bloques.map((block) =>
            block.clave === action.clave
              ? { ...block, ...action.changes, clave: block.clave }
              : block,
          ),
        },
        action.companyNextUpdate,
      )
    case 'moverBloque': {
      const index = state.bloques.findIndex(
        (block) => block.clave === action.clave,
      )
      const destination = index + action.direccion
      if (index < 0 || destination < 0 || destination >= state.bloques.length)
        return state
      return { ...state, bloques: move(state.bloques, index, destination) }
    }
    case 'restaurarBloques':
      return followNextUpdate(
        state,
        { ...state, bloques: createEditorBlocks(action.bloques) },
        action.companyNextUpdate,
      )
    case 'guardado':
      return {
        ...state,
        id: action.id,
        version: action.version,
        numero: action.numero,
      }
    case 'reemplazar':
      return action.estado
  }
}
