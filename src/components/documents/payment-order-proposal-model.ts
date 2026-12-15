import type {
  DocumentFinance,
  PaymentInstrument,
} from '@/lib/finance/contracts'
import type { PaymentOrderProposal } from '@/lib/documents/payment-order-extraction'
import { todayArgentina, isDate } from '@/lib/format/dates'
import {
  centsToDecimal,
  formatFinancialAmount,
  parseDecimalCents,
  sumCents,
} from '@/lib/finance/amounts'

const ZERO = BigInt(0)
const money = (cents: bigint) => formatFinancialAmount(centsToDecimal(cents))

export const PROPOSAL_DATE_ERROR =
  'Completá una fecha válida, que no sea futura, para cada retención.'
/** El lector solo reconoce cheques y retenciones: una orden pagada en efectivo o por transferencia no trae medios. */
export const PROPOSAL_NO_INSTRUMENTS =
  'No encontramos cheques ni retenciones en el PDF. Cargá los medios a mano en «Medios de pago».'
export const PROPOSAL_NO_TOTAL =
  'No pudimos leer el total de la orden. Cargá los datos a mano.'

/** La emisión de la orden, si el lector la extrajo y no es futura: la base rechaza retenciones con fecha futura. */
export function defaultWithholdingDate(
  proposal: PaymentOrderProposal,
  today = todayArgentina(),
): string {
  const issuedOn = proposal.issuedOn
  return issuedOn && isDate(issuedOn) && issuedOn <= today ? issuedOn : ''
}

/** Fecha de cada retención: la que escribió el usuario o, si no tocó la fila, la emisión de la orden. */
export function proposalDates(
  proposal: PaymentOrderProposal,
  edits: Record<number, string>,
  today = todayArgentina(),
): Record<number, string> {
  const fallback = defaultWithholdingDate(proposal, today)
  const dates: Record<number, string> = {}
  proposal.instruments.forEach((instrument, index) => {
    if (instrument.kind === 'withholding')
      dates[index] = edits[index] ?? fallback
  })
  return dates
}

export function validateProposalDates(
  proposal: PaymentOrderProposal,
  dates: Record<number, string>,
  today = todayArgentina(),
): string | null {
  for (const [index, instrument] of proposal.instruments.entries()) {
    if (instrument.kind !== 'withholding') continue
    const date = dates[index]
    if (!date || !isDate(date) || date > today) return PROPOSAL_DATE_ERROR
  }
  return null
}

function instrumentCents(proposal: PaymentOrderProposal): bigint {
  return sumCents(
    proposal.instruments.map(
      (instrument) => parseDecimalCents(instrument.amount) ?? ZERO,
    ),
  )
}

export function proposalInstrumentTotal(
  proposal: PaymentOrderProposal,
): string {
  return centsToDecimal(instrumentCents(proposal))
}

/**
 * Suma de los medios leídos del PDF contra el total impreso. Con medios y total, una diferencia no impide cargarlos:
 * el monto de la orden queda igual al total impreso y la línea de control de «Medios de pago» muestra lo que falta.
 * Sin medios o sin total no hay nada que completar y se sigue bloqueando.
 */
export type ProposalReconciliation =
  | { kind: 'match' }
  | { kind: 'difference'; message: string }
  | { kind: 'blocked'; message: string }

export function reconcileProposal(
  proposal: PaymentOrderProposal,
): ProposalReconciliation {
  const total = parseDecimalCents(proposal.total)
  const sum = instrumentCents(proposal)
  if (!proposal.instruments.length)
    return { kind: 'blocked', message: PROPOSAL_NO_INSTRUMENTS }
  if (total === null || total <= ZERO)
    return { kind: 'blocked', message: PROPOSAL_NO_TOTAL }
  if (sum === total) return { kind: 'match' }
  const head = `Los medios leídos del PDF suman ${money(sum)} y la orden dice ${money(total)}.`
  return {
    kind: 'difference',
    message:
      sum < total
        ? `${head} Después de cargarlos, completá los ${money(total - sum)} que faltan.`
        : `${head} Después de cargarlos, revisá los ${money(sum - total)} que sobran.`,
  }
}

/** Los anulados no se reemplazan: quedan como historial y no piden confirmación. */
export function activeInstrumentCount(
  instruments: PaymentInstrument[],
): number {
  return instruments.filter((instrument) => instrument.status !== 'voided')
    .length
}

const COUNTED_STATUSES = new Set<PaymentInstrument['status']>([
  'confirmed',
  'cleared',
  'legacy_recognized',
])

/**
 * Misma regla que private.require_correction_reason para un reemplazo: la base pide motivo si cambia un medio
 * guardado que ya cuenta (o uno heredado) o sus destinos. El reemplazo anula todos los medios guardados y quita
 * todos los destinos. En una orden nueva no hay nada guardado y alcanza con confirmar.
 */
export function replacementRequiresReason(
  persisted: Pick<DocumentFinance, 'paymentInstruments' | 'paymentAllocations'>,
): boolean {
  return persisted.paymentInstruments.some(
    (instrument) =>
      COUNTED_STATUSES.has(instrument.status) ||
      (instrument.kind === 'legacy_unidentified' &&
        (instrument.status !== 'voided' ||
          persisted.paymentAllocations.some(
            (allocation) => allocation.instrumentId === instrument.id,
          ))),
  )
}

export function applyPaymentOrderProposal(
  proposal: PaymentOrderProposal,
  dates: Record<number, string>,
  current: PaymentInstrument[],
  replace: boolean,
  createId: () => string,
): PaymentInstrument[] | null {
  if (activeInstrumentCount(current) && !replace) return null
  if (validateProposalDates(proposal, dates)) return null
  if (reconcileProposal(proposal).kind === 'blocked') return null
  return [
    ...(replace ? [] : current),
    ...proposal.instruments.map((item, index) => ({
      ...item,
      id: createId(),
      settledOn: item.kind === 'withholding' ? dates[index] : null,
    })),
  ]
}
