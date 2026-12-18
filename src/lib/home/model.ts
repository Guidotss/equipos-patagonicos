import {
  daysBetween,
  formatShortDate,
  todayArgentina,
} from '@/lib/format/dates'
import type { PendingHome } from './queries'

export const QUEUES_HOME = {
  seguimiento: {
    titulo: 'Seguimiento',
    descripcion:
      'Cotizaciones sin respuesta hace más de 5 días o que vencen en los próximos 7.',
    empty: 'No hay cotizaciones pendientes de seguimiento.',
    enlaceEmpty: '/cotizaciones',
    actionEmpty: 'Ver cotizaciones',
  },
  falta_oc: {
    titulo: 'Falta OC',
    descripcion:
      'Presupuestos en curso que todavía no tienen una orden de compra activa.',
    empty: 'Todos los presupuestos en curso tienen su orden de compra.',
    enlaceEmpty: '/presupuestos',
    actionEmpty: 'Ver presupuestos',
  },
  para_facturar: {
    titulo: 'Para facturar',
    descripcion: 'Remitos sin vínculo con una factura vigente.',
    empty: 'No hay remitos pendientes de facturación.',
    enlaceEmpty: '/documentos/nuevo',
    actionEmpty: 'Subir documento',
  },
  cobranzas: {
    titulo: 'Cobranzas',
    descripcion: 'Facturas con saldo por cobrar, por antigüedad.',
    empty: 'No hay facturas por cobrar.',
    enlaceEmpty: '/presupuestos',
    actionEmpty: 'Ver presupuestos',
  },
  actualizacion: {
    titulo: 'Actualización de tarifa',
    descripcion:
      'Presupuestos en curso con actualización vencida o en los próximos 30 días.',
    empty: 'No hay actualizaciones previstas para los próximos 30 días.',
    enlaceEmpty: '/presupuestos',
    actionEmpty: 'Ver presupuestos',
  },
} as const

export type QueueHome = keyof typeof QUEUES_HOME

/**
 * Colas que admiten «Omitir». Cobranzas no: ocultar una factura con saldo escondería plata adeudada (ahí se registra
 * el pago o se anula la factura). La base rechaza lo mismo.
 */
export const DISMISSIBLE_QUEUES = [
  'seguimiento',
  'falta_oc',
  'para_facturar',
  'actualizacion',
] as const

export type DismissibleQueue = (typeof DISMISSIBLE_QUEUES)[number]

/**
 * Cuándo vuelve a aparecer un omitido. La omisión vale mientras no cambie la fecha de referencia del pendiente: un
 * reenvío, una nueva fecha de actualización o otra fecha de inicio del período lo traen de vuelta. También vuelve si se resuelve
 * y se deshace (se carga la OC o se factura el remito y después se anula). Es la misma regla que aplica la base.
 */
export const DISMISSED_HINTS: Record<DismissibleQueue, string> = {
  seguimiento:
    'Cotizaciones que se sacaron de Seguimiento. Si se vuelven a enviar, reaparecen.',
  falta_oc:
    'Presupuestos que no van a tener orden de compra. Quedan fuera de la cola hasta que los vuelvas a mostrar o se cargue una OC y después se anule.',
  para_facturar:
    'Remitos que no se van a facturar. Quedan fuera de la cola hasta que los vuelvas a mostrar, cambie la fecha de inicio de su período o se facturen y se anule la factura.',
  actualizacion:
    'Actualizaciones de tarifa que se dejaron para más adelante. Si cambia la fecha de la próxima actualización, vuelven a aparecer.',
}

/** La misma regla, para la confirmación de «Omitir» de un pendiente. */
const REAPPEAR_NOTES: Record<DismissibleQueue, string> = {
  seguimiento: 'Si se vuelve a enviar, reaparece.',
  falta_oc: 'Si se carga una OC y después se anula, reaparece.',
  para_facturar:
    'Si cambia la fecha de inicio de su período, o si se factura y después se anula la factura, reaparece.',
  actualizacion: 'Si cambia la fecha de la próxima actualización, reaparece.',
}

