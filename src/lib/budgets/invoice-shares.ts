import type { DocumentContext } from '@/lib/documents/screens'
import {
  centsToDecimal,
  parseDecimalCents,
  sumCents,
} from '@/lib/finance/amounts'
import {
  effectiveHistorical,
  historicalShares,
} from '@/lib/finance/historical-shares'

const ZERO = BigInt(0)
const cents = (value: string) => parseDecimalCents(value) ?? ZERO

/**
 * Medios que cancelan saldo, igual que v_financial_ledger: dinero acreditado (efectivo y transferencia confirmados,
 * cheque acreditado), retenciones confirmadas y cobros heredados reconocidos. Lo pendiente solo reserva.
 */
const SETTLING_STATUSES = new Set(['confirmed', 'cleared', 'legacy_recognized'])
/** Los que cancelan más los que reservan (cheque o transferencia por acreditar), como payment_count de v_presupuestos. */
const COUNTING_STATUSES = new Set([...SETTLING_STATUSES, 'pending'])

export type InvoiceShare = {
  /** Lo que la factura distribuyó a este trabajo. */
  amount: string
  /**
   * Saldo atribuido: la parte del trabajo menos su cobro anterior al sistema y los pagos con destino a esta factura y
   * este trabajo. Del cobro histórico cuenta solo lo que ninguna OP reemplazó: lo aplicado con OP no se suma.
   */
  balance: string
  /**
   * La factura tiene pagos sin trabajo (cobros heredados de «Trabajo desconocido») que la cancelan o la reservan: no
   * se sabe de qué parte salen, así que `balance` no es el saldo de este trabajo. Es lo mismo que deja el saldo del
   * presupuesto «por determinar» en v_presupuestos (balance_determinate).
   */
  indeterminate: boolean
  /** La parte del trabajo ya tiene algo cobrado (anterior al sistema o pagos acreditados o retenidos). */
  collected: boolean
  /** Otros trabajos a los que se distribuyó la factura. */
  sharedWith: { id: string; number: number | null }[]
  /** Parte de la factura todavía sin trabajo. */
  undistributed: string
  /** La factura no es solo de este trabajo: su total y su saldo no son los del trabajo. */
  split: boolean
}

/**
 * La parte de cada factura vigente (no NC) que corresponde a un trabajo, con la misma cuenta que «Saldo a cobrar» en
 * v_presupuestos: lo distribuido al trabajo menos el cobro histórico que ninguna OP reemplazó y los pagos reconocidos
 * con destino a (trabajo, factura). Así, la suma de los saldos atribuidos menos los pagos sin factura da el saldo del
 * trabajo.
 * Un pago heredado sin trabajo que cancela o reserva la factura deja la parte «por determinar» (`indeterminate`).
 * Necesita el contexto completo del cliente: un pago puede venir de una orden de pago de otro presupuesto.
 */
