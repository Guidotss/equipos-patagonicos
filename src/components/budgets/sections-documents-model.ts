import type { TonePill } from '@/components/ui/pill'
import {
  STATUSES_COBRO,
  type Document,
  type Invoice,
} from '@/lib/documents/screens'
import { formatFinancialAmount, parseDecimalCents } from '@/lib/finance/amounts'
import { formatCurrency } from '@/lib/format/amounts'
import { formatShortDate } from '@/lib/format/dates'

type SummaryDocument = Pick<
  Document,
  'tipo' | 'tipo_comprobante' | 'fecha' | 'monto' | 'fecha_vencimiento'
>
type InvoiceBalance = Pick<Invoice, 'exact_balance'>

/** Una nota de crédito se guarda como respaldo: no resta saldo, así que no muestra saldo ni ofrece registrar pagos. */
export const isCreditNoteDocument = (
  document: Pick<Document, 'tipo' | 'tipo_comprobante'>,
) => document.tipo === 'factura' && document.tipo_comprobante === 'NC'

/** Pastilla del estado de cobro de una factura; la NC («No resta saldo») va en tono neutro. */
export function collectionStatusPill(status: string): {
  text: string
  tone: TonePill
} {
  const tone: TonePill =
    status === 'cobrada'
      ? 'exito'
      : status === 'parcial'
        ? 'info'
        : status === 'no_aplica'
          ? 'neutro'
          : 'aviso'
  return { text: STATUSES_COBRO[status] ?? status, tone }
}

/** «dd/mm/aaaa · Total $ X · Saldo $ Y · Vence dd/mm»; la NC muestra solo la fecha y el total. */
export function documentSummaryLine(
  document: SummaryDocument,
  invoice?: InvoiceBalance,
): string {
  const creditNote = isCreditNoteDocument(document)
  return [
    document.fecha ? formatShortDate(document.fecha) : 'Sin fecha',
    document.monto
      ? `${document.tipo === 'factura' ? 'Total ' : ''}${formatCurrency(document.monto)}`
      : null,
    invoice && !creditNote
      ? invoice.exact_balance == null
        ? 'Saldo por determinar'
        : `Saldo ${formatFinancialAmount(invoice.exact_balance)}`
      : null,
    document.fecha_vencimiento && !creditNote
      ? `Vence ${formatShortDate(document.fecha_vencimiento)}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** «Registrar pago» solo en facturas con saldo a cobrar; nunca en una NC. */
export function canRegisterPayment(
  document: Pick<Document, 'tipo' | 'tipo_comprobante'>,
  invoice?: InvoiceBalance,
): boolean {
  if (isCreditNoteDocument(document) || invoice?.exact_balance == null)
    return false
  const balance = parseDecimalCents(invoice.exact_balance)
  return balance !== null && balance > BigInt(0)
}
