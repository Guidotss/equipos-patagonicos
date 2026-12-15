import { describe, expect, it, vi } from 'vitest'
import {
  activeInstrumentCount,
  applyPaymentOrderProposal,
  defaultWithholdingDate,
  PROPOSAL_DATE_ERROR,
  PROPOSAL_NO_INSTRUMENTS,
  PROPOSAL_NO_TOTAL,
  proposalDates,
  proposalInstrumentTotal,
  reconcileProposal,
  replacementRequiresReason,
  validateProposalDates,
} from '../payment-order-proposal-model'
import type { PaymentOrderProposal } from '@/lib/documents/payment-order-extraction'
import type {
  PaymentAllocation,
  PaymentInstrument,
} from '@/lib/finance/contracts'

const TODAY = '2026-12-11'
const proposal: PaymentOrderProposal = {
  format: 'jmb',
  number: '123',
  issuedOn: '2026-12-01',
  total: '20.00',
  warnings: [],
  instruments: [
    {
      kind: 'check',
      status: 'pending',
      amount: '10.00',
      receivedOn: null,
      dueOn: '2027-01-01',
      settledOn: null,
      reference: '1',
      bank: '',
    },
    {
      kind: 'withholding',
      status: 'confirmed',
      amount: '10.00',
      receivedOn: null,
      dueOn: null,
      settledOn: null,
      reference: 'Ganancias',
      bank: '',
    },
  ],
}
const existing: PaymentInstrument[] = [
  { ...proposal.instruments[0], id: 'old' },
]

function persisted(
  instruments: Partial<PaymentInstrument>[],
  allocations: PaymentAllocation[] = [],
) {
  return {
    paymentInstruments: instruments.map((item, index) => ({
      ...proposal.instruments[0],
      id: `p${index}`,
      ...item,
    })),
    paymentAllocations: allocations,
  }
}

