import { describe, expect, it } from 'vitest'
import { paymentStatusActionSchema, schemaFinance } from '.././schemas'

const id = 'a26362c7-b6e2-4ba2-bcaa-555555555555'
const check = {
  id,
  kind: 'check',
  status: 'pending',
  amount: '100.10',
  receivedOn: null,
  dueOn: '2025-01-01',
  settledOn: null,
  reference: '',
  bank: '',
}

describe('distribuciones financieras', () => {
  it('acepta colecciones omitidas y vacías como solicitudes distintas', () => {
    expect(schemaFinance.parse({ expectedVersion: 1 })).not.toHaveProperty(
      'paymentAllocations',
    )
    expect(
      schemaFinance.parse({ expectedVersion: 1, paymentAllocations: [] })
        .paymentAllocations,
    ).toEqual([])
  })
  it('rechaza precisión excesiva, medios repetidos y estados incompatibles', () => {
    expect(
      schemaFinance.safeParse({
        paymentInstruments: [{ ...check, amount: '0.001' }],
      }).success,
    ).toBe(false)
    expect(
      schemaFinance.safeParse({ paymentInstruments: [check, check] }).success,
    ).toBe(false)
    expect(
      schemaFinance.safeParse({
        paymentInstruments: [
          { ...check, status: 'confirmed', settledOn: '2024-01-01' },
        ],
      }).success,
    ).toBe(false)
  })
  it('valida asignación de equipo y límites históricos', () => {
    const allocation = {
      budgetId: id,
      equipmentId: null,
      equipmentStatus: 'unknown',
      amount: '10',
      historicalSettledAmount: '11',
    }
    expect(
      schemaFinance.safeParse({ invoiceAllocations: [allocation] }).success,
    ).toBe(false)
    expect(
      schemaFinance.safeParse({
        invoiceAllocations: [
          {
            ...allocation,
            historicalSettledAmount: '0',
            equipmentStatus: 'assigned',
          },
        ],
      }).success,
    ).toBe(false)
  })
  it('distingue transferencias programadas de las realizadas', () => {
    const transfer = { ...check, kind: 'transfer' }
    expect(
      schemaFinance.safeParse({ paymentInstruments: [transfer] }).success,
    ).toBe(true)
    expect(
      schemaFinance.safeParse({
        paymentInstruments: [{ ...transfer, dueOn: null }],
      }).success,
    ).toBe(false)
    expect(
      schemaFinance.safeParse({
        paymentInstruments: [
          { ...transfer, status: 'confirmed', settledOn: null },
        ],
      }).success,
    ).toBe(false)
  })
  it('pide la fecha con el nombre del glosario: de acreditación o de la retención', () => {
    const messages = (instrument: Record<string, unknown>) =>
      schemaFinance
        .safeParse({ paymentInstruments: [instrument] })
        .error?.issues.map((issue) => issue.message)
    expect(
      messages({ ...check, kind: 'cash', status: 'confirmed', dueOn: null }),
    ).toEqual(['Indicá una fecha de acreditación válida, que no sea futura.'])
    expect(
      messages({
        ...check,
        kind: 'withholding',
        status: 'confirmed',
        dueOn: null,
        settledOn: '2999-01-01',
      }),
    ).toEqual(['Indicá una fecha válida para la retención, que no sea futura.'])
    expect(
      paymentStatusActionSchema
        .safeParse({
          opId: id,
          instrumentId: id,
          expectedVersion: 1,
          status: 'cleared',
          settledOn: null,
        })
        .error?.issues.map((issue) => issue.message),
    ).toEqual(['Indicá una fecha de acreditación válida, que no sea futura.'])
    expect(
      messages({
        ...check,
        kind: 'legacy_unidentified',
        status: 'legacy_recognized',
      }),
    ).toEqual(['Un cobro anterior al sistema no lleva fechas'])
  })
})
