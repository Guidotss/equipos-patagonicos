import {
  numberDocument,
  type Document,
  type DocumentContext,
} from '@/lib/documents/screens'
import { instrumentChangeRequiresReason } from './correction-reason'
import { effectiveHistorical, historicalShares } from './historical-shares'

/** Medios que cuentan como pago (o lo reservan); anulados y rechazados no. */
const COUNTING_STATUSES = new Set([
  'confirmed',
  'cleared',
  'pending',
  'legacy_recognized',
])

export type HistoricalDoubleCount = {
  /**
   * Facturas del trabajo (no NC) que todavía figuran cobradas en la carga histórica. Incluye las anuladas: su cobro
   * histórico sigue contando como pago sin factura del trabajo, y para reemplazarlo hay que restaurarlas.
   */
  invoices: Document[]
  /** Órdenes de pago vigentes con pagos sin factura para el trabajo. */
  paymentOrders: Document[]
  /** Esos pagos ya están acreditados o retenidos: cambiarle la factura a un destino guardado pide motivo. */
  reason: boolean
}

/**
 * Un pago cargado sin factura puede ser el comprobante real de un cobro de la carga histórica: así el mismo dinero se
 * cuenta dos veces (como pago sin factura y como cobro histórico) y el trabajo muestra crédito a favor. Si el trabajo
 * tiene las dos cosas, la ficha sugiere aplicar el pago a esa factura, que reemplaza el cobro histórico. Solo
 * sugiere: puede ser un anticipo real de otro trabajo de la misma obra.
 */
export function historicalDoubleCount(
  context: Pick<DocumentContext, 'documentos' | 'financeByDocument'>,
  budgetId: string,
): HistoricalDoubleCount | null {
  const shares = historicalShares(context)
  const invoices = context.documentos.filter(
    (document) =>
      document.tipo === 'factura' &&
      document.tipo_comprobante !== 'NC' &&
      effectiveHistorical(shares, document.id, budgetId) > BigInt(0),
  )
  if (!invoices.length) return null
  let reason = false
  const paymentOrders = context.documentos.filter((document) => {
    if (document.tipo !== 'orden_pago' || document.deleted_at) return false
    const finance = context.financeByDocument[document.id]
    if (!finance) return false
    const counting = new Map(
      finance.paymentInstruments
        .filter((instrument) => COUNTING_STATUSES.has(instrument.status))
        .map((instrument) => [instrument.id, instrument]),
    )
    const advances = finance.paymentAllocations.filter(
      (allocation) =>
        allocation.budgetId === budgetId &&
        !allocation.invoiceId &&
        counting.has(allocation.instrumentId),
    )
    if (
      advances.some((allocation) =>
        instrumentChangeRequiresReason(counting.get(allocation.instrumentId)!),
      )
    )
      reason = true
    return advances.length > 0
  })
  return paymentOrders.length ? { invoices, paymentOrders, reason } : null
}

/**
 * Texto del aviso alrededor de los enlaces a las órdenes de pago: «… abrí la orden de pago <enlace> y, en «Destino
 * del cobro», elegí esa factura …». Una factura anulada se restaura primero: si no, no aparece en «Factura».
 */
export function historicalDoubleCountText({
  invoices,
  paymentOrders,
  reason,
}: HistoricalDoubleCount): { before: string; after: string } {
  const voided = invoices.filter((invoice) => invoice.deleted_at)
  const subject =
    invoices.length === 1
      ? voided.length
        ? `La factura ${numberDocument(invoices[0])} está anulada, pero figura cobrada en la carga histórica,`
        : `La factura ${numberDocument(invoices[0])} figura cobrada en la carga histórica`
      : `Las facturas ${invoices
          .map(
            (invoice) =>
              `${numberDocument(invoice)}${invoice.deleted_at ? ' (anulada)' : ''}`,
          )
          .join(', ')} figuran cobradas en la carga histórica`
  const restore = !voided.length
    ? ''
    : invoices.length === 1
      ? 'restaurá la factura, '
      : voided.length === 1
        ? `restaurá la factura ${numberDocument(voided[0])}, `
        : 'restaurá las facturas anuladas, '
  return {
    before: `${subject} y este trabajo también tiene pagos sin factura. Si son el mismo cobro, ${restore}abrí ${
      paymentOrders.length === 1 ? 'la orden de pago ' : 'las órdenes de pago '
    }`,
    after: ` y, en «Destino del cobro», elegí ${
      invoices.length === 1 ? 'esa factura' : 'la factura que corresponde'
    } en «Factura». ${
      reason ? 'Después escribí un motivo y guardá' : 'Después guardá'
    }: así no se cuenta dos veces.`,
  }
}
