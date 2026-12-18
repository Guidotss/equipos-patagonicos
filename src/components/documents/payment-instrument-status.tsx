'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { paymentStatusError } from '@/components/budgets/payment-order-status-model'
import { InlineConfirmation } from '@/components/form/confirmation-inline'
import { Field } from '@/components/form/field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { PaymentInstrument } from '@/lib/finance/contracts'
import { todayArgentina } from '@/lib/format/dates'
import type { InstrumentStatusError } from './use-document-form'
import {
  instrumentActionCopy,
  instrumentActionError,
  instrumentActions,
  instrumentActionStatus,
  instrumentStatusTitle,
  type InstrumentAction,
} from './payment-instrument-status-model'

export type StatusHandler = (
  instrument: PaymentInstrument,
  status: PaymentInstrument['status'],
  date: string | null,
  reason: string,
) => Promise<void>

type Opened = {
  action: InstrumentAction
  /** Ya se tocó confirmar: recién ahí se muestran los errores del servidor. */
  sent: boolean
}

/**
 * Franja «Estado del cheque · se aplica al confirmar» de un cheque o una transferencia guardados. Acreditar, rechazar
 * y revertir se graban en el acto, aparte de «Guardar cambios», así que cada uno pide confirmación en el lugar con
 * lo mismo que la ficha del presupuesto: la fecha para acreditar y el motivo para rechazar o revertir. Con el
 * formulario sucio hay que guardar antes (docs/diseno/2026-11-05-financial-workflow.md).
 */
export function PaymentInstrumentStatus({
  instrument,
  unsaved,
  onStatus,
  error,
}: {
  instrument: PaymentInstrument
  /** Hay cambios o archivos sin guardar en el formulario. */
  unsaved: boolean
  onStatus: StatusHandler
  error?: InstrumentStatusError
}) {
  const [current, setCurrent] = useState<Opened | null>(null)
  const [value, setValue] = useState('')
  const [invalid, setInvalid] = useState('')
  const [busy, setBusy] = useState(false)
  const [askedToSave, setAskedToSave] = useState(false)
  const [seen, setSeen] = useState({ status: instrument.status, unsaved })
  const previousStatus = useRef(instrument.status)
  const container = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const triggers = useRef(new Map<InstrumentAction, HTMLButtonElement>())

  // La acción se grabó (cambió el estado): la confirmación se cierra. Con el formulario de nuevo limpio, el aviso de
  // guardar antes deja de tener sentido.
  if (seen.status !== instrument.status || seen.unsaved !== unsaved) {
    if (seen.status !== instrument.status) {
      setCurrent(null)
      setValue('')
      setInvalid('')
    }
    if (!unsaved) setAskedToSave(false)
    setSeen({ status: instrument.status, unsaved })
  }

  const serverError = current?.sent ? error : undefined
  const dateError =
    serverError && 'settledOn' in serverError ? serverError.settledOn : ''
  const message =
    serverError && 'message' in serverError
      ? paymentStatusError(serverError.message)
      : ''

  // Al grabarse la acción el estado cambia: el foco queda en la franja, que muestra las acciones del estado nuevo.
  useLayoutEffect(() => {
    if (previousStatus.current !== instrument.status) container.current?.focus()
    previousStatus.current = instrument.status
  }, [instrument.status])
  useLayoutEffect(() => {
    if (dateError) input.current?.focus()
  }, [dateError])

  const actions = instrumentActions(instrument)
  if (instrument.status === 'voided' || !actions.length) return null

  function open(action: InstrumentAction) {
    if (unsaved) {
      setCurrent(null)
      setAskedToSave(true)
      return
    }
    setAskedToSave(false)
    setCurrent({ action, sent: false })
    setValue('')
    setInvalid('')
  }

  function cancel() {
    if (!current) return
    const trigger = triggers.current.get(current.action)
    setCurrent(null)
    setInvalid('')
    trigger?.focus()
  }

  async function confirm() {
    if (!current || busy) return
    const problem = instrumentActionError(
      current.action,
      value,
      todayArgentina(),
    )
    if (problem) {
      setInvalid(problem)
      input.current?.focus()
      return
    }
    const settle = current.action === 'settle'
    setCurrent({ ...current, sent: true })
    setBusy(true)
    try {
      await onStatus(
        instrument,
        instrumentActionStatus(current.action, instrument.kind),
        settle ? value : null,
        settle ? '' : value.trim(),
      )
    } finally {
      setBusy(false)
    }
  }

  const id = `instrument-${instrument.id}-action`
  const copy = current ? instrumentActionCopy(current.action, instrument) : null
  return (
    <div
      ref={container}
      tabIndex={-1}
      data-instrument-status
      className="space-y-3 rounded-lg border border-dashed border-primary/30 bg-primary/[0.03] p-3 outline-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-sm">
          <span className="font-medium">
            {instrumentStatusTitle(instrument.kind)}
          </span>
          <span className="text-muted-foreground">
            {' '}
            · se aplica al confirmar
          </span>
        </p>
        <div className="flex flex-wrap gap-2">
          {actions.map((action) => (
            <Button
              key={action}
              ref={(element) => {
                if (element) triggers.current.set(action, element)
                else triggers.current.delete(action)
              }}
              type="button"
              variant="outline"
              size="sm"
              aria-expanded={current?.action === action}
              aria-controls={current?.action === action ? id : undefined}
              disabled={busy}
              onClick={() => open(action)}
            >
              {instrumentActionCopy(action, instrument).trigger}
            </Button>
          ))}
        </div>
      </div>
      {askedToSave && unsaved ? (
        <p role="alert" className="text-sm text-destructive">
          Guardá los cambios y archivos antes de cambiar el estado: se aplica
          aparte, al confirmar.
        </p>
      ) : null}
      {current && copy ? (
        <div id={id}>
          <InlineConfirmation
            key={current.action}
            pregunta={copy.question}
            detail={copy.detail}
            textConfirm={copy.confirm}
            textPending={copy.pending}
            tone={copy.tone}
            pendiente={busy}
            onConfirm={confirm}
            onCancelar={cancel}
          >
            <Field
              id={`${id}-value`}
              label={copy.field}
              error={invalid || dateError || undefined}
              className="min-w-48 flex-1 basis-56"
            >
              <Input
                ref={input}
                id={`${id}-value`}
                className="bg-background"
                type={current.action === 'settle' ? 'date' : 'text'}
                maxLength={current.action === 'settle' ? undefined : 2000}
                // Sin required ni max: el campo está dentro del form de la orden y la validación del navegador frenaría
                // «Guardar cambios» por una confirmación abierta. La valida instrumentActionError al confirmar.
                aria-required
                value={value}
                onChange={(event) => {
                  setValue(event.target.value)
                  setInvalid('')
                }}
                onKeyDown={(event) => {
                  // Enter confirma la acción, no envía el formulario de la orden.
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void confirm()
                  }
                }}
              />
            </Field>
            {message ? (
              <p role="alert" className="basis-full text-sm text-destructive">
                {message}
              </p>
            ) : null}
          </InlineConfirmation>
        </div>
      ) : null}
    </div>
  )
}
