/** Contadores de `v_presupuestos` que explican por qué el saldo de un trabajo queda indeterminado (NULL). */
type UnresolvedCounts = {
  linked_unallocated_instrument_count: number | null
  linked_unallocated_invoice_count: number | null
  linked_unallocated_payment_count: number | null
}

/**
 * El saldo queda indeterminado solo porque hay medios de pago sin asignar a un trabajo: se resuelve completando
 * «Destino del cobro» en la orden de pago. Si además hay facturas o destinos sin trabajo, falta distribuir.
 */
export function isPaymentOnlyUnresolved(budget: UnresolvedCounts): boolean {
  return (
    (budget.linked_unallocated_instrument_count ?? 0) > 0 &&
    (budget.linked_unallocated_invoice_count ?? 0) === 0 &&
    (budget.linked_unallocated_payment_count ?? 0) === 0
  )
}

/** Lo que se muestra en lugar del saldo cuando la base no puede determinarlo; igual en la ficha y en la lista. */
export function unresolvedBalanceText(paymentOnly: boolean): string {
  return paymentOnly
    ? 'Pago pendiente de asignar'
    : 'Saldo pendiente de distribución'
}
