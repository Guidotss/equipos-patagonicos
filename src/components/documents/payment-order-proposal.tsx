'use client'

import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/form/field'
import { InlineConfirmation } from '@/components/form/confirmation-inline'
import { Input } from '@/components/ui/input'
import {
  TOTAL_WARNING,
  type PaymentOrderProposal,
} from '@/lib/documents/payment-order-extraction'
import {
  defaultWithholdingDate,
  proposalDates,
  proposalInstrumentTotal,
  reconcileProposal,
  validateProposalDates,
} from './payment-order-proposal-model'
import { formatFinancialAmount } from '@/lib/finance/amounts'
import { formatShortDate, todayArgentina } from '@/lib/format/dates'

export function PaymentOrderProposalView({
  proposal,
  error,
  busy,
  existingCount,
  requiresReason,
  onApply,
  reason,
  onReasonChange,
}: {
  proposal: PaymentOrderProposal | null
  error: string
  busy: boolean
  /** Medios no anulados ya cargados en el formulario: cargar la propuesta los reemplaza. */
  existingCount: number
  /** Solo en una orden guardada con medios que ya cuentan: la base pide motivo para anularlos. */
  requiresReason: boolean
  onApply: (dates: Record<number, string>, replace: boolean) => void
  reason: string
  onReasonChange: (reason: string) => void
}) {
  const [dateEdits, setDateEdits] = useState<Record<number, string>>({})
  const [confirming, setConfirming] = useState(false)
  const applyButton = useRef<HTMLButtonElement>(null)
  if (busy)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Leyendo la orden de pago…
      </p>
    )
  if (error)
    return (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    )
  if (!proposal) return null
  const today = todayArgentina()
  const issuedDate = defaultWithholdingDate(proposal, today)
  const dates = proposalDates(proposal, dateEdits, today)
  const dateError = validateProposalDates(proposal, dates, today)
  const reconciliation = reconcileProposal(proposal)
  const cannotApply = Boolean(dateError) || reconciliation.kind === 'blocked'
  const missingReason = requiresReason && !reason.trim()

  function cancelReplacement() {
    setConfirming(false)
    requestAnimationFrame(() => applyButton.current?.focus())
  }

  return (
    <section
      className="flex flex-col gap-3 rounded-md border p-3"
      aria-label="Propuesta extraída del PDF"
    >
      <div>
        <h3 className="text-sm font-medium">
          Propuesta del PDF · {proposal.format.toUpperCase()}
        </h3>
        <p className="text-sm text-muted-foreground">
          Orden {proposal.number} · Emisión{' '}
          {proposal.issuedOn
            ? formatShortDate(proposal.issuedOn)
            : 'sin identificar'}{' '}
          · Total {formatFinancialAmount(proposal.total)}
        </p>
        <p className="text-sm text-muted-foreground">
          Suma de medios:{' '}
          {formatFinancialAmount(proposalInstrumentTotal(proposal))}
        </p>
      </div>
      <ul className="flex flex-col gap-2 text-sm">
        {proposal.instruments.map((row, index) => (
          <li
            key={`${row.kind}-${index}`}
            className="grid gap-1 rounded border p-2 sm:grid-cols-2"
          >
            <span>
              {row.kind === 'check'
                ? 'Cheque'
                : row.kind === 'withholding'
                  ? 'Retención'
                  : row.kind}{' '}
              · {row.reference || 'Sin referencia'}
            </span>
            <span>
              {formatFinancialAmount(row.amount)}
              {row.bank ? ` · ${row.bank}` : ''}
              {row.dueOn ? ` · Vence ${formatShortDate(row.dueOn)}` : ''}
            </span>
            {row.kind === 'withholding' ? (
              <Field
                id={`proposal-settled-${index}`}
                label="Fecha de la retención"
                help={
                  issuedDate && dates[index] === issuedDate
                    ? 'Es la fecha de emisión de la orden. Cambiala si la retención tiene otra.'
                    : undefined
                }
              >
                <Input
                  id={`proposal-settled-${index}`}
                  type="date"
                  max={today}
                  value={dates[index] ?? ''}
                  onChange={(event) =>
                    setDateEdits((previous) => ({
                      ...previous,
                      [index]: event.target.value,
                    }))
                  }
                />
              </Field>
            ) : null}
          </li>
        ))}
      </ul>
      <div className="space-y-1">
        {reconciliation.kind === 'blocked' ? (
          <p role="alert" className="text-sm text-destructive">
            {reconciliation.message}
          </p>
        ) : reconciliation.kind === 'difference' ? (
          <p className="text-sm text-amber-700">{reconciliation.message}</p>
        ) : null}
        {proposal.warnings
          .filter((warning) => warning !== TOTAL_WARNING)
          .map((warning) => (
            <p key={warning} className="text-sm text-amber-700">
              {warning}
            </p>
          ))}
        {existingCount ? (
          <p className="text-sm text-muted-foreground">
            {existingCount === 1
              ? 'Ya hay 1 medio cargado. Se conserva hasta que confirmes el reemplazo.'
              : `Ya hay ${existingCount} medios cargados. Se conservan hasta que confirmes el reemplazo.`}
          </p>
        ) : null}
        {/* Cambia mientras se editan las fechas de las retenciones: la región existe siempre para que se anuncie. */}
        <p aria-live="polite" className="text-sm text-amber-700">
          {dateError ?? ''}
        </p>
      </div>
      {existingCount && confirming ? (
        <InlineConfirmation
          pregunta={
            existingCount === 1
              ? '¿Reemplazar el medio cargado?'
              : `¿Reemplazar los ${existingCount} medios cargados?`
          }
          detail={
            requiresReason
              ? 'Se anulan medios que ya cuentan en los saldos y se quitan todos los destinos del cobro. Indicá el motivo. Podés deshacerlo con «Restaurar medios anteriores».'
              : 'También se quitan los destinos del cobro. Podés deshacerlo con «Restaurar medios anteriores».'
          }
          textConfirm="Reemplazar medios"
          confirmDeshabilitado={cannotApply || missingReason}
          onConfirm={() => onApply(dates, true)}
          onCancelar={cancelReplacement}
        >
          {requiresReason ? (
            <Field
              id="proposal-reason"
              label="Motivo de corrección"
              help="Se guarda con la orden de pago."
              className="basis-full"
            >
              <Input
                id="proposal-reason"
                maxLength={2000}
                value={reason}
                onChange={(event) => onReasonChange(event.target.value)}
              />
            </Field>
          ) : null}
        </InlineConfirmation>
      ) : (
        <Button
          ref={applyButton}
          type="button"
          disabled={cannotApply}
          onClick={() =>
            existingCount ? setConfirming(true) : onApply(dates, false)
          }
        >
          Cargar datos del PDF
        </Button>
      )}
    </section>
  )
}
