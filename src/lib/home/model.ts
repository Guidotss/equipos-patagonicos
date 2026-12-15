import { daysBetween } from '@/lib/format/dates'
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
      return { href: `/cotizaciones/${row.id}`, texto: 'Actualizar' }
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
