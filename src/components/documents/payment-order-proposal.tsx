'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/form/field'
import { Input } from '@/components/ui/input'
import type { PaymentOrderProposal } from '@/lib/documents/payment-order-extraction'
import { validateProposalDates } from './payment-order-proposal-model'
import { formatFinancialAmount } from '@/lib/finance/amounts'

export function PaymentOrderProposalView({
  proposal, error, busy, existingCount, onApply, backupAvailable, onRestore, reason,
}: {
  proposal: PaymentOrderProposal | null
  error: string
  busy: boolean
  existingCount: number
  onApply: (dates: Record<number, string>, replace: boolean) => void
  backupAvailable?: boolean
  onRestore?: () => void
  reason: string
}) {
  const [dates, setDates] = useState<Record<number, string>>({})
  const [replaceConfirmed, setReplaceConfirmed] = useState(false)
  if (busy) return <p role="status" className="text-sm text-muted-foreground">Leyendo la orden de pago…</p>
  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>
  if (!proposal) return null
  const dateError = validateProposalDates(proposal, dates)
  const mismatch = proposal.warnings.some((warning) => warning.includes('difiere del total'))
  return (
    <section className="flex flex-col gap-3 rounded-md border p-3" aria-label="Propuesta extraída del PDF">
      <div>
        <h3 className="text-sm font-medium">Propuesta del PDF · {proposal.format.toUpperCase()}</h3>
        <p className="text-sm text-muted-foreground">Orden {proposal.number} · Emisión {proposal.issuedOn ?? 'sin identificar'} · Total {formatFinancialAmount(proposal.total)}</p>
      </div>
      <ul className="flex flex-col gap-2 text-sm">
        {proposal.instruments.map((row, index) => (
          <li key={`${row.kind}-${index}`} className="grid gap-1 rounded border p-2 sm:grid-cols-2">
            <span>{row.kind === 'check' ? 'Cheque' : row.kind === 'withholding' ? 'Retención' : row.kind} · {row.reference || 'Sin referencia'}</span>
            <span>{formatFinancialAmount(row.amount)}{row.bank ? ` · ${row.bank}` : ''}{row.dueOn ? ` · Vence ${row.dueOn}` : ''}</span>
            {row.kind === 'withholding' ? <Field id={`proposal-settled-${index}`} label="Fecha efectiva de retención"><Input id={`proposal-settled-${index}`} type="date" max={new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Cordoba' })} value={dates[index] ?? ''} onChange={(event) => setDates((previous) => ({ ...previous, [index]: event.target.value }))} /></Field> : null}
          </li>
        ))}
      </ul>
      {mismatch ? <p role="alert" className="text-sm text-destructive">La suma de los medios no coincide con el total de la orden.</p> : null}
      {proposal.warnings.filter((warning) => !warning.includes('difiere del total')).map((warning) => <p key={warning} className="text-sm text-amber-700">{warning}</p>)}
      {existingCount ? <p className="text-sm text-muted-foreground">Ya hay {existingCount} medios cargados. Se conservan hasta que confirmes el reemplazo.</p> : null}
      {dateError ? <p className="text-sm text-amber-700">{dateError}</p> : null}
      {existingCount && !replaceConfirmed ? <Button type="button" variant="outline" onClick={() => setReplaceConfirmed(true)}>Revisar reemplazo de medios existentes</Button> : null}
      {existingCount && !reason.trim() ? <p className="text-sm text-amber-700">Completá el motivo de corrección antes de reemplazar los medios.</p> : null}
      <Button type="button" disabled={Boolean(dateError) || mismatch || Boolean(existingCount && (!replaceConfirmed || !reason.trim()))} onClick={() => onApply(dates, existingCount > 0)}>{existingCount ? 'Reemplazar medios existentes' : 'Aplicar datos'}</Button>
      {backupAvailable && onRestore ? <Button type="button" variant="outline" onClick={onRestore}>Restaurar medios anteriores</Button> : null}
    </section>
  )
}