/** Detalle de la confirmación de «Omitir»: dónde deja de verse, para quién y cuándo vuelve. */
export function dismissConfirmationDetail(queue: DismissibleQueue): string {
  return `Deja de verse en ${QUEUES_HOME[queue].titulo} para todo el personal. ${REAPPEAR_NOTES[queue]} Podés volver a mostrarlo desde «Omitidos».`
}

export function dismissedMessage(
  label: string,
  queue: DismissibleQueue,
  changed: boolean,
): string {
  const titulo = QUEUES_HOME[queue].titulo
  return changed
    ? `${label} omitido de ${titulo}`
    : `${label} ya estaba omitido de ${titulo}`
}

export function restoredMessage(
  label: string,
  queue: DismissibleQueue,
  changed: boolean,
): string {
  return changed
    ? `${label} vuelve a ${QUEUES_HOME[queue].titulo}`
    : `${label} ya se estaba mostrando`
}

/**
 * Texto de una cola sin filas. Si lo que falta está omitido, no afirma que no hay pendientes («Todos los presupuestos en
 * curso tienen su orden de compra» sería falso).
 */
export function emptyQueueText({
  queue,
  total,
  dismissed,
  complete,
}: {
  queue: QueueHome
  total: number
  dismissed: number
  complete: boolean
}): string {
  if (complete && total > 0) return 'No hay más pendientes en esta página.'
  if (dismissed > 0)
    return `No quedan pendientes a la vista en ${QUEUES_HOME[queue].titulo}: ${dismissed === 1 ? 'hay 1 omitido' : `hay ${dismissed} omitidos`}.`
  return QUEUES_HOME[queue].empty
}

export function isDismissibleQueue(value: unknown): value is DismissibleQueue {
  return (
    typeof value === 'string' &&
    (DISMISSIBLE_QUEUES as readonly string[]).includes(value)
  )
}

/** Vista de Inicio según la URL: todas las colas, «Ver todos» de una cola (`?cola=`) o sus omitidos (`&omitidos=1`). */
export type HomeView =
  | { kind: 'overview' }
  | { kind: 'queue'; queue: QueueHome; page: number }
  | { kind: 'dismissed'; queue: DismissibleQueue; page: number }

export function homeView(params: {
  cola?: unknown
  pagina?: unknown
  omitidos?: unknown
}): HomeView {
  const page = pageValid(params.pagina)
  if (params.omitidos === '1' && isDismissibleQueue(params.cola))
    return { kind: 'dismissed', queue: params.cola, page }
  if (isQueueHome(params.cola))
    return { kind: 'queue', queue: params.cola, page }
  return { kind: 'overview' }
}

export function homeHref({
  queue,
  dismissed = false,
  page = 1,
}: {
  queue?: QueueHome
  dismissed?: boolean
  page?: number
}): string {
  if (!queue) return '/'
  const params = new URLSearchParams({ cola: queue })
  if (dismissed && isDismissibleQueue(queue)) params.set('omitidos', '1')
  if (page > 1) params.set('pagina', String(page))
  return `/?${params}`
}

/** «N° 112779», «Remito R-0001-123» o el comprobante de la factura, como se muestra en cada cola. */
export function pendingTitle(numero: string | null, queue: QueueHome): string {
  const prefix =
    queue === 'para_facturar' ? 'Remito ' : queue === 'cobranzas' ? '' : 'N° '
  return `${prefix}${numero || 'Sin número'}`
}

/**
 * Cómo se nombra el pendiente en las acciones, los avisos y los nombres accesibles. Sin número (los remitos lo tienen
 * opcional) suma el cliente y la fecha para no repetir «Remito Sin número» en cada fila.
 */
