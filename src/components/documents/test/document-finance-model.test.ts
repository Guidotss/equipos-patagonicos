import { describe, expect, it } from 'vitest'
import { schemaFinance } from '@/lib/finance/schemas'
import {
  changeAllocationBudget,
  creditNoteDistribution,
  financeInput,
  invoiceDistribution,
  invoiceDistributionLine,
  isLegacyUnknownBudget,
  MISSING_ALLOCATION_BUDGET,
  paymentAllocationBudgetErrors,
  paymentChangesRequireReason,
  paymentInstrumentsLine,
  paymentInvoiceOptionLabel,
  paymentOrderTotals,
  replaceTerminalCheck,
} from '.././document-finance-model'
import type {
  DocumentFinance,
  InvoiceAllocation,
  PaymentAllocation,
  PaymentInstrument,
} from '@/lib/finance/contracts'
import type { Document } from '@/lib/documents/screens'
import {
  EMPTY_DOCUMENT_CONTEXT,
  initialDocumentValues,
} from '.././document-form-model'

const unknown: InvoiceAllocation = {
  id: 'a4efdb81-1985-4b99-896b-f2be9865dc2d',
  budgetId: null,
  equipmentId: null,
  equipmentStatus: 'unknown',
  amount: '100.00',
  historicalSettledAmount: '40.00',
}

describe('distribución financiera del formulario', () => {
  it.each(['rejected', 'voided'] as const)(
    'reemplaza un cheque %s con ID nuevo y conserva su evidencia y destinos',
    (status) => {
      const check = {
        id: 'old',
        kind: 'check' as const,
        status,
        amount: '100.00',
        receivedOn: '2024-06-10',
        dueOn: '2024-07-10',
        settledOn: null,
        reference: 'CH-1',
        bank: 'Banco original',
      }
      const allocation = {
        id: 'allocation',
        instrumentId: 'old',
        budgetId: 'work',
        invoiceId: 'invoice',
        amount: '100.00',
      }
      const result = replaceTerminalCheck(
        {
          invoiceAllocations: [],
          paymentInstruments: [check],
          paymentAllocations: [allocation],
        },
        'old',
        'cash',
        'new',
      )
      expect(result.paymentInstruments[0]).toEqual({
        ...check,
        status: 'voided',
      })
      expect(result.paymentInstruments[1]).toEqual({
        id: 'new',
        kind: 'cash',
        status: 'confirmed',
        amount: status === 'rejected' ? '100.00' : '',
        receivedOn: null,
        dueOn: null,
        settledOn: null,
        reference: '',
        bank: '',
      })
      expect(result.paymentAllocations).toEqual([
        { ...allocation, instrumentId: 'new' },
      ])
    },
  )

  it('conserva el importe documental de la OP aunque sus medios tengan otro total', () => {
    const document = {
      id: 'op',
      tipo: 'orden_pago',
      monto: 1234.56,
    } as Document
    const initialContext = {
      ...EMPTY_DOCUMENT_CONTEXT,
      financeByDocument: {
        op: {
          invoiceAllocations: [],
          paymentAllocations: [],
          paymentInstruments: [
            {
              id: 'instrument',
              kind: 'cash' as const,
              status: 'confirmed' as const,
              amount: '100.00',
              receivedOn: null,
              dueOn: null,
              settledOn: '2026-11-05',
              reference: '',
              bank: '',
            },
          ],
        },
      },
    }
    expect(
      initialDocumentValues({ options: [], document, initialContext }).monto,
    ).toBe('1.234,56')
    const instrument = initialContext.financeByDocument.op.paymentInstruments[0]
    const reconciledContext = {
      ...initialContext,
      financeByDocument: {
        op: {
          ...initialContext.financeByDocument.op,
          paymentInstruments: [
            instrument,
            {
              ...instrument,
              id: 'retired',
              status: 'voided' as const,
              amount: '40.00',
            },
          ],
        },
      },
    }
    expect(
      initialDocumentValues({
        options: [],
        document: { ...document, monto: 100 },
        initialContext: reconciledContext,
      }).monto,
    ).toBe('100,00')
  })

  it('preserva la evidencia sin asignar y agrega solo el remanente exacto', () => {
    const result = invoiceDistribution([unknown], '150,01')
    expect(result.remainder).toBe(BigInt(5001))
    expect(result.rows).toEqual([
      unknown,
      {
        budgetId: null,
        equipmentId: null,
        equipmentStatus: 'unknown',
        amount: '50.01',
        historicalSettledAmount: '0',
      },
    ])
  })

  it('no inventa un remanente cuando hay importes inválidos o se supera el total', () => {
    expect(
      invoiceDistribution([{ ...unknown, amount: 'error' }], '150').remainder,
    ).toBeNull()
    expect(invoiceDistribution([unknown], '50').rows).toHaveLength(1)
  })

  it('usa la versión capturada y convierte importes sin sumar con flotantes', () => {
    const snapshot: DocumentFinance = {
      invoiceAllocations: [],
      paymentInstruments: [
        {
          id: 'a4efdb81-1985-4b99-896b-f2be9865dc2d',
          kind: 'cash',
          status: 'confirmed',
          amount: '1.234,56',
          receivedOn: null,
          dueOn: null,
          settledOn: '2026-11-05',
          reference: '',
          bank: '',
        },
      ],
      paymentAllocations: [],
    }
    expect(
      financeInput('orden_pago', snapshot, 3, '', '1.234,56'),
    ).toMatchObject({
      expectedVersion: 3,
      paymentInstruments: [{ amount: '1234.56' }],
    })
  })
})

