import type { TonePill } from '@/components/ui/pill'
import type {
  InvoiceReconciliation,
  InvoiceShare,
} from '@/lib/budgets/invoice-shares'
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
type ShareSummary = Pick<
  InvoiceShare,
  | 'amount'
  | 'balance'
  | 'collected'
  | 'split'
  | 'undistributed'
  | 'indeterminate'
>

const ZERO = BigInt(0)
const isPositive = (value: string) => {
  const cents = parseDecimalCents(value)
  return cents !== null && cents > ZERO
}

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

/**
 * Estado de cobro de la parte de este trabajo en una factura repartida, con las reglas de v_facturas: sin saldo es
 * Cancelada, con algo cobrado Parcial y, si no, Vencida o Por cobrar según el vencimiento. Si la factura no es solo de
 * este trabajo pero no le distribuyó nada, o si el saldo de la parte está por determinar (pagos heredados sin trabajo),
 * queda el estado de la factura (null).
 */
export function shareCollectionStatus(
  share: ShareSummary,
  dueDate: string | null,
  today: string,
): string | null {
  if (!share.split || share.indeterminate || !isPositive(share.amount))
    return null
  if (!isPositive(share.balance)) return 'cobrada'
  if (share.collected) return 'parcial'
  return dueDate && dueDate < today ? 'vencida' : 'pendiente'
}

/**
 * Partes de la línea de resumen. Una factura repartida entre trabajos muestra primero la parte de este trabajo y su
 * saldo atribuido (los mismos números que «Facturado» y «Saldo a cobrar»); el total y el saldo de la factura completa
 * van en invoiceTotalParts. La NC muestra solo la fecha y el total.
 */
export function documentSummaryParts(
  document: SummaryDocument,
  invoice?: InvoiceBalance,
  share?: ShareSummary,
): string[] {
  const creditNote = isCreditNoteDocument(document)
  const shared = Boolean(share?.split) && !creditNote
  return [
    document.fecha ? formatShortDate(document.fecha) : 'Sin fecha',
    shared && share
      ? isPositive(share.amount)
        ? `Este trabajo ${formatFinancialAmount(share.amount)}`
        : 'Sin importe para este trabajo'
      : document.monto
        ? `${document.tipo === 'factura' ? 'Total ' : ''}${formatCurrency(document.monto)}`
        : null,
    shared && share
      ? isPositive(share.amount)
        ? share.indeterminate
          ? 'Saldo por determinar'
          : `Saldo ${formatFinancialAmount(share.balance)}`
        : null
      : invoice && !creditNote
        ? invoice.exact_balance == null
          ? 'Saldo por determinar'
          : `Saldo ${formatFinancialAmount(invoice.exact_balance)}`
        : null,
    document.fecha_vencimiento && !creditNote
      ? `Vence ${formatShortDate(document.fecha_vencimiento)}`
      : null,
  ].filter((part): part is string => Boolean(part))
}

/** «dd/mm/aaaa · Total $ X · Saldo $ Y · Vence dd/mm»; en una factura repartida, «Este trabajo $ X · Saldo $ Y». */
export function documentSummaryLine(
  document: SummaryDocument,
  invoice?: InvoiceBalance,
  share?: ShareSummary,
): string {
  return documentSummaryParts(document, invoice, share).join(' · ')
}

/** Dato secundario de una factura repartida: el total y el saldo de toda la factura, y lo que falta distribuir. */
export function invoiceTotalParts(
  document: Pick<Document, 'tipo' | 'tipo_comprobante' | 'monto'>,
  invoice?: InvoiceBalance,
  share?: ShareSummary,
): string[] {
  if (!share?.split || isCreditNoteDocument(document)) return []
  return [
    document.monto != null
      ? `Total de la factura ${formatCurrency(document.monto)}`
      : null,
    invoice
      ? invoice.exact_balance == null
        ? 'Saldo de la factura por determinar'
        : `Saldo de la factura ${formatFinancialAmount(invoice.exact_balance)}`
      : null,
    isPositive(share.undistributed)
      ? `Sin distribuir ${formatFinancialAmount(share.undistributed)}`
      : null,
  ].filter((part): part is string => Boolean(part))
}

/**
 * «Registrar pago» solo con saldo a cobrar (el de este trabajo, si la factura está repartida); nunca en una NC. Si el
 * saldo de la parte está por determinar, manda el de la factura: una factura ya cobrada no ofrece registrar otro pago.
 */
export function canRegisterPayment(
  document: Pick<Document, 'tipo' | 'tipo_comprobante'>,
  invoice?: InvoiceBalance,
  share?: Pick<InvoiceShare, 'balance' | 'split' | 'indeterminate'>,
): boolean {
  if (isCreditNoteDocument(document)) return false
  if (share?.split && !share.indeterminate) return isPositive(share.balance)
  if (invoice?.exact_balance == null) return false
  return isPositive(invoice.exact_balance)
}

const signedAmount = (value: string) =>
  value.startsWith('-')
    ? { negative: true, amount: formatFinancialAmount(value.slice(1)) }
    : { negative: false, amount: formatFinancialAmount(value) }
const isZero = (value: string) => /^-?0+(\.0+)?$/.test(value)

/**
 * La cuenta debajo de Facturas cuando los saldos de las facturas no dan «Saldo a cobrar»:
 * «Saldos de facturas $ X − pagos sin factura $ Y = saldo a cobrar $ Z». Cada término va aparte para no cortarlo.
 */
export function reconciliationParts(
  reconciliation: InvoiceReconciliation,
): string[] {
  const advances = signedAmount(reconciliation.advances)
  const unlinked = signedAmount(reconciliation.unlinked)
  const balance = signedAmount(reconciliation.balance)
  return [
    `Saldos de facturas ${formatFinancialAmount(reconciliation.invoices)}`,
    isZero(reconciliation.advances)
      ? null
      : `${advances.negative ? '+' : '−'} pagos sin factura ${advances.amount}`,
    isZero(reconciliation.unlinked)
      ? null
      : `${unlinked.negative ? '−' : '+'} otras facturas de este trabajo ${unlinked.amount}`,
    `= ${balance.negative ? 'crédito a favor' : 'saldo a cobrar'} ${balance.amount}`,
  ].filter((part): part is string => Boolean(part))
}