export function invoiceSharesForBudget(
  context: Pick<
    DocumentContext,
    'documentos' | 'financeByDocument' | 'budgets'
  >,
  budgetId: string,
): Record<string, InvoiceShare> {
  const settledByInvoice = new Map<string, bigint>()
  const withoutBudget = new Set<string>()
  for (const document of context.documentos) {
    if (document.tipo !== 'orden_pago' || document.deleted_at) continue
    const finance = context.financeByDocument[document.id]
    if (!finance) continue
    const statuses = new Map(
      finance.paymentInstruments.map((instrument) => [
        instrument.id,
        instrument.status,
      ]),
    )
    for (const allocation of finance.paymentAllocations) {
      const status = statuses.get(allocation.instrumentId)
      if (!allocation.invoiceId || !status) continue
      if (
        allocation.budgetId === null &&
        COUNTING_STATUSES.has(status) &&
        cents(allocation.amount) > ZERO
      ) {
        withoutBudget.add(allocation.invoiceId)
        continue
      }
      if (allocation.budgetId !== budgetId || !SETTLING_STATUSES.has(status))
        continue
      settledByInvoice.set(
        allocation.invoiceId,
        (settledByInvoice.get(allocation.invoiceId) ?? ZERO) +
          cents(allocation.amount),
      )
    }
  }
  const numbers = new Map(
    context.budgets.map((budget) => [budget.id, budget.numero]),
  )
  const history = historicalShares(context)
  const shares: Record<string, InvoiceShare> = {}
  for (const document of context.documentos) {
    if (
      document.tipo !== 'factura' ||
      document.deleted_at ||
      document.tipo_comprobante === 'NC'
    )
      continue
    const allocations =
      context.financeByDocument[document.id]?.invoiceAllocations ?? []
    const own = allocations.filter((row) => row.budgetId === budgetId)
    const amount = sumCents(own.map((row) => cents(row.amount)))
    const historical = effectiveHistorical(history, document.id, budgetId)
    const settled = settledByInvoice.get(document.id) ?? ZERO
    const undistributed = sumCents(
      allocations
        .filter((row) => row.budgetId === null)
        .map((row) => cents(row.amount)),
    )
    const others = [
      ...new Set(
        allocations
          .map((row) => row.budgetId)
          .filter((id): id is string => id !== null && id !== budgetId),
      ),
    ]
    const sharedWith = others
      .map((id) => ({ id, number: numbers.get(id) ?? null }))
      .sort((left, right) => (left.number ?? 0) - (right.number ?? 0))
    shares[document.id] = {
      amount: centsToDecimal(amount),
      balance: centsToDecimal(amount - historical - settled),
      indeterminate: withoutBudget.has(document.id),
      collected: historical + settled > ZERO,
      sharedWith,
      undistributed: centsToDecimal(undistributed),
      split: sharedWith.length > 0 || (undistributed > ZERO && amount > ZERO),
    }
  }
  return shares
}

export type InvoiceReconciliation = {
  /** Saldos atribuidos de las facturas que se ven en la ficha. */
  invoices: string
  /** Pagos sin factura (incluye cobros anteriores al sistema de facturas anuladas). */
  advances: string
  /** Saldos de facturas distribuidas a este trabajo que no están vinculadas a él (no se ven en la ficha). */
  unlinked: string
  balance: string
}

/**
 * Cuenta que explica por qué los saldos de las facturas de la ficha no suman «Saldo a cobrar». Sin diferencia, sin
 * facturas o con saldo indeterminado (el del trabajo o el de alguna de sus facturas) devuelve null. Si la cuenta no cierra tampoco se muestra: mejor nada que una
 * explicación equivocada.
 */
export function invoiceReconciliation({
  shares,
  linkedInvoiceIds,
  advances,
  balance,
}: {
  shares: Record<string, InvoiceShare>
  linkedInvoiceIds: string[]
  advances: string
  balance: string | null
}): InvoiceReconciliation | null {
  if (balance === null) return null
  const linked = new Set(linkedInvoiceIds.filter((id) => shares[id]))
  if (!linked.size) return null
  // Con la parte de alguna factura por determinar, la cuenta no explica nada (sus saldos no son los del trabajo).
  if (
    Object.values(shares).some(
      (share) =>
        share.indeterminate && (parseSigned(share.amount) ?? ZERO) > ZERO,
    )
  )
    return null
  const signed = (id: string) => parseSigned(shares[id].balance) ?? ZERO
  const invoices = sumCents([...linked].map(signed))
  const unlinked = sumCents(
    Object.keys(shares)
      .filter((id) => !linked.has(id))
      .map(signed),
  )
  const advance = parseSigned(advances)
  const expected = parseSigned(balance)
  if (advance === null || expected === null) return null
  if (invoices === expected) return null
  if (invoices - advance + unlinked !== expected) return null
  return {
    invoices: centsToDecimal(invoices),
    advances: centsToDecimal(advance),
    unlinked: centsToDecimal(unlinked),
    balance: centsToDecimal(expected),
  }
}

/** Decimal SQL con signo y sin tope de dígitos: los agregados pueden superar el límite de cada importe. */
function parseSigned(value: string): bigint | null {
  if (!/^-?\d+(\.\d{1,2})?$/.test(value)) return null
  const negative = value.startsWith('-')
  const [integer, fraction = ''] = (negative ? value.slice(1) : value).split(
    '.',
  )
  const amount = BigInt(integer) * BigInt(100) + BigInt(fraction.padEnd(2, '0'))
  return negative ? -amount : amount
}
