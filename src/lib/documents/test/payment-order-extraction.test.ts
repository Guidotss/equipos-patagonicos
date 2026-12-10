import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { extractPaymentOrder } from '../payment-order-extraction'

function fixture(name: string): string {
  return readFileSync(
    path.resolve(process.cwd(), 'tests/fixtures/payment-orders', name),
    'utf8',
  )
}

describe('extractPaymentOrder', () => {
  it('deduplica la copia IEB y separa el eCheq de las dos retenciones', () => {
    const proposal = extractPaymentOrder(fixture('ieb.txt'))

    expect(proposal).toMatchObject({
      format: 'ieb',
      number: '123456',
      issuedOn: '2026-11-16',
      total: '5566000.00',
      warnings: [
        'Confirmá la fecha efectiva de las retenciones antes de guardar.',
      ],
    })
    expect(proposal?.instruments).toEqual([
      {
        kind: 'check',
        status: 'pending',
        amount: '4702543.40',
        receivedOn: null,
        dueOn: '2026-12-04',
        settledOn: null,
        reference: '123456',
        bank: 'BBVA',
      },
      {
        kind: 'withholding',
        status: 'confirmed',
        amount: '90656.60',
        receivedOn: null,
        dueOn: null,
        settledOn: null,
        reference: 'RETGAN 11111',
        bank: '',
      },
      {
        kind: 'withholding',
        status: 'confirmed',
        amount: '772800.00',
        receivedOn: null,
        dueOn: null,
        settledOn: null,
        reference: 'RETIVA 22222',
        bank: '',
      },
    ])
  })

  it('conserva dos cheques JMB de igual importe y fechas distintas', () => {
    const proposal = extractPaymentOrder(fixture('jmb.txt'))

    expect(proposal).toMatchObject({
      format: 'jmb',
      number: '0000200018073',
      issuedOn: '2026-12-01',
      total: '4101900.00',
      warnings: [
        'Confirmá la fecha efectiva de las retenciones antes de guardar.',
      ],
    })
    expect(
      proposal?.instruments.map(
        ({ kind, status, amount, dueOn, settledOn, reference }) => ({
          kind,
          status,
          amount,
          dueOn,
          settledOn,
          reference,
        }),
      ),
    ).toEqual([
      {
        kind: 'check',
        status: 'pending',
        amount: '1346194.00',
        dueOn: '2026-12-18',
        settledOn: null,
        reference: '1941',
      },
      {
        kind: 'check',
        status: 'pending',
        amount: '1346194.00',
        dueOn: '2027-01-03',
        settledOn: null,
        reference: '1942',
      },
      {
        kind: 'check',
        status: 'pending',
        amount: '1346192.00',
        dueOn: '2027-01-18',
        settledOn: null,
        reference: '1943',
      },
      {
        kind: 'withholding',
        status: 'confirmed',
        amount: '63320.00',
        dueOn: null,
        settledOn: null,
        reference: 'Ganancias',
      },
    ])
  })

  it('advierte cuando el total no coincide con la suma exacta', () => {
    const proposal = extractPaymentOrder(
      fixture('jmb.txt').replace(
        'TOTAL ORDEN DE PAGO: 4,101,900.00',
        'TOTAL ORDEN DE PAGO: 4,101,900.01',
      ),
    )
    expect(proposal?.total).toBe('4101900.01')
    expect(proposal?.warnings).toContain(
      'La suma de los medios de pago difiere del total de la orden.',
    )
  })

  it('no reconoce texto vacío ni otros documentos', () => {
    expect(extractPaymentOrder('')).toBeNull()
    expect(
      extractPaymentOrder('Factura A 0001-0001 TOTAL 5.566.000,00'),
    ).toBeNull()
  })
})
