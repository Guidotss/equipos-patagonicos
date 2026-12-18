import {
  effectiveDateError,
  rejectionReasonError,
} from '@/components/budgets/payment-order-status-model'
import type { PaymentInstrument } from '@/lib/finance/contracts'
import { checkNumberLabel, instrumentAmountLabel } from '@/lib/finance/labels'

/**
 * Acciones inmediatas sobre un cheque o una transferencia ya guardados: se graban al confirmar, aparte de «Guardar
 * cambios». Piden lo mismo que la ficha del presupuesto: fecha para acreditar y motivo para rechazar o revertir.
 */
export type InstrumentAction = 'settle' | 'reject' | 'revert'

type ActionSource = Pick<
  PaymentInstrument,
  'kind' | 'status' | 'dueOn' | 'reference' | 'amount'
>

export function instrumentActions(
  instrument: Pick<PaymentInstrument, 'kind' | 'status' | 'dueOn'>,
): InstrumentAction[] {
  const { kind, status } = instrument
  if (kind !== 'check' && kind !== 'transfer') return []
  if (status === 'pending')
    return kind === 'check' ? ['settle', 'reject'] : ['settle']
  if (status === 'cleared' || status === 'rejected') return ['revert']
  // Una transferencia programada que ya se acreditó puede volver a programada.
  if (kind === 'transfer' && status === 'confirmed' && instrument.dueOn)
    return ['revert']
  return []
}

/** Estado que graba cada acción. */
export function instrumentActionStatus(
  action: InstrumentAction,
  kind: PaymentInstrument['kind'],
): PaymentInstrument['status'] {
  if (action === 'settle') return kind === 'transfer' ? 'confirmed' : 'cleared'
  return action === 'reject' ? 'rejected' : 'pending'
}

/** «el cheque N° 12345678 de $ 500.000,00», «la transferencia de $ 80.000,00». */
export function instrumentPhrase(
  instrument: Pick<PaymentInstrument, 'kind' | 'reference' | 'amount'>,
): string {
  const reference = instrument.reference.trim()
  const amount = instrumentAmountLabel(instrument.amount)
  const name =
    instrument.kind === 'transfer'
      ? 'la transferencia'
      : `el cheque${reference ? ` ${checkNumberLabel(reference)}` : ''}`
  return amount ? `${name} de ${amount}` : name
}

/** Título de la franja de acciones del medio. */
export function instrumentStatusTitle(kind: PaymentInstrument['kind']): string {
  return kind === 'transfer'
    ? 'Estado de la transferencia'
    : 'Estado del cheque'
}

export function instrumentActionCopy(
  action: InstrumentAction,
  instrument: ActionSource,
) {
  const phrase = instrumentPhrase(instrument)
  const transfer = instrument.kind === 'transfer'
  if (action === 'settle')
    return {
      trigger: transfer ? 'Acreditar transferencia' : 'Acreditar cheque',
      question: `¿Acreditar ${phrase}?`,
      detail:
        'Pasa a contar como cobrado en sus destinos desde la fecha de acreditación.',
      field: 'Fecha de acreditación',
      confirm: 'Confirmar acreditación',
      pending: 'Acreditando…',
      tone: 'exito',
    } as const
  if (action === 'reject')
    return {
      trigger: 'Rechazar cheque',
      question: `¿Rechazar ${phrase}?`,
      detail:
        'Se descuenta del cobro: deja de quedar reservado para sus destinos. Se puede revertir con un motivo.',
      field: 'Motivo del rechazo',
      confirm: 'Confirmar rechazo',
      pending: 'Rechazando…',
      tone: 'peligro',
    } as const
  return {
    trigger: 'Revertir estado',
    question: `¿Volver ${phrase} a por acreditar?`,
    detail:
      instrument.status === 'rejected'
        ? 'Vuelve a quedar reservado para sus destinos hasta que se acredite o se rechace.'
        : 'Deja de contar como cobrado y vuelve a quedar reservado para sus destinos.',
    field: 'Motivo de la reversión',
    confirm: 'Confirmar reversión',
    pending: 'Revirtiendo…',
    tone: 'aviso',
  } as const
}

export function reversionReasonError(reason: string): string | null {
  if (!reason.trim()) return 'Indicá el motivo de la reversión.'
  if (reason.trim().length > 2000)
    return 'El motivo puede tener hasta 2000 caracteres.'
  return null
}

/** Lo que falta para confirmar: la fecha (acreditar) o el motivo (rechazar o revertir). */
export function instrumentActionError(
  action: InstrumentAction,
  value: string,
  today: string,
): string | null {
  if (action === 'settle') return effectiveDateError(value, today)
  return action === 'reject'
    ? rejectionReasonError(value)
    : reversionReasonError(value)
}