describe('distribución de una nota de crédito', () => {
  const budgetId = '8c1d6f4e-2b7a-4c39-9f0e-5d2a1b3c4d5e'
  const equipmentId = '3f2e1d0c-9b8a-4765-8432-10fedcba9876'
  const assigned: InvoiceAllocation = {
    id: '0b6f1a2c-3d4e-4f50-8a1b-2c3d4e5f6a7b',
    budgetId,
    equipmentId,
    equipmentStatus: 'assigned',
    amount: '60.00',
    historicalSettledAmount: '0.00',
  }
  const finance = (
    invoiceAllocations: InvoiceAllocation[],
  ): DocumentFinance => ({
    invoiceAllocations,
    paymentInstruments: [],
    paymentAllocations: [],
  })

  it('arma en el alta una única fila sin trabajo por el total, aunque se hayan cargado filas como factura', () => {
    const typed = { ...assigned, id: undefined }
    const input = financeInput(
      'factura',
      finance([typed]),
      undefined,
      '',
      '1.234,50',
      'NC',
    )
    expect(input).toEqual({
      correctionReason: '',
      invoiceAllocations: [
        {
          budgetId: null,
          equipmentId: null,
          equipmentStatus: 'unknown',
          amount: '1234.50',
          historicalSettledAmount: '0.00',
        },
      ],
    })
    expect(schemaFinance.safeParse(input).success).toBe(true)
    expect(creditNoteDistribution([], '1.234,50')).toEqual(
      input?.invoiceAllocations,
    )
  })

  it('al editar conserva el ID de la fila guardada sin trabajo y el cobro histórico', () => {
    expect(
      financeInput('factura', finance([unknown]), 4, '', '100', 'NC'),
    ).toEqual({
      expectedVersion: 4,
      correctionReason: '',
      invoiceAllocations: [
        {
          id: unknown.id,
          budgetId: null,
          equipmentId: null,
          equipmentStatus: 'unknown',
          amount: '100.00',
          historicalSettledAmount: '40.00',
        },
      ],
    })
  })

  it('al pasar una factura distribuida a NC junta sus filas en una sola sin trabajo', () => {
    const rows = creditNoteDistribution(
      [assigned, { ...assigned, id: undefined, amount: '40.00' }],
      '100,00',
    )
    expect(rows).toEqual([
      {
        id: assigned.id,
        budgetId: null,
        equipmentId: null,
        equipmentStatus: 'unknown',
        amount: '100.00',
        historicalSettledAmount: '0.00',
      },
    ])
  })

  it('sin un total válido no arma filas: el error queda en el monto', () => {
    expect(creditNoteDistribution([unknown], '')).toEqual([])
    expect(creditNoteDistribution([unknown], 'abc')).toEqual([])
    expect(creditNoteDistribution([unknown], '0')).toEqual([])
  })

  it('las facturas que no son NC conservan su distribución', () => {
    expect(
      financeInput('factura', finance([assigned]), 2, '', '60', 'FA')
        ?.invoiceAllocations,
    ).toEqual([assigned])
  })
})

