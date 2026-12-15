import { isDate } from '@/lib/format/dates'
import type { PaymentInstrument } from '@/lib/finance/contracts'
import { SETTLED_ON_DATE_ERROR } from '@/lib/finance/labels'

export function canManageCheck(
  instrument: Pick<PaymentInstrument, 'kind' | 'status'>,
  orderVoided: boolean,
): boolean {
  return (
    !orderVoided &&
    instrument.kind === 'check' &&
    instrument.status === 'pending'
  )
}

export function effectiveDateError(date: string, today: string): string | null {
  if (!date || !isDate(date) || date > today) return SETTLED_ON_DATE_ERROR
  return null
}

export function rejectionReasonError(reason: string): string | null {
  if (!reason.trim()) return 'Indicá el motivo del rechazo.'
  if (reason.trim().length > 2000)
    return 'El motivo puede tener hasta 2000 caracteres.'
  return null
}

export function paymentStatusError(message: string): string {
  if (message.includes('El documento cambió'))
    return 'La orden de pago cambió desde que abriste esta página. Actualizá la página antes de reintentar.'
  return message
}
