import type { PaymentInstrument } from '@/lib/finance/contracts'
import type { PaymentOrderProposal } from '@/lib/documents/payment-order-extraction'
import { todayArgentina, isDate } from '@/lib/format/dates'
import { parseDecimalCents, sumCents } from '@/lib/finance/amounts'

export function validateProposalDates(
  proposal: PaymentOrderProposal,
  dates: Record<number, string>,
): string | null {
  for (const [index, instrument] of proposal.instruments.entries()) {
    if (instrument.kind !== 'withholding') continue
    const date = dates[index]
    if (!date || !isDate(date) || date > todayArgentina())
      return 'Completá una fecha efectiva válida para cada retención.'
  }
  return null
}

export function proposalInstrumentTotal(proposal: PaymentOrderProposal): string {
  const total = sumCents(
    proposal.instruments.map((instrument) => parseDecimalCents(instrument.amount) ?? BigInt(0)),
  )
  return `${total / BigInt(100)}.${String(total % BigInt(100)).padStart(2, '0')}`
}

export function applyPaymentOrderProposal(
  proposal: PaymentOrderProposal,
  dates: Record<number, string>,
  current: PaymentInstrument[],
  replace: boolean,
  createId: () => string,
): PaymentInstrument[] | null {
  if (current.length && !replace) return null
  if (validateProposalDates(proposal, dates)) return null
  if (
    parseDecimalCents(proposal.total) !==
    sumCents(proposal.instruments.map((instrument) => parseDecimalCents(instrument.amount) ?? BigInt(0)))
  ) return null
  return [
    ...(replace ? [] : current),
    ...proposal.instruments.map((item, index) => ({
      ...item,
      id: createId(),
      settledOn: item.kind === 'withholding' ? dates[index] : null,
    })),
  ]
}
