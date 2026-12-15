import type { PaymentInstrument } from '@/lib/finance/contracts'
import {
  centsToDecimal,
  parseDecimalCents,
  sumCents,
} from '@/lib/finance/amounts'
import { isDate } from '@/lib/format/dates'

export type ProposedPaymentInstrument = Omit<PaymentInstrument, 'id'>

export type PaymentOrderProposal = {
  format: 'ieb' | 'jmb'
  number: string
  issuedOn: string | null
  total: string
  instruments: ProposedPaymentInstrument[]
  warnings: string[]
}

const ARGENTINE_AMOUNT = String.raw`(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}`
const ENGLISH_AMOUNT = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}`
const WITHHOLDING_DATE_WARNING =
  'Revisá la fecha de cada retención antes de cargar los datos.'
/** La vista lo reemplaza por la diferencia exacta entre los medios leídos y el total impreso. */
export const TOTAL_WARNING =
  'La suma de los medios de pago difiere del total de la orden.'

function parsePrintedAmount(
  value: string,
  format: 'ieb' | 'jmb',
): string | null {
  const normalized =
    format === 'ieb'
      ? value.replace(/\./g, '').replace(',', '.')
      : value.replace(/,/g, '')
  const cents = parseDecimalCents(normalized)
  return cents === null ? null : centsToDecimal(cents)
}

function parsePrintedDate(value: string): string | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value)
  if (!match) return null
  const date = `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`
  return isDate(date) ? date : null
}

function makeInstrument(
  kind: 'check' | 'withholding',
  amount: string,
  reference: string,
  dueOn: string | null = null,
  bank = '',
): ProposedPaymentInstrument {
  return {
    kind,
    status: kind === 'check' ? 'pending' : 'confirmed',
    amount,
    receivedOn: null,
    dueOn,
    settledOn: null,
    reference,
    bank,
  }
}

function addIebInstrument(
  instruments: ProposedPaymentInstrument[],
  seen: Map<string, ProposedPaymentInstrument>,
  warnings: string[],
  instrument: ProposedPaymentInstrument,
): void {
  const key =
    instrument.kind === 'check'
      ? `check:${instrument.bank.toUpperCase()}:${instrument.reference}`
      : `withholding:${instrument.reference}`
  const previous = seen.get(key)
  if (previous) {
    if (
      previous.amount !== instrument.amount ||
      previous.dueOn !== instrument.dueOn
    ) {
      const label = instrument.kind === 'check' ? 'el cheque' : 'la retención'
      const warning = `La copia de la orden contiene datos diferentes para ${label} ${instrument.reference}.`
      if (!warnings.includes(warning)) warnings.push(warning)
    }
    return
  }
  seen.set(key, instrument)
  instruments.push(instrument)
}

function parseIeb(text: string): PaymentOrderProposal | null {
  const header = /\bORDPAG\s+(\d+)\s*\n\s*(\d{1,2}\/\d{1,2}\/\d{4})/.exec(text)
  if (!header) return null
  const issuedOn = parsePrintedDate(header[2])
  if (!issuedOn) return null

  const totalMatch = new RegExp(
    String.raw`^NIF\s+\S+\s+\S+\s+\S+\s+(${ARGENTINE_AMOUNT})(?![\d.,])`,
    'm',
  ).exec(text)
  const total = totalMatch && parsePrintedAmount(totalMatch[1], 'ieb')
  if (!total) return null

  const instruments: ProposedPaymentInstrument[] = []
  const seen = new Map<string, ProposedPaymentInstrument>()
  const warnings: string[] = []
  const checkPattern = new RegExp(
    String.raw`^0B\s+\d+\s+(\d{1,2}\/\d{1,2}\/\d{4})\s+(${ARGENTINE_AMOUNT})\s*ECHEQ\s+(\S+)\s+(\S+)`,
    'gm',
  )
  for (const match of text.matchAll(checkPattern)) {
    const dueOn = parsePrintedDate(match[1])
    const amount = parsePrintedAmount(match[2], 'ieb')
    if (!dueOn || !amount) continue
    const bank = match[3]
    const reference = match[4]
    addIebInstrument(
      instruments,
      seen,
      warnings,
      makeInstrument('check', amount, reference, dueOn, bank),
    )
  }

  const retentionPattern = new RegExp(
    String.raw`^RT(GAN|IVA)\s+\S*RET(?:GAN|IVA)\s+(\d+)\b[^\n]*?\s+(${ARGENTINE_AMOUNT})\s*$`,
    'gm',
  )
  for (const match of text.matchAll(retentionPattern)) {
    const amount = parsePrintedAmount(match[3], 'ieb')
    if (!amount || parseDecimalCents(amount) === BigInt(0)) continue
    const reference = `RET${match[1]} ${match[2]}`
    addIebInstrument(
      instruments,
      seen,
      warnings,
      makeInstrument('withholding', amount, reference),
    )
  }

  return reconcile({
    format: 'ieb',
    number: header[1],
    issuedOn,
    total,
    instruments,
    warnings,
  })
}

function parseJmb(text: string): PaymentOrderProposal | null {
  const header =
    /N[º°o.]?\s*Orden de Pago\s*:\s*(\d+)\s+Fecha\s*:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i.exec(
      text,
    )
  if (!header || !/\bJMB\b/i.test(text)) return null
  const issuedOn = parsePrintedDate(header[2])
  if (!issuedOn) return null

  const totalMatch = new RegExp(
    String.raw`TOTAL ORDEN DE PAGO\s*:\s*(${ENGLISH_AMOUNT})(?![\d.,])`,
    'i',
  ).exec(text)
  const total = totalMatch && parsePrintedAmount(totalMatch[1], 'jmb')
  if (!total) return null

  const instruments: ProposedPaymentInstrument[] = []
  const checkSection = text.split(
    /Nro\.\s*Cheque\s+Banco\s+Fecha\s+Importe\s+Fecha\s+Vto\s+Importe/i,
  )[1]
  if (checkSection) {
    const checkPattern = new RegExp(
      String.raw`^(\d+)\s+(\d{1,2}\/\d{1,2}\/\d{4})\s+(${ENGLISH_AMOUNT})\s*$`,
      'gm',
    )
    for (const match of checkSection.matchAll(checkPattern)) {
      const dueOn = parsePrintedDate(match[2])
      const amount = parsePrintedAmount(match[3], 'jmb')
      if (dueOn && amount)
        instruments.push(makeInstrument('check', amount, match[1], dueOn))
    }
  }

  const retentionPattern = new RegExp(
    String.raw`^Retenci\S*n\s+([^:\n]+)\s*:\s*(${ENGLISH_AMOUNT})\s*$`,
    'gim',
  )
  for (const match of text.matchAll(retentionPattern)) {
    const amount = parsePrintedAmount(match[2], 'jmb')
    if (!amount || parseDecimalCents(amount) === BigInt(0)) continue
    const reference = /Ganancias/i.test(match[1])
      ? 'Ganancias'
      : match[1].trim()
    instruments.push(makeInstrument('withholding', amount, reference))
  }

  return reconcile({
    format: 'jmb',
    number: header[1],
    issuedOn,
    total,
    instruments,
    warnings: [],
  })
}

function reconcile(proposal: PaymentOrderProposal): PaymentOrderProposal {
  const warnings = [...proposal.warnings]
  if (
    proposal.instruments.some((instrument) => instrument.kind === 'withholding')
  )
    warnings.push(WITHHOLDING_DATE_WARNING)

  const totalCents = parseDecimalCents(proposal.total)!
  const instrumentCents = sumCents(
    proposal.instruments.map((instrument) =>
      parseDecimalCents(instrument.amount)!,
    ),
  )
  if (totalCents !== instrumentCents) warnings.push(TOTAL_WARNING)
  return { ...proposal, warnings }
}

export function extractPaymentOrder(text: string): PaymentOrderProposal | null {
  if (!text.trim()) return null
  if (/\bORDPAG\s+\d+/.test(text)) return parseIeb(text)
  if (/\bJMB\b/i.test(text)) return parseJmb(text)
  return null
}
