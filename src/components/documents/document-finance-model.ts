import type { TonePill } from '@/components/ui/pill'
import type {
  DocumentFinance,
  FinanceInput,
  InvoiceAllocation,
  PaymentAllocation,
  PaymentInstrument,
} from '@/lib/finance/contracts'
import {
  centsToDecimal,
  formatFinancialAmount,
  parseAmountCents,
  sumCents,
} from '@/lib/finance/amounts'
import {
  instrumentChangeRequiresReason,
  keepsSavedDestination,
} from '@/lib/finance/correction-reason'

const ZERO = BigInt(0)
const money = (cents: bigint) => formatFinancialAmount(centsToDecimal(cents))
/** Mientras se escribe, un importe incompleto todavía no suma. */
const typedCents = (value: string) => parseAmountCents(value) ?? ZERO

/** Línea de control en vivo: no bloquea el guardado, anticipa lo que valida la base. */
export type BalanceLine = {
  text: string
  tone: Extract<TonePill, 'exito' | 'aviso' | 'neutro'>
}

/** Misma suma que la regla de la base: cuentan todos los medios no anulados, también los rechazados. */
export function paymentInstrumentsTotal(
  instruments: PaymentInstrument[],
): bigint {
  return sumCents(
    instruments
      .filter((item) => item.status !== 'voided')
      .map((item) => typedCents(item.amount)),
  )
}

export function paymentInstrumentsLine(
  instruments: PaymentInstrument[],
  totalInput: string,
): BalanceLine {
  const current = paymentInstrumentsTotal(instruments)
  const total = parseAmountCents(totalInput)
  if (total === null)
    return totalInput.trim()
      ? {
          text: `Medios: ${money(current)} · revisá el monto de la orden`,
          tone: 'aviso',
        }
      : {
          text: `Medios: ${money(current)} · completá el monto de la orden`,
          tone: 'neutro',
        }
  const prefix = `Medios: ${money(current)} de ${money(total)}`
  if (current === total) return { text: `${prefix} · coinciden`, tone: 'exito' }
  return current < total
    ? { text: `${prefix} · faltan ${money(total - current)}`, tone: 'aviso' }
    : { text: `${prefix} · sobran ${money(current - total)}`, tone: 'aviso' }
}

/**
 * Distribuido es lo asignado a un trabajo. Las filas «Sin distribuir» no cuentan como distribuidas, pero sí para
 * detectar que las filas superan el total (la base exige que todas sumen exactamente la factura).
 * `assignsTotal`: la casilla «Asignar el total…» arma al guardar una fila por el total.
 */
export function invoiceDistributionLine(
  rows: InvoiceAllocation[],
  totalInput: string,
  assignsTotal: boolean,
): BalanceLine {
  const assigned = sumCents(
    rows
      .filter((row) => row.budgetId !== null)
      .map((row) => typedCents(row.amount)),
  )
  const undistributedRows = sumCents(
    rows
      .filter((row) => row.budgetId === null)
      .map((row) => typedCents(row.amount)),
  )
  const total = parseAmountCents(totalInput)
  if (total === null)
    return totalInput.trim()
      ? {
          text: `Distribuido: ${money(assigned)} · revisá el total de la factura`,
          tone: 'aviso',
        }
      : {
          text: `Distribuido: ${money(assigned)} · completá el total de la factura`,
          tone: 'neutro',
        }
  const distributed = assignsTotal && !rows.length ? total : assigned
  const prefix = `Distribuido: ${money(distributed)} de ${money(total)}`
  const excess = distributed + undistributedRows - total
  if (excess > ZERO)
    return {
      text: `${prefix} · se distribuyó ${money(excess)} de más`,
      tone: 'aviso',
    }
  const pending = total - distributed
  if (pending === ZERO) return { text: `${prefix} · completo`, tone: 'exito' }
  return { text: `${prefix} · sin distribuir ${money(pending)}`, tone: 'aviso' }
}

/**
 * Totales del panel de la orden de pago. «Acreditado y retenido» es solo dinero acreditado más retenciones: los
 * cobros anteriores al sistema van aparte, igual que sus remanentes sin asignar a un trabajo.
 */
export type PaymentOrderTotals = {
  money: bigint
  withholding: bigint
  legacy: bigint
  pending: bigint
  unassigned: bigint
  legacyUnassigned: bigint
  pendingUnassigned: bigint
  unclassified: bigint
}

