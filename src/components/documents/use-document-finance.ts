'use client'

import { useState } from 'react'
import type {
  DocumentFinance,
  InvoiceAllocation,
  PaymentAllocation,
  PaymentInstrument,
} from '@/lib/finance/contracts'
import type { DocumentFormProps } from './document-form.types'
import { financeInput, replaceTerminalCheck } from './document-finance-model'
import { parseDecimalCents, sumCents } from '@/lib/finance/amounts'

const EMPTY_FINANCE: DocumentFinance = {
  invoiceAllocations: [],
  paymentInstruments: [],
  paymentAllocations: [],
}

export function useDocumentFinance({
  document,
  initialContext,
}: DocumentFormProps) {
  const [baseline, setBaseline] = useState(() => ({
    snapshot: document
      ? (initialContext?.financeByDocument[document.id] ?? EMPTY_FINANCE)
      : EMPTY_FINANCE,
    condition: document?.payment_condition ?? '',
  }))
  const [snapshot, setSnapshot] = useState(baseline.snapshot)
  const [version, setVersion] = useState(document?.financial_version)
  const [persistedInstruments] = useState(
    () => new Set(snapshot.paymentInstruments.map((item) => item.id)),
  )
  const [persistedAllocations] = useState(() => snapshot.paymentAllocations)
  const [historicalTotal] = useState(() =>
    sumCents(
      snapshot.invoiceAllocations.map(
        (row) => parseDecimalCents(row.historicalSettledAmount) ?? BigInt(0),
      ),
    ),
  )
  const [reason, setReason] = useState('')
  const [condition, setCondition] = useState(baseline.condition)
  const [replacedInstruments, setReplacedInstruments] = useState<Set<string>>(
    () => new Set(),
  )
  const dirty =
    replacedInstruments.size > 0 ||
    reason !== '' ||
    condition !== baseline.condition ||
    (snapshot !== baseline.snapshot &&
      JSON.stringify(snapshot) !== JSON.stringify(baseline.snapshot))

  function updateInvoices(invoiceAllocations: InvoiceAllocation[]) {
    setSnapshot((previous) => ({ ...previous, invoiceAllocations }))
  }
  function updateInstruments(paymentInstruments: PaymentInstrument[]) {
    setSnapshot((previous) => ({ ...previous, paymentInstruments }))
  }
  function updateAllocations(paymentAllocations: PaymentAllocation[]) {
    setSnapshot((previous) => ({ ...previous, paymentAllocations }))
  }
  function removeInstrument(id: string) {
    setSnapshot((previous) => ({
      ...previous,
      paymentInstruments: previous.paymentInstruments.filter(
        (item) => item.id !== id,
      ),
      paymentAllocations: previous.paymentAllocations.filter(
        (item) => item.instrumentId !== id,
      ),
    }))
  }
  function replaceInstrument(
    id: string,
    kind: Exclude<PaymentInstrument['kind'], 'legacy_unidentified'>,
  ) {
    if (!persistedInstruments.has(id) || replacedInstruments.has(id)) return
    const next = replaceTerminalCheck(snapshot, id, kind, crypto.randomUUID())
    if (next === snapshot) return
    setReplacedInstruments((previous) => new Set([...previous, id]))
    setSnapshot(next)
  }
  function reset() {
    synchronize(EMPTY_FINANCE, undefined, '')
  }
  function synchronize(
    finance: DocumentFinance,
    financialVersion: number | undefined,
    paymentCondition: string,
  ) {
    setBaseline({ snapshot: finance, condition: paymentCondition })
    setSnapshot(finance)
    setVersion(financialVersion)
    setReason('')
    setCondition(paymentCondition)
    setReplacedInstruments(new Set())
  }
  return {
    snapshot,
    /** Lo guardado, contra lo que la base compara para pedir motivo (se actualiza al cambiar un estado). */
    persistedSnapshot: baseline.snapshot,
    version,
    reason,
    condition,
    dirty,
    historicalTotal,
    persistedInstruments,
    persistedAllocations,
    updateInvoices,
    updateInstruments,
    updateAllocations,
    removeInstrument,
    replaceInstrument,
    replacedInstruments,
    setReason,
    setCondition,
    reset,
    synchronize,
    input: (
      type: string,
      total: string,
      defaultInvoiceAllocation?: InvoiceAllocation,
      invoiceType?: string,
    ) =>
      financeInput(
        type,
        defaultInvoiceAllocation
          ? { ...snapshot, invoiceAllocations: [defaultInvoiceAllocation] }
          : snapshot,
        version,
        reason,
        total,
        invoiceType,
      ),
  }
}

export type DocumentFinanceState = ReturnType<typeof useDocumentFinance>
