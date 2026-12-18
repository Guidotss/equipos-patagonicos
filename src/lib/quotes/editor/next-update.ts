import { isDate, isMonth, monthInLetters } from '@/lib/format/dates'
import { usedVariables } from '@/lib/templates/variables'
import type { StatusEditor } from './types'

// Próxima actualización de la tarifa (decisión 7 del plan 03b, ajustada el 17/12/2026). Un solo control de mes llena la
// fecha (la cola «Actualización de tarifa» de Inicio) y el texto del PDF. Cuando el texto de la cotización usa
// {{proxima_actualizacion}} (la plantilla mensual; la de jornada no), el mes es obligatorio para enviar o aprobar y no
// puede ser anterior al mes de la fecha de la cotización.

export const MESSAGE_NEXT_UPDATE_BEFORE_DATE =
  'La próxima actualización no puede ser anterior a la fecha de la cotización'

/** Los textos que salen en el PDF (lo justo de StatusEditor, para poder usarlo también con lo que valida zod). */
type Texts = {
  asunto: string
  intro: string
  items: readonly { descripcion: string }[]
  bloques: readonly { titulo: string; contenido: string; hidden?: boolean }[]
}
type NextUpdate = Texts & Pick<StatusEditor, 'proximaActualizacion' | 'fecha'>

/** El texto de la próxima actualización en el PDF: el mes elegido manda; sin mes, queda el texto que hubiera. */
export function nextUpdateInText(month: string, textCurrent: string): string {
  return isMonth(month) ? monthInLetters(month) : textCurrent
}

/** Variables que usan los textos que salen en el PDF: asunto, introducción, ítems y bloques visibles. */
export function variablesOfText(state: Texts): Set<string> {
  const texts = [
    state.asunto,
    state.intro,
    ...state.items.map((item) => item.descripcion),
    ...state.bloques
      .filter((block) => !block.hidden)
      .flatMap((block) => [block.titulo, block.contenido]),
  ]
  return new Set(texts.flatMap((text) => usedVariables(text)))
}

/** true si el texto de la cotización imprime la próxima actualización (la mensual sí, la de jornada no). */
export function usesNextUpdate(state: Texts): boolean {
  return variablesOfText(state).has('proxima_actualizacion')
}

/** true si el mes ('YYYY-MM') es anterior al mes de la fecha. Con algo a medio escribir, false. */
export function monthBeforeDate(month: string, date: string): boolean {
  return isMonth(month) && isDate(date) && month < date.slice(0, 7)
}

/** El error del control de próxima actualización, o null. Solo cuenta si el texto la usa. */
export function errorNextUpdate(state: NextUpdate): string | null {
  return usesNextUpdate(state) &&
    monthBeforeDate(state.proximaActualizacion, state.fecha)
    ? MESSAGE_NEXT_UPDATE_BEFORE_DATE
    : null
}

/**
 * Falta elegir la próxima actualización: el texto la usa y el control está vacío o tiene un mes anterior a la fecha.
 * El texto que trae la fila o el de la empresa no alcanzan: sin el mes, el presupuesto no entra en la cola de Inicio.
 */
export function missingNextUpdate(state: NextUpdate): boolean {
  return (
    usesNextUpdate(state) &&
    (!isMonth(state.proximaActualizacion) ||
      monthBeforeDate(state.proximaActualizacion, state.fecha))
  )
}

const MONTHS: Record<string, number> = {
  enero: 1,
  febrero: 2,
  marzo: 3,
  abril: 4,
  mayo: 5,
  junio: 6,
  julio: 7,
  agosto: 8,
  septiembre: 9,
  setiembre: 9,
  octubre: 10,
  noviembre: 11,
  diciembre: 12,
}

/** «noviembre de 2026» (o «Noviembre 2026») → '2026-11'; null si el texto no se puede leer como un mes. */
export function monthFromText(text: string): string | null {
  const normalized = text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.$/, '')
  const parts = /^([a-z]+)(?: del?)? (\d{4})$/.exec(normalized)
  const month = parts ? MONTHS[parts[1]] : undefined
  if (!parts || !month) return null
  const value = `${parts[2]}-${String(month).padStart(2, '0')}`
  return isMonth(value) ? value : null
}

/**
 * El mes con que arranca una cotización nueva: el del texto de la empresa si se puede leer como mes y no es anterior
 * al mes de la fecha de la cotización; si no, ''.
 */
export function defaultNextUpdate(companyText: string, date: string): string {
  const month = monthFromText(companyText)
  return month && !monthBeforeDate(month, date) ? month : ''
}

/** Elige el mes: escribe la fecha y el texto del PDF; vacío borra los dos (decisión 7). */
export function withNextUpdate(
  state: StatusEditor,
  month: string,
): StatusEditor {
  return {
    ...state,
    proximaActualizacion: month,
    datos: {
      ...state.datos,
      proxima_actualizacion: isMonth(month) ? monthInLetters(month) : '',
    },
  }
}

/**
 * En una cotización sin guardar: si el texto usa la próxima actualización y el control está vacío, lo precarga con el
 * mes de la empresa (defaultNextUpdate). Si el texto dejó de usarla (se pasó a la plantilla por jornada) y el mes es el
 * precargado, lo vacía: si no, esa cotización entraría sin motivo en la cola «Actualización de tarifa».
 */
export function syncDefaultNextUpdate(
  state: StatusEditor,
  companyText: string,
): StatusEditor {
  if (state.id !== null) return state
  const month = defaultNextUpdate(companyText, state.fecha)
  if (!month) return state
  if (usesNextUpdate(state))
    return state.proximaActualizacion === ''
      ? withNextUpdate(state, month)
      : state
  return state.proximaActualizacion === month
    ? withNextUpdate(state, '')
    : state
}

/**
 * «Basar en la última cotización»: la copia es una nueva con la fecha de hoy. Si su texto usa la próxima actualización
 * y el mes copiado no sirve (vacío, a medio escribir o anterior al mes de la fecha nueva), se vacía (también el texto
 * que traía la fila) y se precarga como en una nueva. Un mes que sigue vigente se conserva; por jornada no se toca.
 */
export function nextUpdateOfCopy(
  state: StatusEditor,
  companyText: string,
): StatusEditor {
  if (state.id !== null || !usesNextUpdate(state)) return state
  const month = state.proximaActualizacion
  if (isMonth(month) && !monthBeforeDate(month, state.fecha)) return state
  return syncDefaultNextUpdate(withNextUpdate(state, ''), companyText)
}
