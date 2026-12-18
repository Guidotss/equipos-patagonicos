import { z } from 'zod'
import type { SourceDocument } from '../document'
import { MESSAGE_CONFLICT } from '../editor/constants'
import { errorNextUpdate, missingNextUpdate } from '../editor/next-update'
import { ErrorQuote } from './contracts'
import type { Row } from './source'

const OPEN_STATUSES = ['borrador', 'enviada']

// Lo que la base va a rechazar y ya se ve en la fila cargada se revisa antes de generar y subir el PDF,
// con los mismos mensajes: un PDF subido no se puede borrar desde la app y quedaría huérfano. La base
// sigue siendo la que decide (bloquea la fila y vuelve a validar todo); solo un cambio entre la lectura
// y la RPC puede dejar un archivo de más.

/**
 * La versión que vio la pantalla (el updated_at con el que se abrió o se guardó por última vez) tiene que ser la
 * de la fila que se va a dibujar: si no, se enviaría o aprobaría algo que el usuario no vio. Se compara al
 * milisegundo, como la base, porque la versión pasa por un Date de JS en el navegador. Sin versión (scripts y
 * tests), vale la que se acaba de leer.
 */
export function requireVersion(row: Row, version: string | undefined) {
  if (version === undefined) return
  const view = Date.parse(version)
  // El mismo texto que da la base (private.exigir_version): así el editor lo reconoce y ofrece "Recargar".
  if (Number.isNaN(view) || view !== Date.parse(row.updated_at))
    throw new ErrorQuote(MESSAGE_CONFLICT)
}

export function requirePrices(row: Row) {
  if (!row.items.length) throw new ErrorQuote('La cotización no tiene ítems')
  if (row.items.some((item) => item.precio_unitario === null))
    throw new ErrorQuote('Hay ítems sin precio')
}

export function requireSendable(row: Row) {
  if (!OPEN_STATUSES.includes(row.estado)) {
    throw new ErrorQuote(
      'Solo se puede enviar una cotización en borrador o ya enviada',
    )
  }
  if (row.origen !== 'app') {
    throw new ErrorQuote(
      'Una cotización cargada no se envía desde la app: su documento es el PDF original',
    )
  }
  requirePrices(row)
}

export function requireApprovable(row: Row, date: string) {
  if (!OPEN_STATUSES.includes(row.estado))
    throw new ErrorQuote(
      'Solo se puede aprobar una cotización en borrador o enviada',
    )
  if (!z.iso.date().safeParse(date).success)
    throw new ErrorQuote('La fecha de aprobación no es válida')
  if (date < row.fecha)
    throw new ErrorQuote(
      'La fecha de aprobación no puede ser anterior a la cotización',
    )
  if (row.origen !== 'importada') requirePrices(row)
}

export const MESSAGE_MISSING_NEXT_UPDATE =
  'Falta completar: Próxima actualización'

/**
 * Si el texto de una cotización de la app imprime la próxima actualización, enviarla o aprobarla exige el mes elegido
 * y no anterior al de su fecha (decisión 7, 17/12/2026), como la franja del editor: el texto de la empresa no alcanza,
 * porque sin la fecha el presupuesto no entra en la cola «Actualización de tarifa» de Inicio. Cubre también el camino
 * de «Aprobar y cargar orden de compra», que no pasa por la franja. Las cargadas y las directas no se tocan.
 */
export function requireNextUpdate(
  row: Pick<Row, 'origen' | 'fecha' | 'fecha_proxima_actualizacion'>,
  source: Pick<SourceDocument, 'cotizacion' | 'items'>,
) {
  if (row.origen !== 'app') return
  const state = {
    asunto: source.cotizacion.asunto,
    intro: source.cotizacion.intro,
    items: source.items,
    bloques: source.cotizacion.bloques,
    proximaActualizacion: row.fecha_proxima_actualizacion?.slice(0, 7) ?? '',
    fecha: row.fecha,
  }
  const error = errorNextUpdate(state)
  if (error) throw new ErrorQuote(error)
  if (missingNextUpdate(state))
    throw new ErrorQuote(MESSAGE_MISSING_NEXT_UPDATE)
}