describe('payment order proposal model', () => {
  it('does not apply until withholding date is valid and leaves checks pending', () => {
    expect(validateProposalDates(proposal, {}, TODAY)).toBe(PROPOSAL_DATE_ERROR)
    expect(validateProposalDates(proposal, { 1: '2026-12-12' }, TODAY)).toBe(
      PROPOSAL_DATE_ERROR,
    )
    const mapped = applyPaymentOrderProposal(
      proposal,
      { 1: '2026-12-08' },
      [],
      false,
      () => 'fresh',
    )!
    expect(mapped[0]).toMatchObject({
      status: 'pending',
      dueOn: '2027-01-01',
      settledOn: null,
    })
    expect(mapped[1].settledOn).toBe('2026-12-08')
  })

  it('requires explicit replacement and preserves existing rows by default', () => {
    const id = vi.fn(() => 'fresh')
    expect(
      applyPaymentOrderProposal(
        proposal,
        { 1: '2026-12-08' },
        existing,
        false,
        id,
      ),
    ).toBeNull()
    expect(
      applyPaymentOrderProposal(
        proposal,
        { 1: '2026-12-08' },
        existing,
        true,
        id,
      ),
    ).toHaveLength(2)
  })

  it('keeps voided rows as history without asking to replace them', () => {
    const voided = [{ ...existing[0], status: 'voided' as const }]
    expect(activeInstrumentCount(voided)).toBe(0)
    expect(activeInstrumentCount(existing)).toBe(1)
    const mapped = applyPaymentOrderProposal(
      proposal,
      { 1: '2026-12-08' },
      voided,
      false,
      () => 'fresh',
    )!
    expect(mapped.map((item) => item.id)).toEqual(['old', 'fresh', 'fresh'])
  })

  it('calculates the exact sum of proposed instruments in cents', () => {
    expect(proposalInstrumentTotal(proposal)).toBe('20.00')
    expect(
      proposalInstrumentTotal({
        ...proposal,
        instruments: [
          { ...proposal.instruments[0], amount: '0.10' },
          { ...proposal.instruments[1], amount: '0.20' },
        ],
      }),
    ).toBe('0.30')
  })

  describe('suma que no coincide con el total impreso', () => {
    it('matches when the recognized instruments add up to the total', () => {
      expect(reconcileProposal(proposal)).toEqual({ kind: 'match' })
    })

    it('lets apply with missing instruments and says how much is left', () => {
      const short = { ...proposal, total: '25.50' }
      expect(reconcileProposal(short)).toEqual({
        kind: 'difference',
        message:
          'Los medios leídos del PDF suman $ 20,00 y la orden dice $ 25,50. Después de cargarlos, completá los $ 5,50 que faltan.',
      })
      expect(
        applyPaymentOrderProposal(
          short,
          { 1: '2026-12-08' },
          [],
          false,
          () => 'fresh',
        ),
      ).toHaveLength(2)
    })

    it('lets apply with an excess and says how much is over', () => {
      const over = { ...proposal, total: '15.00' }
      expect(reconcileProposal(over)).toEqual({
        kind: 'difference',
        message:
          'Los medios leídos del PDF suman $ 20,00 y la orden dice $ 15,00. Después de cargarlos, revisá los $ 5,00 que sobran.',
      })
    })

    it('keeps blocking when no instrument was recognized or the total is missing', () => {
      const empty = { ...proposal, instruments: [] }
      expect(reconcileProposal(empty)).toEqual({
        kind: 'blocked',
        message: PROPOSAL_NO_INSTRUMENTS,
      })
      expect(reconcileProposal({ ...empty, total: '' })).toEqual({
        kind: 'blocked',
        message: PROPOSAL_NO_INSTRUMENTS,
      })
      expect(
        applyPaymentOrderProposal(empty, {}, [], false, () => 'fresh'),
      ).toBeNull()
      for (const total of ['', '0.00', 'abc']) {
        const noTotal = { ...proposal, total }
        expect(reconcileProposal(noTotal)).toEqual({
          kind: 'blocked',
          message: PROPOSAL_NO_TOTAL,
        })
        expect(
          applyPaymentOrderProposal(
            noTotal,
            { 1: '2026-12-08' },
            [],
            false,
            () => 'fresh',
          ),
        ).toBeNull()
      }
    })

    it('adds large amounts in cents without rounding', () => {
      const big: PaymentOrderProposal = {
        ...proposal,
        total: '4702543.41',
        instruments: [
          { ...proposal.instruments[0], amount: '3839086.80' },
          { ...proposal.instruments[1], amount: '863456.60' },
        ],
      }
      expect(reconcileProposal(big)).toEqual({
        kind: 'difference',
        message:
          'Los medios leídos del PDF suman $ 4.702.543,40 y la orden dice $ 4.702.543,41. Después de cargarlos, completá los $ 0,01 que faltan.',
      })
    })
  })

  describe('fecha de retención por defecto', () => {
    it('uses the issue date of the order for every withholding', () => {
      const twoWithholdings = {
        ...proposal,
        instruments: [...proposal.instruments, proposal.instruments[1]],
      }
      expect(defaultWithholdingDate(proposal, TODAY)).toBe('2026-12-01')
      expect(proposalDates(twoWithholdings, {}, TODAY)).toEqual({
        1: '2026-12-01',
        2: '2026-12-01',
      })
      expect(
        validateProposalDates(
          twoWithholdings,
          proposalDates(twoWithholdings, {}, TODAY),
          TODAY,
        ),
      ).toBeNull()
    })

    it('keeps the date editable, also when it is cleared', () => {
      expect(proposalDates(proposal, { 1: '2026-12-05' }, TODAY)).toEqual({
        1: '2026-12-05',
      })
      const cleared = proposalDates(proposal, { 1: '' }, TODAY)
      expect(cleared).toEqual({ 1: '' })
      expect(validateProposalDates(proposal, cleared, TODAY)).toBe(
        PROPOSAL_DATE_ERROR,
      )
    })

    it('stays empty without an issue date or with a future one', () => {
      expect(proposalDates({ ...proposal, issuedOn: null }, {}, TODAY)).toEqual(
        { 1: '' },
      )
      expect(
        proposalDates({ ...proposal, issuedOn: '2026-12-12' }, {}, TODAY),
      ).toEqual({ 1: '' })
    })

    it('never assigns a date to checks', () => {
      const mapped = applyPaymentOrderProposal(
        proposal,
        proposalDates(proposal, {}, TODAY),
        [],
        false,
        () => 'fresh',
      )!
      expect(mapped[0]).toMatchObject({ kind: 'check', settledOn: null })
      expect(mapped[1]).toMatchObject({
        kind: 'withholding',
        settledOn: '2026-12-01',
      })
    })
  })

  describe('motivo en OP nueva versus guardada', () => {
    it('does not ask for a reason in a new order, only confirmation', () => {
      expect(
        replacementRequiresReason({
          paymentInstruments: [],
          paymentAllocations: [],
        }),
      ).toBe(false)
    })

    it('asks for a reason when a saved instrument already counts', () => {
      expect(
        replacementRequiresReason(
          persisted([{ kind: 'cash', status: 'confirmed' }]),
        ),
      ).toBe(true)
      expect(
        replacementRequiresReason(
          persisted([{ kind: 'check', status: 'cleared' }]),
        ),
      ).toBe(true)
      expect(
        replacementRequiresReason(
          persisted([{ kind: 'withholding', status: 'confirmed' }]),
        ),
      ).toBe(true)
      expect(
        replacementRequiresReason(
          persisted([
            { kind: 'legacy_unidentified', status: 'legacy_recognized' },
          ]),
        ),
      ).toBe(true)
      expect(
        replacementRequiresReason(
          persisted([
            { kind: 'legacy_unidentified', status: 'legacy_unclassified' },
          ]),
        ),
      ).toBe(true)
    })

    it('does not ask for a reason when the saved instruments do not count yet', () => {
      expect(
        replacementRequiresReason(
          persisted(
            [
              { kind: 'check', status: 'pending' },
              { kind: 'transfer', status: 'pending', dueOn: '2027-01-01' },
              { kind: 'check', status: 'rejected' },
              { kind: 'cash', status: 'voided' },
            ],
            [
              {
                instrumentId: 'p0',
                budgetId: 'b',
                invoiceId: 'f',
                amount: '10.00',
              },
            ],
          ),
        ),
      ).toBe(false)
    })

    it('asks for a reason when a voided legacy instrument would lose its destinations', () => {
      const legacy = [
        { kind: 'legacy_unidentified' as const, status: 'voided' as const },
      ]
      expect(replacementRequiresReason(persisted(legacy))).toBe(false)
      expect(
        replacementRequiresReason(
          persisted(legacy, [
            {
              instrumentId: 'p0',
              budgetId: null,
              invoiceId: 'f',
              amount: '5.00',
            },
          ]),
        ),
      ).toBe(true)
    })
  })
})
