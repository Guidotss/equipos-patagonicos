import { describe, expect, it } from 'vitest'
import { MESSAGE_NEXT_UPDATE_BEFORE_DATE } from '../editor/next-update'
import { ErrorQuote } from '../service/contracts'
import {
  MESSAGE_MISSING_NEXT_UPDATE,
  requireNextUpdate,
} from '../service/rules'

// Lo mínimo que lee la regla: el texto que sale en el PDF y la fila guardada.
function source(contenido: string, hidden = false) {
  return {
    cotizacion: {
      numero: 116140,
      fecha: '2026-12-17',
      formato: 'mensual' as const,
      asunto: '',
      intro: '',
      validez_dias: 30,
      mostrar_total: false,
      datos: {},
      bloques: [{ titulo: 'RENEGOCIACIÓN DE TARIFAS', contenido, hidden }],
    },
    items: [
      {
        orden: 1,
        seccion: 'Precios',
        descripcion: 'Alquiler mensual',
        cantidad: 1,
        precio_unitario: 1950000,
        is_complimentary: false,
        unidad: 'MES' as const,
      },
    ],
  }
}
const MONTHLY = source(
  'La próxima actualización se realizará en {{proxima_actualizacion}}.',
)
const row = (
  fecha_proxima_actualizacion: string | null,
  origen = 'app',
): Parameters<typeof requireNextUpdate>[0] => ({
  origen,
  fecha: '2026-12-17',
  fecha_proxima_actualizacion,
})

describe('requireNextUpdate (enviar y aprobar en el servidor, decisión 7)', () => {
  it('si el texto la usa, sin mes no se envía ni se aprueba aunque la empresa tenga un texto', () => {
    expect(() => requireNextUpdate(row(null), MONTHLY)).toThrow(ErrorQuote)
    expect(() => requireNextUpdate(row(null), MONTHLY)).toThrow(
      MESSAGE_MISSING_NEXT_UPDATE,
    )
  })

  it('un mes anterior al de la fecha tampoco', () => {
    expect(() => requireNextUpdate(row('2026-11-01'), MONTHLY)).toThrow(
      MESSAGE_NEXT_UPDATE_BEFORE_DATE,
    )
  })

  it('el mes de la fecha o uno posterior, sí', () => {
    expect(() => requireNextUpdate(row('2026-12-01'), MONTHLY)).not.toThrow()
    expect(() => requireNextUpdate(row('2027-04-01'), MONTHLY)).not.toThrow()
  })

  it('no se exige si el texto no la usa (por jornada o un bloque oculto) ni en cargadas y directas', () => {
    expect(() =>
      requireNextUpdate(row(null), source('Horario de 8 a 17 hs.')),
    ).not.toThrow()
    expect(() =>
      requireNextUpdate(
        row(null),
        source('Próxima: {{proxima_actualizacion}}.', true),
      ),
    ).not.toThrow()
    for (const origen of ['importada', 'directa']) {
      expect(() => requireNextUpdate(row(null, origen), MONTHLY)).not.toThrow()
    }
  })
})
