import { describe, expect, it, vi } from 'vitest'
import { applyPaymentOrderProposal, proposalInstrumentTotal, validateProposalDates } from '../payment-order-proposal-model'
import type { PaymentOrderProposal } from '@/lib/documents/payment-order-extraction'

const proposal: PaymentOrderProposal = {
  format: 'jmb', number: '123', issuedOn: '2026-12-01', total: '20.00', warnings: [],
  instruments: [
    { kind: 'check', status: 'pending', amount: '10.00', receivedOn: null, dueOn: '2027-01-01', settledOn: null, reference: '1', bank: '' },
    { kind: 'withholding', status: 'confirmed', amount: '10.00', receivedOn: null, dueOn: null, settledOn: null, reference: 'Ganancias', bank: '' },
  ],
}
const existing = [{ ...proposal.instruments[0], id: 'old' }]

describe('payment order proposal model', () => {
  it('does not apply until withholding effective date is valid and leaves checks pending', () => {
    expect(validateProposalDates(proposal, {})).toBeTruthy()
    const mapped = applyPaymentOrderProposal(proposal, { 1: '2026-12-08' }, [], false, () => 'fresh')!
    expect(mapped[0]).toMatchObject({ status: 'pending', dueOn: '2027-01-01', settledOn: null })
    expect(mapped[1].settledOn).toBe('2026-12-08')
  })
  it('requires explicit replacement and preserves existing rows by default', () => {
    const id = vi.fn(() => 'fresh')
    expect(applyPaymentOrderProposal(proposal, { 1: '2026-12-08' }, existing, false, id)).toBeNull()
    expect(applyPaymentOrderProposal(proposal, { 1: '2026-12-08' }, existing, true, id)).toHaveLength(2)
  })
  it('blocks applying instruments that do not reconcile with the order total', () => {
    expect(applyPaymentOrderProposal({ ...proposal, total: '21.00' }, { 1: '2026-12-08' }, [], false, () => 'fresh')).toBeNull()
  })
  it('calculates the exact sum of proposed instruments in cents', () => {
    expect(proposalInstrumentTotal(proposal)).toBe('20.00')
  })
})