const medio = (
  status: PaymentInstrument['status'],
  amount: string,
  kind: PaymentInstrument['kind'] = 'check',
): PaymentInstrument => ({
  id: crypto.randomUUID(),
  kind,
  status,
  amount,
  receivedOn: null,
  dueOn: null,
  settledOn: null,
  reference: '',
  bank: '',
})

describe('línea de medios de la orden de pago', () => {
  it('avisa cuánto falta para llegar al monto de la orden', () => {
    expect(
      paymentInstrumentsLine(
        [medio('confirmed', '1.000,50', 'cash'), medio('pending', '500')],
        '$ 2.000,00',
      ),
    ).toEqual({
      text: 'Medios: $ 1.500,50 de $ 2.000,00 · faltan $ 499,50',
      tone: 'aviso',
    })
  })

  it('avisa cuánto sobra', () => {
    expect(paymentInstrumentsLine([medio('cleared', '120,01')], '120')).toEqual(
      {
        text: 'Medios: $ 120,01 de $ 120,00 · sobran $ 0,01',
        tone: 'aviso',
      },
    )
  })

  it('marca la coincidencia en tono de éxito', () => {
    expect(
      paymentInstrumentsLine(
        [medio('confirmed', '60', 'withholding'), medio('pending', '40,00')],
        '100,00',
      ),
    ).toEqual({
      text: 'Medios: $ 100,00 de $ 100,00 · coinciden',
      tone: 'exito',
    })
  })

  it('pide el monto de la orden cuando está vacío o no se entiende', () => {
    expect(paymentInstrumentsLine([medio('pending', '40')], '  ')).toEqual({
      text: 'Medios: $ 40,00 · completá el monto de la orden',
      tone: 'neutro',
    })
    expect(paymentInstrumentsLine([], 'abc')).toEqual({
      text: 'Medios: $ 0,00 · revisá el monto de la orden',
      tone: 'aviso',
    })
  })

  it('suma como la base: cuenta los rechazados y los heredados, no los anulados', () => {
    expect(
      paymentInstrumentsLine(
        [
          medio('rejected', '30'),
          medio('voided', '1000'),
          medio('legacy_recognized', '50', 'legacy_unidentified'),
          medio('legacy_unclassified', '20', 'legacy_unidentified'),
        ],
        '100',
      ).text,
    ).toBe('Medios: $ 100,00 de $ 100,00 · coinciden')
  })

  it('no suma un importe que todavía se está escribiendo', () => {
    expect(
      paymentInstrumentsLine(
        [medio('pending', '1,'), medio('pending', '')],
        '10',
      ).text,
    ).toBe('Medios: $ 0,00 de $ 10,00 · faltan $ 10,00')
  })
})

const distribution = (
  budgetId: string | null,
  amount: string,
): InvoiceAllocation => ({
  budgetId,
  equipmentId: null,
  equipmentStatus: 'unknown',
  amount,
  historicalSettledAmount: '0',
})

