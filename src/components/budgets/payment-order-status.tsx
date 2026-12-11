'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { changeInstrumentStatus } from '@/app/(app)/documentos/actions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { todayArgentina } from '@/lib/format/dates'
import {
  effectiveDateError,
  paymentStatusError,
  rejectionReasonError,
} from './payment-order-status-model'

type Change = 'cleared' | 'rejected'

export function PaymentOrderStatus({
  opId,
  instrumentId,
  financialVersion,
}: {
  opId: string
  instrumentId: string
  financialVersion: number
}) {
  const router = useRouter()
  const [change, setChange] = useState<Change | null>(null)
  const [effectiveDate, setEffectiveDate] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const submitting = useRef(false)
  const container = useRef<HTMLDivElement>(null)
  const dateInput = useRef<HTMLInputElement>(null)
  const reasonInput = useRef<HTMLInputElement>(null)
  const clearingButton = useRef<HTMLButtonElement>(null)
  const rejectingButton = useRef<HTMLButtonElement>(null)
  const trigger = useRef<Change | null>(null)
  const errorId = `payment-status-error-${instrumentId}`

  useLayoutEffect(() => {
    if (change === 'cleared') dateInput.current?.focus()
    if (change === 'rejected') reasonInput.current?.focus()
  }, [change])

  useLayoutEffect(() => {
    if (!error || pending) return
    if (change === 'cleared') dateInput.current?.focus()
    if (change === 'rejected') reasonInput.current?.focus()
  }, [change, error, pending])

  function open(next: Change) {
    trigger.current = next
    setChange(next)
    setError('')
  }

  function cancel() {
    if (pending) return
    setChange(null)
    setError('')
    if (trigger.current === 'cleared') clearingButton.current?.focus()
    else rejectingButton.current?.focus()
  }

  async function submit() {
    if (!change || submitting.current) return
    const validationError =
      change === 'cleared'
        ? effectiveDateError(effectiveDate, todayArgentina())
        : rejectionReasonError(reason)
    if (validationError) {
      setError(validationError)
      return
    }

    submitting.current = true
    setPending(true)
    setError('')
    container.current?.focus()
    try {
      const result = await changeInstrumentStatus({
        opId,
        instrumentId,
        expectedVersion: financialVersion,
        status: change,
        settledOn: change === 'cleared' ? effectiveDate : null,
        correctionReason: change === 'rejected' ? reason.trim() : '',
      })
      if (!result.ok) {
        setError(paymentStatusError(result.errors?.settledOn ?? result.message))
        return
      }
      setChange(null)
      setEffectiveDate('')
      setReason('')
      const row = container.current?.closest<HTMLElement>(
        '[data-payment-instrument]',
      )
      row?.focus()
      router.refresh()
    } catch {
      setError('No se pudo actualizar el cheque. Reintentá.')
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  return (
    <div
      ref={container}
      tabIndex={-1}
      className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5 text-xs outline-none"
    >
      <Button
        ref={clearingButton}
        type="button"
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => open('cleared')}
      >
        Acreditar
      </Button>
      <Button
        ref={rejectingButton}
        type="button"
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() => open('rejected')}
      >
        Rechazar
      </Button>
      {change ? (
        <div
          role="group"
          aria-label={
            change === 'cleared' ? 'Acreditar cheque' : 'Rechazar cheque'
          }
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation()
              cancel()
            }
          }}
          className="flex min-w-0 basis-full flex-wrap items-end gap-2"
        >
          {change === 'cleared' ? (
            <label className="min-w-40 flex-1 basis-40 space-y-1">
              <span>Fecha efectiva de cobro</span>
              <Input
                ref={dateInput}
                type="date"
                value={effectiveDate}
                max={todayArgentina()}
                required
                aria-invalid={Boolean(error)}
                aria-describedby={error ? errorId : undefined}
                onChange={(event) => {
                  setEffectiveDate(event.target.value)
                  setError('')
                }}
              />
            </label>
          ) : (
            <label className="min-w-40 flex-1 basis-40 space-y-1">
              <span>Motivo del rechazo</span>
              <Input
                ref={reasonInput}
                value={reason}
                maxLength={2000}
                required
                aria-invalid={Boolean(error)}
                aria-describedby={error ? errorId : undefined}
                onChange={(event) => {
                  setReason(event.target.value)
                  setError('')
                }}
              />
            </label>
          )}
          <Button type="button" size="sm" disabled={pending} onClick={cancel}>
            Cancelar
          </Button>
          <Button type="button" size="sm" disabled={pending} onClick={submit}>
            {pending
              ? 'Guardando…'
              : change === 'cleared'
                ? 'Confirmar acreditación'
                : 'Confirmar rechazo'}
          </Button>
        </div>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="basis-full text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