export function paymentOrderTotals(
  instruments: PaymentInstrument[],
  allocations: PaymentAllocation[],
): PaymentOrderTotals {
  const active = instruments.filter((item) => item.status !== 'voided')
  const total = (items: PaymentInstrument[]) =>
    sumCents(items.map((item) => typedCents(item.amount)))
  const remainders = (items: PaymentInstrument[]) =>
    sumCents(
      items.map(
        (item) =>
          typedCents(item.amount) -
          sumCents(
            allocations
              .filter((row) => row.instrumentId === item.id)
              .map((row) => typedCents(row.amount)),
          ),
      ),
    )
  const credited = active.filter(
    (item) =>
      ['confirmed', 'cleared'].includes(item.status) &&
      item.kind !== 'withholding',
  )
  const withheld = active.filter(
    (item) => item.status === 'confirmed' && item.kind === 'withholding',
  )
  const legacy = active.filter((item) => item.status === 'legacy_recognized')
  const pending = active.filter(
    (item) =>
      ['check', 'transfer'].includes(item.kind) && item.status === 'pending',
  )
  return {
    money: total(credited),
    withholding: total(withheld),
    legacy: total(legacy),
    pending: total(pending),
    unassigned: remainders([...credited, ...withheld]),
    legacyUnassigned: remainders(legacy),
    pendingUnassigned: remainders(pending),
    unclassified: total(
      active.filter((item) => item.status === 'legacy_unclassified'),
    ),
  }
}

/** La fila ya estaba guardada sin trabajo: solo puede ser un destino heredado. */
export function isLegacyUnknownBudget(
  row: PaymentAllocation,
  persisted: PaymentAllocation[],
): boolean {
  return persisted.some(
    (item) =>
      item.id !== undefined && item.id === row.id && item.budgetId === null,
  )
}

/**
 * Cambio del trabajo de un destino. Elegir un trabajo quita la factura (las disponibles dependen del trabajo).
 * Volver a «Trabajo desconocido» solo es posible en el destino heredado guardado sin trabajo, y le devuelve el medio
 * y la factura guardados: es la única forma en que la base (write_payment_allocations) acepta un destino sin trabajo.
 */
export function changeAllocationBudget(
  row: PaymentAllocation,
  budgetId: string | null,
  persisted: PaymentAllocation[],
): PaymentAllocation {
  if (budgetId !== null) return { ...row, budgetId, invoiceId: null }
  const saved = persisted.find(
    (item) =>
      item.id !== undefined && item.id === row.id && item.budgetId === null,
  )
  return saved
    ? {
        ...row,
        budgetId: null,
        instrumentId: saved.instrumentId,
        invoiceId: saved.invoiceId,
      }
    : { ...row, budgetId: null, invoiceId: null }
}

export const MISSING_ALLOCATION_BUDGET = 'Elegí un trabajo para este destino.'

/**
 * Igual que write_payment_allocations: un destino sin trabajo solo se conserva si es el heredado guardado,
 * con el mismo medio y la misma factura. Devuelve los errores por campo.
 */
export function paymentAllocationBudgetErrors(
  rows: PaymentAllocation[],
  persisted: PaymentAllocation[],
): Record<string, string> {
  const errors: Record<string, string> = {}
  rows.forEach((row, index) => {
    if (row.budgetId !== null) return
    const keepsLegacy = persisted.some(
      (item) =>
        item.id !== undefined &&
        item.id === row.id &&
        item.budgetId === null &&
        item.instrumentId === row.instrumentId &&
        item.invoiceId === row.invoiceId,
    )
    if (!keepsLegacy)
      errors[`finance.paymentAllocations.${index}.budgetId`] =
        MISSING_ALLOCATION_BUDGET
  })
  return errors
}

/** Mismo importe aunque esté escrito distinto («100», «100.00», «100,00»); lo que no se entiende se compara tal cual. */
const amountKey = (value: string) =>
  parseAmountCents(value)?.toString() ?? `texto:${value}`

export const PAYMENT_CHANGE_REASON_REQUIRED =
  'Escribí un motivo antes de guardar: cambiaste pagos ya acreditados o retenidos, o destinos que ya tenían.'

/**
 * Misma regla que private.require_correction_reason al guardar una orden de pago: un medio guardado que ya cuenta
 * (acreditado, retenido o cobro anterior reconocido) o un cobro anterior al sistema pide motivo si cambia su tipo,
 * estado, importe o fecha de acreditación, o si se quita, se redirige o se achica un destino que ya tenía guardado
 * (keepsSavedDestination). Darle destino a lo que no lo tenía (filas nuevas o más importe en la misma fila) no lo
 * pide. La referencia, el banco y las fechas de recepción y vencimiento no cuentan. Anticipa el error de la base
 * para llevar el foco al motivo.
 */
export function paymentChangesRequireReason(
  persisted: Pick<DocumentFinance, 'paymentInstruments' | 'paymentAllocations'>,
  draft: Pick<DocumentFinance, 'paymentInstruments' | 'paymentAllocations'>,
): boolean {
  return persisted.paymentInstruments.some((saved) => {
    if (!instrumentChangeRequiresReason(saved)) return false
    const current = draft.paymentInstruments.find(
      (item) => item.id === saved.id,
    )
    return (
      !current ||
      current.kind !== saved.kind ||
      current.status !== saved.status ||
      amountKey(current.amount) !== amountKey(saved.amount) ||
      (current.settledOn ?? null) !== (saved.settledOn ?? null) ||
      persisted.paymentAllocations.some(
        (row) =>
          row.instrumentId === saved.id &&
          !keepsSavedDestination(row, draft.paymentAllocations),
      )
    )
  })
}