export function pendingLabel(
  row: {
    numero: string | null
    cliente_razon_social: string | null
    fecha: string | null
  },
  queue: QueueHome,
): string {
  const title = pendingTitle(row.numero, queue)
  if (row.numero) return title
  return [
    title,
    row.cliente_razon_social,
    row.fecha ? formatShortDate(row.fecha) : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Ficha del pendiente: la cotización, el presupuesto o el documento. */
export function pendingHref(id: string | null, queue: QueueHome): string {
  if (queue === 'seguimiento' || queue === 'actualizacion')
    return `/cotizaciones/${id}`
  if (queue === 'falta_oc') return `/presupuestos/${id}`
  return `/documentos/${id}`
}

/** «Omitido por Thomas el 15/12/2026», en hora argentina. Sin autor si se dio de baja su usuario. */
export function dismissedByText(
  name: string | null | undefined,
  dismissedAt: string,
): string {
  const date = formatShortDate(todayArgentina(new Date(dismissedAt)))
  return name?.trim()
    ? `Omitido por ${name.trim()} el ${date}`
    : `Omitido el ${date}`
}

/**
 * Id de la tarjeta «Seguimiento interno» de la cotización (follow-up.tsx). Al entrar con este hash, la tarjeta baja
 * hasta el campo «Próxima actualización de tarifa» y lo enfoca.
 */
export const FOLLOW_UP_ANCHOR = 'seguimiento-interno'

/**
 * Acción de cada pendiente. Las que cargan un documento abren el formulario dentro de la ficha del presupuesto y bajan
 * hasta él (`#nuevo-documento`), igual que los enlaces de la ficha.
 */
export function pendingAction(
  row: Pick<PendingHome, 'id' | 'presupuesto_id' | 'canLinkInvoice'>,
  queue: QueueHome,
) {
  const budget = `/presupuestos/${row.presupuesto_id}`
  switch (queue) {
    case 'seguimiento':
      return { href: `/cotizaciones/${row.id}`, texto: 'Registrar respuesta' }
    case 'falta_oc':
      return {
        href: `${budget}?nuevo=orden_compra#nuevo-documento`,
        texto: 'Cargar OC',
      }
    case 'para_facturar':
      return {
        href: row.presupuesto_id
          ? `${budget}?nuevo=factura&remito=${row.id}#nuevo-documento`
          : `/documentos/${row.id}`,
        texto: row.presupuesto_id
          ? row.canLinkInvoice
            ? 'Nueva factura'
            : 'Facturar'
          : 'Ver remito',
      }
    case 'cobranzas':
      return {
        href: row.presupuesto_id
          ? `${budget}?nuevo=orden_pago&factura=${row.id}#nuevo-documento`
          : `/documentos/${row.id}`,
        texto: row.presupuesto_id ? 'Registrar pago' : 'Ver factura',
      }
    case 'actualizacion':
      // La fecha se cambia en la tarjeta de seguimiento, al pie de la cotización: el enlace baja hasta ella.
      return {
        href: `/cotizaciones/${row.id}#${FOLLOW_UP_ANCHOR}`,
        texto: 'Actualizar',
      }
  }
}

/**
 * Estado de una fila de «Actualización de tarifa»: «Vence el 15/01/2027» o «Venció el 01/12/2026». `dias` es el que
 * devuelve la cola (hoy menos la fecha de la próxima actualización): positivo si ya pasó.
 */
export function nextUpdateStatus(fecha: string, dias: number | null) {
  const overdue = (dias ?? 0) > 0
  return {
    texto: `${overdue ? 'Venció' : 'Vence'} el ${formatShortDate(fecha)}`,
    overdue,
  }
}

export function isQueueHome(value: unknown): value is QueueHome {
  return typeof value === 'string' && Object.hasOwn(QUEUES_HOME, value)
}

export function pageValid(value: unknown): number {
  if (typeof value !== 'string' || !/^\d{1,7}$/.test(value)) return 1
  return Math.max(1, Number(value))
}

export function vencimientoPending(fecha: string, today: string) {
  const dias = daysBetween(today, fecha)
  if (dias < 0)
    return { texto: `Venció hace ${-dias} d`, tone: 'peligro' as const }
  if (dias === 0) return { texto: 'Vence hoy', tone: 'peligro' as const }
  if (dias === 1) return { texto: 'Vence mañana', tone: 'aviso' as const }
  return {
    texto: `Vence en ${dias} d`,
    tone: dias <= 7 ? ('aviso' as const) : ('neutro' as const),
  }
}

export function antiguedadCobranza(dias: number) {
  if (dias >= 60) return { texto: '60+ días', tone: 'peligro' as const }
  if (dias >= 45) return { texto: '45+ días', tone: 'aviso' as const }
  if (dias >= 30) return { texto: '30+ días', tone: 'aviso' as const }
  return { texto: `${Math.max(dias, 0)} días`, tone: 'neutro' as const }
}
