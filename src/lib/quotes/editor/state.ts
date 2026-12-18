import { UNITS, readBlocks, type Block } from '@/lib/templates/content'
import { readData } from '../data'
import { EDITOR_STATUSES, EDITOR_FORMATS, EDITOR_ORIGINS } from './constants'
import { textPrice, textQuantity } from './numbers'
import { newKey } from './keys'
import { syncDefaultNextUpdate } from './next-update'
import type {
  BlockEditor,
  RowEditor,
  StatusEditor,
  TemplateEditor,
} from './types'

/** La base garantiza estos valores (CHECK): uno distinto es un error de programación. */
function oneOf<const T extends readonly string[]>(
  value: string,
  options: T,
  error: string,
): T[number] {
  if (!options.includes(value)) throw new Error(`${error}: ${value}`)
  return value as T[number]
}

export function createEditorBlocks(blocks: Block[]): BlockEditor[] {
  return blocks.map((block) => ({
    clave: newKey(),
    titulo: block.titulo,
    contenido: block.contenido,
    hidden: block.hidden,
  }))
}

/**
 * Una cotización nueva: borrador de la app, con la plantilla aplicada si hay una. Con `companyNextUpdate` (el texto de
 * la empresa) precarga la próxima actualización si el texto la usa (decisión 7); las plantillas no la llevan.
 */
export function statusNew(args: {
  plantilla: TemplateEditor | null
  firmanteId: string
  today: string
  companyNextUpdate?: string
}): StatusEditor {
  const empty: StatusEditor = {
    id: null,
    version: null,
    numero: null,
    estado: 'borrador',
    origen: 'app',
    cliente: null,
    contactoId: '',
    templateId: '',
    formato: 'mensual',
    equipoId: '',
    firmanteId: args.firmanteId,
    fecha: args.today,
    validezDias: '30',
    mostrarTotal: false,
    proximaActualizacion: '',
    asunto: '',
    intro: '',
    datos: readData({}),
    items: [],
    bloques: [],
    replacesA: null,
  }
  const state = args.plantilla ? applyTemplate(empty, args.plantilla) : empty
  return args.companyNextUpdate === undefined
    ? state
    : syncDefaultNextUpdate(state, args.companyNextUpdate)
}

/** El estado de una cotización guardada, tal como la lee la página (ver SELECT_EDITOR). */
export function statusFromRow(row: RowEditor): StatusEditor {
  return {
    id: row.id,
    version: row.updated_at,
    numero: row.numero,
    estado: oneOf(row.estado, EDITOR_STATUSES, 'Estado desconocido'),
    origen: oneOf(row.origen, EDITOR_ORIGINS, 'Origen desconocido'),
    cliente: {
      id: row.cliente.id,
      razon_social: row.cliente.razon_social,
      cuit: row.cliente.cuit,
    },
    contactoId: row.contacto_id ?? '',
    templateId: row.plantilla_id ?? '',
    formato: oneOf(row.formato, EDITOR_FORMATS, 'Formato desconocido'),
    equipoId: row.equipo_id ?? '',
    firmanteId: row.firmante_id ?? '',
    fecha: row.fecha,
    validezDias: String(row.validez_dias),
    mostrarTotal: row.mostrar_total,
    // La columna guarda el primer día del mes ('2026-11-01'); el control es <input type="month">.
    proximaActualizacion: row.fecha_proxima_actualizacion?.slice(0, 7) ?? '',
    asunto: row.asunto,
    intro: row.intro,
    datos: readData(row.datos),
    items: [...row.items]
      .sort((a, b) => a.orden - b.orden)
      .map((item) => ({
        clave: newKey(),
        seccion: item.seccion,
        descripcion: item.descripcion,
        cantidad: textQuantity(item.cantidad),
        precio: item.is_complimentary
          ? '0'
          : item.precio_unitario === null
            ? ''
            : textPrice(item.precio_unitario),
        isComplimentary: item.is_complimentary ?? false,
        unidad: oneOf(item.unidad, UNITS, 'Unidad desconocida'),
      })),
    bloques: createEditorBlocks(readBlocks(row.bloques)),
    replacesA: row.reemplaza_a,
  }
}

/**
 * Precarga lo que trae la plantilla: formato, asunto, introducción, textos, validez e ítems sin precio.
 * Cliente, contacto, equipo, firmante, fecha, datos, próxima actualización y "mostrar total" no cambian.
 */
export function applyTemplate(
  state: StatusEditor,
  template: TemplateEditor,
): StatusEditor {
  return {
    ...state,
    templateId: template.id,
    formato: template.formato,
    asunto: template.asunto,
    intro: template.intro,
    validezDias: String(template.validez_dias),
    items: template.items.map((item) => ({
      clave: newKey(),
      seccion: item.seccion,
      descripcion: item.descripcion,
      cantidad: textQuantity(item.cantidad),
      precio: item.isComplimentary ? '0' : '',
      isComplimentary: item.isComplimentary ?? false,
      unidad: item.unidad,
    })),
    bloques: createEditorBlocks(template.bloques),
  }
}
