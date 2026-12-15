import { describe, expect, it } from 'vitest'
import {
  canManageCheck,
  effectiveDateError,
  paymentStatusError,
  rejectionReasonError,
} from '../payment-order-status-model'

describe('acciones de un cheque en una orden de pago', () => {
  it('solo habilita cheques pendientes de órdenes activas', () => {
    expect(canManageCheck({ kind: 'check', status: 'pending' }, false)).toBe(
      true,
    )
    expect(canManageCheck({ kind: 'check', status: 'cleared' }, false)).toBe(
      false,
    )
    expect(canManageCheck({ kind: 'cash', status: 'confirmed' }, false)).toBe(
      false,
    )
    expect(canManageCheck({ kind: 'check', status: 'pending' }, true)).toBe(
      false,
    )
  })

  it('exige una fecha de acreditación real, independiente del vencimiento impreso', () => {
    expect(effectiveDateError('', '2026-12-10')).toBeTruthy()
    expect(effectiveDateError('2026-02-30', '2026-12-10')).toBeTruthy()
    expect(effectiveDateError('2026-12-11', '2026-12-10')).toBeTruthy()
    expect(effectiveDateError('2026-12-10', '2026-12-10')).toBeNull()
    expect(effectiveDateError('', '2026-12-10')).toBe(
      'Indicá una fecha de acreditación válida, que no sea futura.',
    )
  })

  it('exige motivo para rechazar y explica el conflicto de versión', () => {
    expect(rejectionReasonError('  ')).toBeTruthy()
    expect(rejectionReasonError('Cheque devuelto')).toBeNull()
    expect(
      paymentStatusError(
        'El documento cambió. Volvé a abrirlo antes de guardar',
      ),
    ).toContain('Actualizá la página')
  })
})
