import {
  centsToDecimal,
  formatFinancialAmount,
  parseAmountCents,
} from '@/lib/finance/amounts'

/**
 * Cómo lee y guarda un campo de importe (`AmountInput`). Cada formulario conserva el valor que ya usaba: el campo
 * solo cambia cómo se ve.
 */
export type AmountFormat = {
  /** Texto escrito, pegado o guardado → importe sin «$» como se ve fuera del campo ("12.705.000,00"); null si no es un importe. */
  display: (text: string) => string | null
  /** Texto escrito o pegado → valor que guarda el formulario; null si no es un importe. */
  value: (text: string) => string | null
}

/** "12.705.000,00": el formato de `formatFinancialAmount` sin el «$», que el campo muestra aparte. */
function financialText(cents: bigint): string {
  return formatFinancialAmount(centsToDecimal(cents)).replace(/^\$ /, '')
}

/**
 * Importes de documentos, distribuciones, medios y destinos: aceptan el formato argentino y el decimal simple
 * (`parseAmountCents`) y guardan el decimal de la base ("12705000.00"), el mismo que normaliza el envío.
 */
export const FINANCIAL_AMOUNT: AmountFormat = {
  display: (text) => {
    const cents = parseAmountCents(text)
    return cents === null ? null : financialText(cents)
  },
  value: (text) => {
    const cents = parseAmountCents(text)
    return cents === null ? null : centsToDecimal(cents)
  },
}

/** Lo que muestra el campo fuera de foco: el importe con formato o, si no se entiende, el valor tal cual. */
export function amountInputText(
  value: string,
  format: AmountFormat = FINANCIAL_AMOUNT,
): string {
  return format.display(value) ?? value
}

/**
 * Al borrar o agregar una cifra en el medio de «15.210.000,00», los puntos quedan fuera de lugar («15.20.000,00»).
 * Con coma decimal o con más de un punto, los puntos solo pueden ser de miles: sin ellos se lee el número que quedó.
 * Un solo punto sin coma («2.5», «1.000») es ambiguo y se lee como siempre.
 */
function withoutThousandsDots(text: string): string | null {
  const dots = text.match(/\./g)?.length ?? 0
  const onlyThousands = dots > 0 && (text.includes(',') || dots > 1)
  return onlyThousands ? text.replace(/\./g, '') : null
}

/**
 * Lo que recibe el formulario al escribir. Vacío sigue vacío. Un texto que no es un importe pasa tal cual, para que
 * la validación de cada formulario marque el error con su mensaje. `origin` es el valor que tenía el campo antes de
 * empezar a escribir: si el texto vale lo mismo, se devuelve ese valor y volver a escribir el mismo importe no deja el
 * formulario con cambios.
 */
export function amountInputValue(
  text: string,
  origin: string,
  format: AmountFormat = FINANCIAL_AMOUNT,
): string {
  if (text.trim() === '') return ''
  const regrouped = withoutThousandsDots(text)
  const next =
    format.value(text) ?? (regrouped === null ? null : format.value(regrouped))
  if (next === null) return text
  return format.value(origin) === next ? origin : next
}