describe('línea de distribución de la factura', () => {
  it('muestra lo que queda sin distribuir, incluidas las filas «Sin distribuir»', () => {
    expect(
      invoiceDistributionLine(
        [distribution('a', '600'), distribution(null, '100')],
        '1.000,00',
        false,
      ),
    ).toEqual({
      text: 'Distribuido: $ 600,00 de $ 1.000,00 · sin distribuir $ 400,00',
      tone: 'aviso',
    })
  })

  it('dice «completo» en tono de éxito cuando la factura está totalmente distribuida', () => {
    expect(
      invoiceDistributionLine(
        [distribution('a', '600'), distribution('b', '400,00')],
        '1000',
        false,
      ),
    ).toEqual({
      text: 'Distribuido: $ 1.000,00 de $ 1.000,00 · completo',
      tone: 'exito',
    })
  })

  it('cuenta el total cuando la casilla lo asigna al guardar', () => {
    expect(invoiceDistributionLine([], '1.000,00', true)).toEqual({
      text: 'Distribuido: $ 1.000,00 de $ 1.000,00 · completo',
      tone: 'exito',
    })
    expect(invoiceDistributionLine([], '1.000,00', false).text).toBe(
      'Distribuido: $ 0,00 de $ 1.000,00 · sin distribuir $ 1.000,00',
    )
  })

  it('avisa lo distribuido de más, también si lo excede una fila «Sin distribuir»', () => {
    expect(
      invoiceDistributionLine(
        [distribution('a', '700'), distribution('b', '400')],
        '1000',
        false,
      ),
    ).toEqual({
      text: 'Distribuido: $ 1.100,00 de $ 1.000,00 · se distribuyó $ 100,00 de más',
      tone: 'aviso',
    })
    expect(
      invoiceDistributionLine(
        [distribution('a', '1000'), distribution(null, '40')],
        '1000',
        false,
      ).text,
    ).toBe(
      'Distribuido: $ 1.000,00 de $ 1.000,00 · se distribuyó $ 40,00 de más',
    )
  })

  it('pide el total de la factura cuando está vacío o no se entiende', () => {
    expect(
      invoiceDistributionLine([distribution('a', '10')], '', true),
    ).toEqual({
      text: 'Distribuido: $ 10,00 · completá el total de la factura',
      tone: 'neutro',
    })
    expect(invoiceDistributionLine([], '1,2,3', false)).toEqual({
      text: 'Distribuido: $ 0,00 · revisá el total de la factura',
      tone: 'aviso',
    })
  })
})

describe('trabajo de los destinos del cobro', () => {
  const legacy: PaymentAllocation = {
    id: 'legacy',
    instrumentId: 'instrument',
    budgetId: null,
    invoiceId: 'invoice',
    amount: '100.00',
  }
  const known: PaymentAllocation = {
    ...legacy,
    id: 'known',
    budgetId: 'work',
  }

  it('reconoce solo el destino guardado sin trabajo como heredado', () => {
    expect(isLegacyUnknownBudget(legacy, [legacy, known])).toBe(true)
    expect(
      isLegacyUnknownBudget({ ...known, budgetId: null }, [legacy, known]),
    ).toBe(false)
    expect(
      isLegacyUnknownBudget({ ...legacy, id: 'new' }, [legacy, known]),
    ).toBe(false)
  })

  it('vuelve a «Trabajo desconocido» solo en el heredado, con su medio y su factura guardados', () => {
    const changed = changeAllocationBudget(legacy, 'work', [legacy, known])
    expect(changed).toEqual({ ...legacy, budgetId: 'work', invoiceId: null })
    const restored = changeAllocationBudget(
      { ...changed, instrumentId: 'other', amount: '60.00' },
      null,
      [legacy, known],
    )
    expect(restored).toEqual({ ...legacy, amount: '60.00' })
    expect(paymentAllocationBudgetErrors([restored], [legacy, known])).toEqual(
      {},
    )
    expect(changeAllocationBudget(known, null, [legacy, known])).toEqual({
      ...known,
      budgetId: null,
      invoiceId: null,
    })
  })

  it('exige trabajo en las filas nuevas y en las heredadas que cambian de medio o factura', () => {
    const rows: PaymentAllocation[] = [
      legacy,
      { ...legacy, amount: '50.00' },
      { ...legacy, id: 'new' },
      known,
      { ...known, budgetId: null },
      { ...legacy, instrumentId: 'other' },
      { ...legacy, invoiceId: null },
      { ...legacy, id: undefined },
    ]
    expect(paymentAllocationBudgetErrors(rows, [legacy, known])).toEqual({
      'finance.paymentAllocations.2.budgetId': MISSING_ALLOCATION_BUDGET,
      'finance.paymentAllocations.4.budgetId': MISSING_ALLOCATION_BUDGET,
      'finance.paymentAllocations.5.budgetId': MISSING_ALLOCATION_BUDGET,
      'finance.paymentAllocations.6.budgetId': MISSING_ALLOCATION_BUDGET,
      'finance.paymentAllocations.7.budgetId': MISSING_ALLOCATION_BUDGET,
    })
  })
})

