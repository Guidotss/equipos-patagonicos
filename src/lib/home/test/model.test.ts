import { describe, expect, it } from 'vitest'
import {
  antiguedadCobranza,
  DISMISSED_HINTS,
  DISMISSIBLE_QUEUES,
  dismissConfirmationDetail,
  dismissedByText,
  dismissedMessage,
  emptyQueueText,
  homeHref,
  homeView,
  isDismissibleQueue,
  isQueueHome,
  nextUpdateStatus,
  pageValid,
  pendingAction,
  pendingHref,
  pendingLabel,
  pendingTitle,
  QUEUES_HOME,
  restoredMessage,
  vencimientoPending,
} from '.././model'

describe('pendientes de Inicio', () => {
  it('distingue el día de vencimiento, los vencidos y el límite de 7 días', () => {
    expect(vencimientoPending('2026-10-27', '2026-10-28')).toEqual({
      texto: 'Venció hace 1 d',
      tone: 'peligro',
    })
    expect(vencimientoPending('2026-10-28', '2026-10-28').texto).toBe(
      'Vence hoy',
    )
    expect(vencimientoPending('2026-10-29', '2026-10-28').texto).toBe(
      'Vence mañana',
    )
    expect(vencimientoPending('2026-11-04', '2026-10-28').tone).toBe('aviso')
    expect(vencimientoPending('2026-11-05', '2026-10-28').tone).toBe('neutro')
  })

  it('cambia de tramo exactamente a los 30, 45 y 60 días', () => {
    expect(
      [29, 30, 44, 45, 59, 60].map((dias) => antiguedadCobranza(dias).texto),
    ).toEqual([
      '29 días',
      '30+ días',
      '30+ días',
      '45+ días',
      '45+ días',
      '60+ días',
    ])
  })

  it('valida colas y páginas sin aceptar propiedades heredadas ni offsets inválidos', () => {
    expect(isQueueHome('cobranzas')).toBe(true)
    expect(isQueueHome('toString')).toBe(false)
    expect(isQueueHome(['cobranzas'])).toBe(false)
    expect(['-2', 'NaN', '0', '1.5', '9999999999999'].map(pageValid)).toEqual([
      1, 1, 1, 1, 1,
    ])
    expect(pageValid('20')).toBe(20)
  })

  it('las acciones que cargan un documento bajan hasta el formulario de la ficha', () => {
    const row = { id: 'doc-1', presupuesto_id: 'pres-1', canLinkInvoice: false }
    expect(pendingAction(row, 'falta_oc')).toEqual({
      href: '/presupuestos/pres-1?nuevo=orden_compra#nuevo-documento',
      texto: 'Cargar OC',
    })
    expect(pendingAction(row, 'para_facturar')).toEqual({
      href: '/presupuestos/pres-1?nuevo=factura&remito=doc-1#nuevo-documento',
      texto: 'Facturar',
    })
    expect(
      pendingAction({ ...row, canLinkInvoice: true }, 'para_facturar').texto,
    ).toBe('Nueva factura')
    expect(pendingAction(row, 'cobranzas')).toEqual({
      href: '/presupuestos/pres-1?nuevo=orden_pago&factura=doc-1#nuevo-documento',
      texto: 'Registrar pago',
    })
    const withoutBudget = { ...row, presupuesto_id: null }
    expect(pendingAction(withoutBudget, 'para_facturar')).toEqual({
      href: '/documentos/doc-1',
      texto: 'Ver remito',
    })
    expect(pendingAction(withoutBudget, 'cobranzas')).toEqual({
      href: '/documentos/doc-1',
      texto: 'Ver factura',
    })
  })

  it('«Actualizar» baja a la tarjeta de seguimiento de la cotización, donde se cambia la fecha', () => {
    expect(
      pendingAction(
        { id: 'cot-1', presupuesto_id: 'cot-1', canLinkInvoice: false },
        'actualizacion',
      ),
    ).toEqual({
      href: '/cotizaciones/cot-1#seguimiento-interno',
      texto: 'Actualizar',
    })
  })

  it('Actualización de tarifa: la fila dice cuándo vence o cuándo venció, sin repetir el verbo de la acción', () => {
    expect(nextUpdateStatus('2027-01-15', -29)).toEqual({
      texto: 'Vence el 15/01/2027',
      overdue: false,
    })
    // El mismo día todavía no venció (dias = hoy - fecha = 0).
    expect(nextUpdateStatus('2026-12-17', 0)).toEqual({
      texto: 'Vence el 17/12/2026',
      overdue: false,
    })
    expect(nextUpdateStatus('2026-12-01', 16)).toEqual({
      texto: 'Venció el 01/12/2026',
      overdue: true,
    })
    expect(nextUpdateStatus('2026-12-20', null).texto).toBe(
      'Vence el 20/12/2026',
    )
  })

  it('solo Seguimiento, Falta OC, Para facturar y Actualización admiten omitir; Cobranzas no', () => {
    expect(
      Object.keys(QUEUES_HOME).filter((queue) => isDismissibleQueue(queue)),
    ).toEqual(['seguimiento', 'falta_oc', 'para_facturar', 'actualizacion'])
    expect(isDismissibleQueue('cobranzas')).toBe(false)
    expect(isDismissibleQueue('toString')).toBe(false)
    expect(isDismissibleQueue(['falta_oc'])).toBe(false)
    expect(Object.keys(DISMISSED_HINTS)).toEqual([...DISMISSIBLE_QUEUES])
  })

  it('lee la vista de Inicio de la URL: todas las colas, «Ver todos» u omitidos', () => {
    expect(homeView({})).toEqual({ kind: 'overview' })
    expect(homeView({ cola: 'otra', pagina: '3' })).toEqual({
      kind: 'overview',
    })
    expect(homeView({ cola: 'falta_oc', pagina: '2' })).toEqual({
      kind: 'queue',
      queue: 'falta_oc',
      page: 2,
    })
    expect(homeView({ cola: 'falta_oc', omitidos: '1', pagina: '-1' })).toEqual(
      { kind: 'dismissed', queue: 'falta_oc', page: 1 },
    )
    // Cobranzas no tiene omitidos: muestra la cola completa.
    expect(homeView({ cola: 'cobranzas', omitidos: '1' })).toEqual({
      kind: 'queue',
      queue: 'cobranzas',
      page: 1,
    })
    expect(homeView({ cola: 'seguimiento', omitidos: 'si' }).kind).toBe('queue')
    expect(homeView({ cola: ['falta_oc'], omitidos: '1' }).kind).toBe(
      'overview',
    )
  })

  it('arma los enlaces de cada vista sin parámetros de más', () => {
    expect(homeHref({})).toBe('/')
    expect(homeHref({ queue: 'falta_oc' })).toBe('/?cola=falta_oc')
    expect(homeHref({ queue: 'falta_oc', page: 1 })).toBe('/?cola=falta_oc')
    expect(homeHref({ queue: 'falta_oc', page: 3 })).toBe(
      '/?cola=falta_oc&pagina=3',
    )
    expect(homeHref({ queue: 'actualizacion', dismissed: true, page: 2 })).toBe(
      '/?cola=actualizacion&omitidos=1&pagina=2',
    )
    expect(homeHref({ queue: 'cobranzas', dismissed: true })).toBe(
      '/?cola=cobranzas',
    )
  })

  it('nombra y enlaza cada pendiente como en su cola', () => {
    expect(pendingTitle('112779', 'falta_oc')).toBe('N° 112779')
    expect(pendingTitle('112780', 'seguimiento')).toBe('N° 112780')
    expect(pendingTitle('R-0001-12', 'para_facturar')).toBe('Remito R-0001-12')
    expect(pendingTitle('FA 00002-00001390', 'cobranzas')).toBe(
      'FA 00002-00001390',
    )
    expect(pendingTitle(null, 'para_facturar')).toBe('Remito Sin número')
    expect(pendingTitle('', 'actualizacion')).toBe('N° Sin número')
    expect(pendingHref('id-1', 'seguimiento')).toBe('/cotizaciones/id-1')
    expect(pendingHref('id-1', 'actualizacion')).toBe('/cotizaciones/id-1')
    expect(pendingHref('id-1', 'falta_oc')).toBe('/presupuestos/id-1')
    expect(pendingHref('id-1', 'para_facturar')).toBe('/documentos/id-1')
    expect(pendingHref('id-1', 'cobranzas')).toBe('/documentos/id-1')
  })

  it('dice quién omitió y cuándo, con la fecha en hora argentina', () => {
    expect(dismissedByText('Thomas Cravero', '2026-12-15T13:20:00Z')).toBe(
      'Omitido por Thomas Cravero el 15/12/2026',
    )
    // 01:30 UTC del 16 todavía es el 15 en Argentina.
    expect(dismissedByText('Thomas', '2026-12-16T01:30:00+00:00')).toBe(
      'Omitido por Thomas el 15/12/2026',
    )
    expect(dismissedByText(null, '2026-12-15T13:20:00Z')).toBe(
      'Omitido el 15/12/2026',
    )
    expect(dismissedByText('  ', '2026-12-15T13:20:00Z')).toBe(
      'Omitido el 15/12/2026',
    )
  })

  it('distingue los remitos sin número por cliente y fecha en acciones y avisos', () => {
    const row = {
      numero: 'R-0001-12',
      cliente_razon_social: 'MAIOLO JULIO CESAR',
      fecha: '2026-12-01',
    }
    expect(pendingLabel(row, 'para_facturar')).toBe('Remito R-0001-12')
    expect(pendingLabel({ ...row, numero: '' }, 'para_facturar')).toBe(
      'Remito Sin número · MAIOLO JULIO CESAR · 01/12/2026',
    )
    expect(
      pendingLabel({ ...row, numero: null, fecha: null }, 'para_facturar'),
    ).toBe('Remito Sin número · MAIOLO JULIO CESAR')
    expect(pendingLabel({ ...row, numero: '112779' }, 'falta_oc')).toBe(
      'N° 112779',
    )
  })

  it('la confirmación y los avisos dicen de qué cola sale el pendiente y cuándo vuelve', () => {
    expect(dismissConfirmationDetail('falta_oc')).toBe(
      'Deja de verse en Falta OC para todo el personal. Si se carga una OC y después se anula, reaparece. Podés volver a mostrarlo desde «Omitidos».',
    )
    expect(dismissConfirmationDetail('seguimiento')).toContain(
      'Si se vuelve a enviar, reaparece.',
    )
    expect(dismissConfirmationDetail('actualizacion')).toMatch(
      /^Deja de verse en Actualización de tarifa .*fecha de la próxima actualización/,
    )
    for (const queue of DISMISSIBLE_QUEUES) {
      expect(dismissConfirmationDetail(queue)).not.toMatch(/equipo\b/)
      expect(DISMISSED_HINTS[queue]).not.toMatch(/equipo\b/)
    }
    expect(dismissedMessage('N° 112779', 'falta_oc', true)).toBe(
      'N° 112779 omitido de Falta OC',
    )
    expect(dismissedMessage('N° 112779', 'actualizacion', false)).toBe(
      'N° 112779 ya estaba omitido de Actualización de tarifa',
    )
    expect(restoredMessage('N° 112779', 'falta_oc', true)).toBe(
      'N° 112779 vuelve a Falta OC',
    )
    expect(restoredMessage('N° 112779', 'falta_oc', false)).toBe(
      'N° 112779 ya se estaba mostrando',
    )
  })

  it('una cola vacía con omitidos no dice que no hay pendientes', () => {
    const base = { queue: 'falta_oc' as const, complete: false }
    expect(emptyQueueText({ ...base, total: 0, dismissed: 0 })).toBe(
      QUEUES_HOME.falta_oc.empty,
    )
    expect(emptyQueueText({ ...base, total: 0, dismissed: 1 })).toBe(
      'No quedan pendientes a la vista en Falta OC: hay 1 omitido.',
    )
    expect(
      emptyQueueText({
        ...base,
        queue: 'para_facturar',
        total: 0,
        dismissed: 3,
      }),
    ).toBe('No quedan pendientes a la vista en Para facturar: hay 3 omitidos.')
    expect(
      emptyQueueText({ ...base, complete: true, total: 30, dismissed: 2 }),
    ).toBe('No hay más pendientes en esta página.')
  })
})
