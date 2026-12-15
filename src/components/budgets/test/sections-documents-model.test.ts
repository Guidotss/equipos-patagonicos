import { describe, expect, it } from 'vitest'
import {
  canRegisterPayment,
  collectionStatusPill,
  documentSummaryLine,
} from '../sections-documents-model'

const invoice = {
  tipo: 'factura',
  tipo_comprobante: 'FA',
  fecha: '2026-11-04',
  monto: 1000,
  fecha_vencimiento: '2026-12-04',
}
const creditNote = { ...invoice, tipo_comprobante: 'NC' }

describe('facturas en la ficha del presupuesto', () => {
  it('muestra la NC con una pastilla neutra «No resta saldo»', () => {
    expect(collectionStatusPill('no_aplica')).toEqual({
      text: 'No resta saldo',
      tone: 'neutro',
    })
    expect(collectionStatusPill('cobrada').tone).toBe('exito')
    expect(collectionStatusPill('parcial').tone).toBe('info')
    expect(collectionStatusPill('vencida').tone).toBe('aviso')
    expect(collectionStatusPill('pendiente').tone).toBe('aviso')
  })

  it('nombra el estado de cobro con el glosario: Por cobrar, Parcial, Vencida, Cancelada', () => {
    expect(
      ['pendiente', 'parcial', 'vencida', 'cobrada'].map(
        (status) => collectionStatusPill(status).text,
      ),
    ).toEqual(['Por cobrar', 'Parcial', 'Vencida', 'Cancelada'])
  })

  it('la línea de la NC lleva solo la fecha y el total, sin saldo ni vencimiento', () => {
    expect(documentSummaryLine(creditNote, { exact_balance: '0.00' })).toBe(
      '04/11/2026 · Total $ 1.000,00',
    )
  })

  it('la línea de una factura sigue mostrando saldo y vencimiento', () => {
    expect(documentSummaryLine(invoice, { exact_balance: '250.50' })).toBe(
      '04/11/2026 · Total $ 1.000,00 · Saldo $ 250,50 · Vence 04/12/2026',
    )
    expect(documentSummaryLine(invoice, { exact_balance: null })).toContain(
      'Saldo por determinar',
    )
    expect(
      documentSummaryLine({
        ...invoice,
        tipo: 'remito',
        tipo_comprobante: null,
        fecha: null,
        monto: null,
        fecha_vencimiento: null,
      }),
    ).toBe('Sin fecha')
  })

  it('ofrece «Registrar pago» solo con saldo a cobrar y nunca en una NC', () => {
    expect(canRegisterPayment(invoice, { exact_balance: '250.50' })).toBe(true)
    expect(canRegisterPayment(invoice, { exact_balance: '0.00' })).toBe(false)
    expect(canRegisterPayment(invoice, { exact_balance: '-10.00' })).toBe(false)
    expect(canRegisterPayment(invoice, { exact_balance: null })).toBe(false)
    expect(canRegisterPayment(invoice)).toBe(false)
    expect(canRegisterPayment(creditNote, { exact_balance: '1000.00' })).toBe(
      false,
    )
  })
})