describe('opciones de factura en el destino del cobro', () => {
  it('muestra el disponible para la fila y nunca uno negativo', () => {
    const invoice = { tipo_comprobante: 'FA', numero: '0001-00000123' }
    expect(paymentInvoiceOptionLabel(invoice, BigInt(1234567))).toBe(
      'FA 0001-00000123 · disponible $ 12.345,67',
    )
    expect(paymentInvoiceOptionLabel(invoice, BigInt(-100))).toBe(
      'FA 0001-00000123 · disponible $ 0,00',
    )
    expect(
      paymentInvoiceOptionLabel({ tipo_comprobante: 'FA', numero: '' }, null),
    ).toBe('FA Sin número')
  })
})

describe('totales del panel de la orden de pago', () => {
  const instrument = (
    id: string,
    kind: PaymentInstrument['kind'],
    status: PaymentInstrument['status'],
    amount: string,
  ): PaymentInstrument => ({
    id,
    kind,
    status,
    amount,
    receivedOn: null,
    dueOn: null,
    settledOn: null,
    reference: '',
    bank: '',
  })
  const allocation = (
    instrumentId: string,
    amount: string,
  ): PaymentAllocation => ({
    id: `${instrumentId}-a`,
    instrumentId,
    budgetId: 'work',
    invoiceId: null,
    amount,
  })

  it('separa lo acreditado y retenido de los cobros anteriores al sistema y de lo por acreditar', () => {
    const totals = paymentOrderTotals(
      [
        instrument('cash', 'cash', 'confirmed', '100,00'),
        instrument('withholding', 'withholding', 'confirmed', '20'),
        instrument('cleared', 'check', 'cleared', '30'),
        instrument('legacy', 'legacy_unidentified', 'legacy_recognized', '50'),
        instrument('pending', 'check', 'pending', '40'),
        instrument(
          'unclassified',
          'legacy_unidentified',
          'legacy_unclassified',
          '15',
        ),
        instrument('voided', 'cash', 'voided', '999'),
        instrument('rejected', 'check', 'rejected', '7'),
      ],
      [
        allocation('cash', '60'),
        allocation('withholding', '20'),
        allocation('legacy', '10'),
        allocation('pending', '40'),
      ],
    )
    expect(totals).toEqual({
      money: BigInt(13000),
      withholding: BigInt(2000),
      legacy: BigInt(5000),
      pending: BigInt(4000),
      unassigned: BigInt(7000),
      legacyUnassigned: BigInt(4000),
      pendingUnassigned: BigInt(0),
      unclassified: BigInt(1500),
    })
  })

  it('cuenta como $ 0 un importe que todavía no se entiende', () => {
    expect(
      paymentOrderTotals([instrument('cash', 'cash', 'confirmed', '1,2,3')], [])
        .money,
    ).toBe(BigInt(0))
  })
})

