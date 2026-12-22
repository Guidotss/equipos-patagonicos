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

/** Qué hacer con una orden de pago que tiene medios sin asignar, para decirlo en la ficha del presupuesto. */
export type PaymentOrderHint = {
  /** El botón del atajo de «Destino del cobro» («Aplicar todo a la factura …»), si hay un destino obvio. */
  action: string | null
  /** Al guardar la base va a pedir un motivo: hay que cambiar un medio que ya cuenta o un destino guardado. */
  reason: boolean
  /**
   * Hay un cobro anterior al sistema sin clasificar: la base no le acepta destino hasta que se elige qué medio fue en
   * «Medios de pago». Clasificarlo cambia el medio, así que también pide motivo.
   */
  classify?: boolean
  /** Otra orden con los mismos medios e importes que puede ser el mismo pago cargado dos veces. */
  duplicate?: string
}

/**
 * Instrucción para completar «Destino del cobro», alrededor del enlace a la orden de pago: «Abrí la orden de pago
 * <enlace> y tocá «Aplicar todo…» en «Destino del cobro». Después guardá.». Sin atajo, dice qué elegir a mano; con un
 * cobro anterior sin clasificar, primero hay que clasificarlo en «Medios de pago».
 */
export function paymentOrderInstruction(hint: PaymentOrderHint | undefined): {
  before: string
  after: string
} {
  const save = hint?.reason
    ? 'Después escribí un motivo y guardá.'
    : 'Después guardá.'
  const duplicate = hint?.duplicate
    ? ` La orden de pago ${hint.duplicate} tiene los mismos medios e importes: fijate que no sea el mismo pago cargado dos veces.`
    : ''
  if (hint?.classify)
    return {
      before: 'Abrí la orden de pago ',
      after: ` y, en «Medios de pago», elegí qué medio fue el cobro anterior sin clasificar y su fecha. Después, en «Destino del cobro», elegí a qué trabajo y factura va cada medio, escribí un motivo y guardá.${duplicate}`,
    }
  return {
    before: 'Abrí la orden de pago ',
    after: hint?.action
      ? ` y tocá «${hint.action}» en «Destino del cobro». ${save}${duplicate}`
      : ` y, en «Destino del cobro», elegí a qué trabajo y factura va cada medio. ${save}${duplicate}`,
  }
}
