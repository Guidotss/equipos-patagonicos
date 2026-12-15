import { describe, expect, it } from 'vitest'
import {
  antiguedadCobranza,
  isQueueHome,
  pageValid,
  pendingAction,
  vencimientoPending,
} from '.././model'

describe('pendientes de Inicio', () => {
  it('distingue el día de vencimiento, los vencidos y el límite de 7 días', () => {
    expect(vencimientoPending('2026-10-27', '2026-10-28')).toEqual({
      texto: 'Venció hace 1 d',
      tone: 'peligro',
    })
    expect(vencimientoPending('2026-10-28', '2026-10-28').texto).toBe(
      'Vence hoy',
    )
    expect(vencimientoPending('2026-10-29', '2026-10-28').texto).toBe(
      'Vence mañana',
    )
    expect(vencimientoPending('2026-11-04', '2026-10-28').tone).toBe('aviso')
    expect(vencimientoPending('2026-11-05', '2026-10-28').tone).toBe('neutro')
  })

  it('cambia de tramo exactamente a los 30, 45 y 60 días', () => {
    expect(
      [29, 30, 44, 45, 59, 60].map((dias) => antiguedadCobranza(dias).texto),
    ).toEqual([
      '29 días',
      '30+ días',
      '30+ días',
      '45+ días',
      '45+ días',
      '60+ días',
    ])
  })

  it('valida colas y páginas sin aceptar propiedades heredadas ni offsets inválidos', () => {
    expect(isQueueHome('cobranzas')).toBe(true)
    expect(isQueueHome('toString')).toBe(false)
    expect(isQueueHome(['cobranzas'])).toBe(false)
    expect(['-2', 'NaN', '0', '1.5', '9999999999999'].map(pageValid)).toEqual([
      1, 1, 1, 1, 1,
    ])
    expect(pageValid('20')).toBe(20)
  })

  it('las acciones que cargan un documento bajan hasta el formulario de la ficha', () => {
    const row = { id: 'doc-1', presupuesto_id: 'pres-1', canLinkInvoice: false }
    expect(pendingAction(row, 'falta_oc')).toEqual({
      href: '/presupuestos/pres-1?nuevo=orden_compra#nuevo-documento',
      texto: 'Cargar OC',
    })
    expect(pendingAction(row, 'para_facturar')).toEqual({
      href: '/presupuestos/pres-1?nuevo=factura&remito=doc-1#nuevo-documento',
      texto: 'Facturar',
    })
    expect(
      pendingAction({ ...row, canLinkInvoice: true }, 'para_facturar').texto,
    ).toBe('Nueva factura')
    expect(pendingAction(row, 'cobranzas')).toEqual({
      href: '/presupuestos/pres-1?nuevo=orden_pago&factura=doc-1#nuevo-documento',
      texto: 'Registrar pago',
    })
    const withoutBudget = { ...row, presupuesto_id: null }
    expect(pendingAction(withoutBudget, 'para_facturar')).toEqual({
      href: '/documentos/doc-1',
      texto: 'Ver remito',
    })
    expect(pendingAction(withoutBudget, 'cobranzas')).toEqual({
      href: '/documentos/doc-1',
      texto: 'Ver factura',
    })
  })
})