describe('motivo al guardar una orden de pago', () => {
  const make = (
    id: string,
    kind: PaymentInstrument['kind'],
    status: PaymentInstrument['status'],
  ): PaymentInstrument => ({
    id,
    kind,
    status,
    amount: '100.00',
    receivedOn: null,
    dueOn: null,
    settledOn: ['confirmed', 'cleared'].includes(status) ? '2026-11-20' : null,
    reference: '',
    bank: '',
  })
  const saved = {
    paymentInstruments: [
      make('withholding', 'withholding', 'confirmed'),
      make('check', 'check', 'pending'),
      make('cleared', 'check', 'cleared'),
    ],
    paymentAllocations: [
      {
        id: 'cleared-destination',
        instrumentId: 'cleared',
        budgetId: 'work',
        invoiceId: null,
        amount: '100.00',
      },
    ],
  }
  const destination = (instrumentId: string): PaymentAllocation => ({
    id: `new-${instrumentId}`,
    instrumentId,
    budgetId: 'work',
    invoiceId: 'invoice',
    amount: '100.00',
  })

  it('no lo pide si un medio ya acreditado o retenido recibe su primer destino, como la base', () => {
    expect(
      paymentChangesRequireReason(saved, {
        ...saved,
        paymentAllocations: [
          ...saved.paymentAllocations,
          destination('withholding'),
        ],
      }),
    ).toBe(false)
  })

  it('no lo pide al darle destino a lo que falta: otra fila o más importe en la misma', () => {
    const partial = {
      ...saved,
      paymentAllocations: [{ ...saved.paymentAllocations[0], amount: '60.00' }],
    }
    // Otra fila con lo que le falta al medio, a otra factura.
    expect(
      paymentChangesRequireReason(partial, {
        ...partial,
        paymentAllocations: [
          ...partial.paymentAllocations,
          { ...destination('cleared'), amount: '40.00' },
        ],
      }),
    ).toBe(false)
    // La misma fila, con el mismo trabajo y factura, sube hasta el importe del medio.
    expect(
      paymentChangesRequireReason(partial, {
        ...partial,
        paymentAllocations: [
          { ...partial.paymentAllocations[0], amount: '100,00' },
        ],
      }),
    ).toBe(false)
  })

  it('no lo pide por lo que está por acreditar, por la referencia o el banco, ni por el mismo importe escrito distinto', () => {
    expect(
      paymentChangesRequireReason(saved, {
        paymentInstruments: saved.paymentInstruments.map((item) =>
          item.id === 'cleared'
            ? { ...item, reference: '123', bank: 'Banco', amount: '100,00' }
            : item,
        ),
        paymentAllocations: [
          { ...saved.paymentAllocations[0], amount: '100' },
          destination('check'),
        ],
      }),
    ).toBe(false)
  })

  it('lo pide al quitar, redirigir o achicar un destino guardado, o al cambiar o quitar un medio que cuenta', () => {
    const [kept] = saved.paymentAllocations
    for (const paymentAllocations of [
      // Quitar el destino, o rehacerlo igual en otra fila.
      [],
      [{ ...kept, id: 'other-row' }],
      // Moverlo a una factura, a otro trabajo o a otro medio.
      [{ ...kept, invoiceId: 'invoice' }],
      [{ ...kept, budgetId: 'other-work' }],
      [{ ...kept, instrumentId: 'withholding' }],
      // Bajarle el importe, aunque lo que falta vaya a otra fila; o dejarlo a medio escribir.
      [
        { ...kept, amount: '60.00' },
        { ...destination('cleared'), amount: '40.00' },
      ],
      [{ ...kept, amount: '1.0,0' }],
    ])
      expect(
        paymentChangesRequireReason(saved, { ...saved, paymentAllocations }),
        JSON.stringify(paymentAllocations),
      ).toBe(true)
    expect(
      paymentChangesRequireReason(saved, {
        ...saved,
        paymentInstruments: saved.paymentInstruments.map((item) =>
          item.id === 'withholding' ? { ...item, amount: '90.00' } : item,
        ),
      }),
    ).toBe(true)
    // Cambiar el medio pide motivo aunque a la vez reciba su primer destino.
    expect(
      paymentChangesRequireReason(saved, {
        paymentInstruments: saved.paymentInstruments.map((item) =>
          item.id === 'withholding'
            ? { ...item, settledOn: '2026-11-21' }
            : item,
        ),
        paymentAllocations: [
          ...saved.paymentAllocations,
          destination('withholding'),
        ],
      }),
    ).toBe(true)
    expect(
      paymentChangesRequireReason(saved, {
        ...saved,
        paymentInstruments: saved.paymentInstruments.filter(
          (item) => item.id !== 'cleared',
        ),
        paymentAllocations: [],
      }),
    ).toBe(true)
  })

  it('un destino guardado de lo que está por acreditar se cambia sin motivo', () => {
    const pending = {
      ...saved,
      paymentAllocations: [
        ...saved.paymentAllocations,
        { ...destination('check'), id: 'check-destination' },
      ],
    }
    expect(
      paymentChangesRequireReason(pending, {
        ...pending,
        paymentAllocations: [
          saved.paymentAllocations[0],
          { ...destination('check'), id: 'check-destination', invoiceId: null },
        ],
      }),
    ).toBe(false)
  })

  it('en una orden nueva no hay nada guardado que corregir', () => {
    expect(
      paymentChangesRequireReason(
        { paymentInstruments: [], paymentAllocations: [] },
        { ...saved, paymentAllocations: [destination('withholding')] },
      ),
    ).toBe(false)
  })
})
