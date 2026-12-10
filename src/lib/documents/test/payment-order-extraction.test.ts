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

  it('advierte sobre datos contradictorios de la copia IEB sin contarla dos veces', () => {
    const text = fixture('ieb.txt')
      .replace(
        '0B 51000 4/12/2026 4.702.543,40ECHEQ BBVA 123456\nNIF',
        '0B 51000 5/12/2026 4.702.543,41ECHEQ BBVA 123456\nNIF',
      )
      .replace(
        'RTGAN LOCRIRETGAN 11111 Locación de Obras y/o Servicios Resp. Inscriptos 90656,60',
        'RTGAN LOCRIRETGAN 11111 Locación de Obras y/o Servicios Resp. Inscriptos 90656,61',
      )
    const proposal = extractPaymentOrder(text)

    expect(proposal?.instruments).toHaveLength(3)
    expect(proposal?.instruments[0]).toMatchObject({
      amount: '4702543.40',
      dueOn: '2026-12-04',
    })
    expect(proposal?.instruments[1].amount).toBe('90656.60')
    expect(proposal?.warnings).toContain(
      'La copia de la orden contiene datos diferentes para el cheque 123456.',
    )
    expect(proposal?.warnings).toContain(
      'La copia de la orden contiene datos diferentes para la retención RETGAN 11111.',
    )
    expect(proposal?.warnings).not.toContain(
      'La suma de los medios de pago difiere del total de la orden.',
    )
  })

  it('conserva cheques IEB distintos aunque tengan el mismo importe', () => {
    const text = fixture('ieb.txt')
      .replaceAll('4.702.543,40ECHEQ', '2.351.271,70ECHEQ')
      .replace(
        '0B 51000 4/12/2026 2.351.271,70ECHEQ BBVA 123456\nNIF',
        '0B 51000 4/12/2026 2.351.271,70ECHEQ BBVA 123456\n0B 51000 4/12/2026 2.351.271,70ECHEQ BBVA 654321\nNIF',
      )
    const proposal = extractPaymentOrder(text)

    expect(
      proposal?.instruments.filter((item) => item.kind === 'check'),
    ).toMatchObject([
      { amount: '2351271.70', reference: '123456' },
      { amount: '2351271.70', reference: '654321' },
    ])
    expect(proposal?.warnings).not.toContain(
      'La suma de los medios de pago difiere del total de la orden.',
    )
  })

  it('conserva cheques IEB con igual referencia emitidos por bancos diferentes', () => {
    const text = fixture('ieb.txt').replace(
      '0B 51000 4/12/2026 4.702.543,40ECHEQ BBVA 123456\nNIF',
      '0B 51000 4/12/2026 4.702.543,40ECHEQ OTRO 123456\nNIF',
    )
    const proposal = extractPaymentOrder(text)

    expect(
      proposal?.instruments
        .filter((item) => item.kind === 'check')
        .map(({ bank, reference }) => ({ bank, reference })),
    ).toEqual([
      { bank: 'BBVA', reference: '123456' },
      { bank: 'OTRO', reference: '123456' },
    ])
    expect(proposal?.warnings).not.toContain(
      'La copia de la orden contiene datos diferentes para el cheque 123456.',
    )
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

  it.each([
    ['ieb.txt', '5.566.000,00', '5.566.000,001'],
    [
      'jmb.txt',
      'TOTAL ORDEN DE PAGO: 4,101,900.00',
      'TOTAL ORDEN DE PAGO: 4,101,900.001',
    ],
  ])('rechaza un total con tres decimales en %s', (name, valid, malformed) => {
    expect(
      extractPaymentOrder(fixture(name).replaceAll(valid, malformed)),
    ).toBeNull()
  })

  it.each([
    ['ieb.txt', '16/11/2026', '31/02/2026'],
    ['jmb.txt', 'Fecha : 01/12/2026', 'Fecha : 31/02/2026'],
  ])(
    'rechaza una fecha de emisión imposible en %s',
    (name, valid, malformed) => {
      expect(
        extractPaymentOrder(fixture(name).replaceAll(valid, malformed)),
      ).toBeNull()
    },
  )

  it('no reconoce texto vacío ni otros documentos', () => {
    expect(extractPaymentOrder('')).toBeNull()
    expect(
      extractPaymentOrder('Factura A 0001-0001 TOTAL 5.566.000,00'),
    ).toBeNull()
  })
})
