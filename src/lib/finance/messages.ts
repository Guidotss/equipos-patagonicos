import { SETTLED_ON_DATE_ERROR } from './labels'

/**
 * Reglas financieras de la base (P0001) cuyo texto usa un vocabulario anterior al glosario de la interfaz («no
 * anulados», «aplicación» para el destino a un trabajo, «reservas», «fecha efectiva»). Se traducen por igualdad exacta
 * hasta que se cambien en SQL; un texto que no está acá llega tal cual.
 */
const FINANCIAL_RPC_MESSAGES: Record<string, string> = {
  'Los medios no anulados deben sumar el importe de la orden de pago':
    'Los medios de pago tienen que sumar el monto de la orden de pago.',
  'Las aplicaciones superan el medio o requieren clasificar el importe heredado':
    'Los destinos de un medio suman más que su importe, o un cobro anterior sin clasificar tiene destino. Revisá «Destino del cobro».',
  'El cobro y las reservas superan el monto de la factura':
    'Los pagos aplicados a una factura, acreditados o por acreditar, superan su monto.',
  'La aplicación supera la parte facturada al trabajo':
    'Lo aplicado a una factura para un trabajo supera la parte de la factura distribuida a ese trabajo.',
  'Asigná el pago a un trabajo conocido; el remanente queda como fondo sin aplicar':
    'Elegí un trabajo para cada destino del cobro.',
  'La fecha efectiva de cobro no puede estar en el futuro':
    'La fecha de acreditación o de la retención no puede ser futura.',
  'Indicá la fecha efectiva de cobro':
    'Indicá la fecha de acreditación o de la retención.',
  'La fecha efectiva de cobro no es válida para ese estado':
    'La fecha de acreditación o de la retención no corresponde a ese estado.',
  'Indicá una fecha efectiva de cobro válida, que no sea futura':
    SETTLED_ON_DATE_ERROR,
}

export function financialErrorMessage(message: string): string {
  return Object.hasOwn(FINANCIAL_RPC_MESSAGES, message)
    ? FINANCIAL_RPC_MESSAGES[message]
    : message
}