/** «FA 0001-00000123 · disponible $ 100,00»; sin trabajo no hay capacidad que mostrar. */
export function paymentInvoiceOptionLabel(
  invoice: { tipo_comprobante: string | null; numero: string | null },
  available: bigint | null,
): string {
  const name =
    `${invoice.tipo_comprobante ?? ''} ${invoice.numero || 'Sin número'}`.trim()
  if (available === null) return name
  return `${name} · disponible ${money(available > ZERO ? available : ZERO)}`
}

/** El reemplazo conserva el cheque y mueve sus destinos al nuevo medio. */
export function replaceTerminalCheck(
  snapshot: DocumentFinance,
  id: string,
  kind: Exclude<PaymentInstrument['kind'], 'legacy_unidentified'>,
  replacementId: string,
): DocumentFinance {
  const original = snapshot.paymentInstruments.find((item) => item.id === id)
  if (
    !original ||
    original.kind !== 'check' ||
    !['rejected', 'voided'].includes(original.status)
  )
    return snapshot
  return {
    ...snapshot,
    paymentInstruments: [
      ...snapshot.paymentInstruments.map((item) =>
        item.id === id ? { ...item, status: 'voided' as const } : item,
      ),
      {
        id: replacementId,
        kind,
        status: kind === 'check' ? 'pending' : 'confirmed',
        amount: original.status === 'rejected' ? original.amount : '',
        receivedOn: null,
        dueOn: null,
        settledOn: null,
        reference: '',
        bank: '',
      },
    ],
    paymentAllocations: snapshot.paymentAllocations.map((row) =>
      row.instrumentId === id ? { ...row, instrumentId: replacementId } : row,
    ),
  }
}

/** Conserva el texto inválido para que la validación indique la fila correspondiente. */
export function decimalInput(value: string): string {
  const cents = parseAmountCents(value)
  return cents === null ? value : centsToDecimal(cents)
}

export function invoiceDistribution(
  rows: InvoiceAllocation[],
  totalInput: string,
): { rows: InvoiceAllocation[]; remainder: bigint | null } {
  const total = parseAmountCents(totalInput)
  const amounts = rows.map((row) => parseAmountCents(row.amount))
  if (total === null || amounts.some((amount) => amount === null))
    return { rows, remainder: null }
  const remainder = total - sumCents(amounts as bigint[])
  const result = rows.map((row) => ({
    ...row,
    amount: decimalInput(row.amount),
    historicalSettledAmount: decimalInput(row.historicalSettledAmount),
  }))
  if (remainder > ZERO) {
    result.push({
      budgetId: null,
      equipmentId: null,
      equipmentStatus: 'unknown',
      amount: centsToDecimal(remainder),
      historicalSettledAmount: '0',
    })
  }
  return { rows: result, remainder }
}

/**
 * Una nota de crédito no modifica saldos ni la facturación, pero la base exige que toda factura (NC incluida) tenga
 * una distribución que sume exactamente su monto y que atribuya el cobro histórico importado
 * (validate_financial_client). Sin trabajo, el equipo solo puede ser «desconocido» (write_invoice_allocations).
 * Se arma una única fila sin trabajo por el total. Conserva el ID de una fila guardada y el cobro histórico, para que
 * guardar una NC sin cambios no altere su distribución. Sin un total válido no arma nada: el error es del monto.
 */
export function creditNoteDistribution(
  rows: InvoiceAllocation[],
  totalInput: string,
): InvoiceAllocation[] {
  const total = parseAmountCents(totalInput)
  if (total === null || total <= ZERO) return []
  const id =
    rows.find((row) => row.id !== undefined && row.budgetId === null)?.id ??
    rows.find((row) => row.id !== undefined)?.id
  const history = sumCents(
    rows.map((row) => typedCents(row.historicalSettledAmount)),
  )
  return [
    {
      ...(id === undefined ? {} : { id }),
      budgetId: null,
      equipmentId: null,
      equipmentStatus: 'unknown',
      amount: centsToDecimal(total),
      historicalSettledAmount: centsToDecimal(history),
    },
  ]
}

export function financeInput(
  type: string,
  snapshot: DocumentFinance,
  version: number | undefined,
  reason: string,
  total: string,
  invoiceType = '',
): FinanceInput | undefined {
  const common = {
    ...(version === undefined ? {} : { expectedVersion: version }),
    correctionReason: reason,
  }
  if (type === 'factura')
    return {
      ...common,
      invoiceAllocations:
        invoiceType === 'NC'
          ? creditNoteDistribution(snapshot.invoiceAllocations, total)
          : invoiceDistribution(snapshot.invoiceAllocations, total).rows,
    }
  if (type !== 'orden_pago') return undefined
  return {
    ...common,
    paymentInstruments: snapshot.paymentInstruments.map((row) => ({
      ...row,
      amount: decimalInput(row.amount),
    })),
    paymentAllocations: snapshot.paymentAllocations.map((row) => ({
      ...row,
      amount: decimalInput(row.amount),
    })),
  }
}
