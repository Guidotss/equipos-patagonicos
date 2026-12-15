import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addDays } from '@/lib/format/dates'
import {
  applyCashFixture,
  insertFinancialFixture,
  voidFinancialFixture,
} from '.././financial-fixtures'
import {
  limpiarFilesSubidos,
  removeFinancialFixtureDocuments,
  uploadFile,
} from '.././documents-helpers'
import {
  adminClient,
  anonClient,
  crearUser,
  removeUser,
  sql,
} from '.././helpers'
import { versionOf } from '.././quotes-helpers'

type TestUser = Awaited<ReturnType<typeof crearUser>>
type Queue = 'seguimiento' | 'falta_oc' | 'para_facturar' | 'actualizacion'

const marca = `omitir-${crypto.randomUUID()}`
const operatorName = `Operadora ${marca}`
let admin: TestUser
let operator: TestUser
let worker: TestUser
let inactive: TestUser
let clientId: string
let today: string

beforeAll(async () => {
  admin = await crearUser({ activo: true, rol: 'admin' })
  operator = await crearUser({ activo: true, rol: 'operador' })
  worker = await crearUser({ activo: true, rol: 'crane_operator' })
  inactive = await crearUser({ activo: false })
  await sql('update public.profiles set nombre = $1 where id = $2', [
    operatorName,
    operator.id,
  ])
  ;[{ id: clientId }] = await sql<{ id: string }>(
    `insert into public.clientes (razon_social, telefono, email, notas)
     values ($1, '299 555-0101', 'omitir@inicio.test', $1) returning id`,
    [`Cliente omisiones ${marca}`],
  )
  ;[{ today }] = await sql<{ today: string }>(
    `select (now() at time zone 'America/Argentina/Buenos_Aires')::date::text as today`,
  )
})

afterAll(async () => {
  try {
    if (clientId) {
      await sql(
        `delete from public.home_dismissals where item_id in (
           select id from public.cotizaciones where cliente_id = $1
           union all select id from public.documentos where cliente_id = $1)`,
        [clientId],
      )
      await sql('delete from public.facturas_historicas where lote = $1', [
        marca,
      ])
      await removeFinancialFixtureDocuments('cliente_id = $1', [clientId])
      await sql('delete from public.cotizaciones where cliente_id = $1', [
        clientId,
      ])
      await sql('delete from public.clientes where id = $1', [clientId])
    }
    await limpiarFilesSubidos()
  } finally {
    for (const user of [admin, operator, worker, inactive])
      if (user) await removeUser(user.id)
  }
})

async function quote(
  options: {
    hace?: number
    validity?: number
    aprobada?: boolean
    actualizacion?: number
  } = {},
) {
  const [row] = await sql<{ id: string; numero: string }>(
    `insert into public.cotizaciones
       (cliente_id, formato, asunto, notas, fecha, validez_dias, estado, fecha_aprobacion, presupuesto_estado,
        fecha_proxima_actualizacion)
     values ($1, 'jornada', $2, $2, $3, $4, $5, $6, $7, $8) returning id, numero::text`,
    [
      clientId,
      marca,
      addDays(today, -(options.hace ?? 0)),
      options.validity ?? 30,
      options.aprobada ? 'aprobada' : 'enviada',
      options.aprobada ? today : null,
      options.aprobada ? 'en_curso' : null,
      options.actualizacion === undefined
        ? null
        : addDays(today, options.actualizacion),
    ],
  )
  return row
}

async function envio(id: string, hace: number) {
  await sql(
    `insert into public.cotizacion_envios (cotizacion_id, pdf_path, enviada_at)
     values ($1, $2, ($3::date + time '12:00') at time zone 'America/Argentina/Buenos_Aires')`,
    [id, `${marca}/envio.pdf`, addDays(today, -hace)],
  )
}

async function document(
  tipo: 'factura' | 'orden_compra' | 'orden_pago' | 'remito',
  budgets: string[],
  monto = 1000,
) {
  const [row] = await insertFinancialFixture<{ id: string }>(
    `insert into public.documentos (cliente_id, tipo, numero, notas, monto, tipo_comprobante, fecha)
     values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [
      clientId,
      tipo,
      `${tipo}-${crypto.randomUUID()}`,
      marca,
      ['factura', 'orden_pago'].includes(tipo) ? monto : null,
      tipo === 'factura' ? 'FA' : null,
      addDays(today, -10),
    ],
    budgets,
  )
  for (const id of budgets)
    await sql('insert into public.documento_presupuestos values ($1, $2)', [
      row.id,
      id,
    ])
  return row.id
}

async function visibleIds(user: TestUser, cola: string) {
  const { data, error } = await user.client
    .from('v_inicio_colas')
    .select('id')
    .eq('cliente_id', clientId)
    .eq('cola', cola)
  if (error) throw error
  return data.map((row) => row.id)
}

async function dismissedItems(user: TestUser, queue: string) {
  const { data, error } = await user.client.rpc('home_dismissed_items', {
    p_queue: queue,
    p_limit: 50,
  })
  if (error) throw error
  return data.filter((row) => row.cliente_id === clientId)
}

async function summary(user: TestUser) {
  const { data, error } = await user.client.rpc('inicio_resumen')
  if (error) throw error
  return Object.fromEntries(data.map((row) => [row.cola, row]))
}

async function dismiss(
  user: TestUser,
  queue: string,
  itemId: string,
  reason?: string,
) {
  return user.client.rpc('dismiss_home_item', {
    p_queue: queue,
    p_item_id: itemId,
    ...(reason === undefined ? {} : { p_reason: reason }),
  })
}

async function restore(user: TestUser, queue: string, itemId: string) {
  return user.client.rpc('restore_home_item', {
    p_queue: queue,
    p_item_id: itemId,
  })
}

async function history(itemId: string) {
  return sql<{
    queue: string
    reference_date: string | null
    reason: string
    dismissed_by: string | null
    restored_by: string | null
    restored: boolean
  }>(
    `select queue, reference_date::text, reason, dismissed_by, restored_by, restored_at is not null as restored
     from public.home_dismissals where item_id = $1 order by dismissed_at, restored_at nulls last`,
    [itemId],
  )
}

describe('Inicio: omitir pendientes', () => {
  it('omite y vuelve a mostrar en cada una de las cuatro colas, para todo el personal y con historial', async () => {
    const followUp = await quote({ hace: 10 })
    await envio(followUp.id, 10)
    const budget = await quote({ aprobada: true, actualizacion: 10 })
    const deliveryNote = await document('remito', [budget.id])
    const items: [Queue, string][] = [
      ['seguimiento', followUp.id],
      ['falta_oc', budget.id],
      ['para_facturar', deliveryNote],
      ['actualizacion', budget.id],
    ]

    for (const [queue, itemId] of items) {
      expect(await visibleIds(admin, queue), queue).toContain(itemId)
      const before = await summary(admin)
      const reason = `  Ya no corresponde (${queue})  `

      const dismissed = await dismiss(operator, queue, itemId, reason)
      expect(dismissed.error, queue).toBeNull()
      expect(dismissed.data, queue).toBe(true)

      for (const user of [operator, admin])
        expect(await visibleIds(user, queue), queue).not.toContain(itemId)
      const after = await summary(admin)
      expect(after[queue].cantidad - before[queue].cantidad, queue).toBe(-1)
      expect(
        after[queue].dismissed_count - before[queue].dismissed_count,
        queue,
      ).toBe(1)
      const listed = (await dismissedItems(admin, queue)).find(
        (row) => row.id === itemId,
      )
      expect(listed, queue).toMatchObject({
        cola: queue,
        cliente_razon_social: `Cliente omisiones ${marca}`,
        reason: reason.trim(),
        dismissed_by: operator.id,
        dismissed_by_name: operatorName,
      })
      expect(Date.parse(listed!.dismissed_at), queue).not.toBeNaN()

      const restored = await restore(admin, queue, itemId)
      expect(restored.error, queue).toBeNull()
      expect(restored.data, queue).toBe(true)
      expect(await visibleIds(operator, queue), queue).toContain(itemId)
      expect(
        (await dismissedItems(admin, queue)).map((row) => row.id),
        queue,
      ).not.toContain(itemId)
      const again = await restore(admin, queue, itemId)
      expect(again.error, queue).toBeNull()
      expect(again.data, queue).toBe(false)
      const final = await summary(admin)
      expect(final[queue].cantidad, queue).toBe(before[queue].cantidad)
      expect(final[queue].dismissed_count, queue).toBe(
        before[queue].dismissed_count,
      )
    }

    // Omitir en una cola no oculta el mismo presupuesto en otra.
    expect((await dismiss(operator, 'falta_oc', budget.id)).data).toBe(true)
    expect(await visibleIds(admin, 'actualizacion')).toContain(budget.id)
    expect((await restore(operator, 'falta_oc', budget.id)).data).toBe(true)

    expect(
      (await history(budget.id)).filter((row) => row.queue === 'falta_oc'),
    ).toEqual([
      expect.objectContaining({
        reason: 'Ya no corresponde (falta_oc)',
        dismissed_by: operator.id,
        restored_by: admin.id,
        restored: true,
        reference_date: today,
      }),
      expect.objectContaining({
        reason: '',
        dismissed_by: operator.id,
        restored_by: operator.id,
        restored: true,
      }),
    ])
    expect(await history(deliveryNote)).toEqual([
      expect.objectContaining({ reference_date: null, restored: true }),
    ])
  })

  it('la base rechaza omitir cobranzas y valida cola, pendiente y motivo', async () => {
    const budget = await quote({ aprobada: true })
    const invoice = await document('factura', [budget.id], 1500)
    expect(await visibleIds(operator, 'cobranzas')).toContain(invoice)

    for (const result of [
      await dismiss(admin, 'cobranzas', invoice, 'No me importa'),
      await restore(admin, 'cobranzas', invoice),
    ]) {
      expect(result.error?.code).toBe('P0001')
      expect(result.error?.message).toContain(
        'Las cobranzas no se pueden omitir',
      )
    }
    expect(await visibleIds(operator, 'cobranzas')).toContain(invoice)
    await expect(
      sql(
        `insert into public.home_dismissals (queue, item_id, dismissed_by) values ('cobranzas', $1, $2)`,
        [invoice, admin.id],
      ),
    ).rejects.toMatchObject({ code: '23514' })

    for (const queue of ['inventada', null]) {
      const result = await admin.client.rpc('dismiss_home_item', {
        p_queue: queue as string,
        p_item_id: budget.id,
      })
      expect(result.error?.code).toBe('P0001')
      expect(result.error?.message).toBe('Cola inválida')
    }
    const missing = await dismiss(admin, 'falta_oc', crypto.randomUUID())
    expect(missing.error?.code).toBe('P0001')
    expect(missing.error?.message).toContain('ya no figura en la cola')
    const wrongQueue = await dismiss(admin, 'para_facturar', budget.id)
    expect(wrongQueue.error?.code).toBe('P0001')

    const tooLong = await dismiss(admin, 'falta_oc', budget.id, 'x'.repeat(501))
    expect(tooLong.error?.code).toBe('P0001')
    expect(tooLong.error?.message).toContain('500 caracteres')
    expect(await history(budget.id)).toEqual([])
    const longest = await dismiss(admin, 'falta_oc', budget.id, 'x'.repeat(500))
    expect(longest.data).toBe(true)
    expect((await history(budget.id))[0].reason).toHaveLength(500)

    const list = await admin.client.rpc('home_dismissed_items', {
      p_queue: 'inventada',
    })
    expect(list.error?.code).toBe('22023')
    const collections = await admin.client.rpc('home_dismissed_items', {
      p_queue: 'cobranzas',
    })
    expect(collections.error).toBeNull()
    expect(collections.data).toEqual([])
  })

  it('nadie escribe la tabla directo; el gruista, el inactivo y anon no leen ni omiten', async () => {
    const budget = await quote({ aprobada: true })
    expect(
      (await dismiss(operator, 'falta_oc', budget.id, 'Sin OC')).data,
    ).toBe(true)
    const [row] = await sql<{ id: string }>(
      'select id from public.home_dismissals where item_id = $1',
      [budget.id],
    )

    for (const user of [admin, operator]) {
      const read = await user.client
        .from('home_dismissals')
        .select('id, dismissed_by')
        .eq('item_id', budget.id)
      expect(read.error).toBeNull()
      expect(read.data).toEqual([{ id: row.id, dismissed_by: operator.id }])
      expect(
        (
          await user.client
            .from('home_dismissals')
            .insert({ queue: 'falta_oc', item_id: crypto.randomUUID() })
        ).error?.code,
      ).toBe('42501')
      expect(
        (
          await user.client
            .from('home_dismissals')
            .update({ restored_at: new Date().toISOString() })
            .eq('id', row.id)
        ).error?.code,
      ).toBe('42501')
      expect(
        (await user.client.from('home_dismissals').delete().eq('id', row.id))
          .error?.code,
      ).toBe('42501')
    }

    for (const user of [worker, inactive]) {
      expect((await dismiss(user, 'falta_oc', budget.id)).error?.code).toBe(
        '42501',
      )
      expect((await restore(user, 'falta_oc', budget.id)).error?.code).toBe(
        '42501',
      )
      const read = await user.client.from('home_dismissals').select('id')
      expect(read.error).toBeNull()
      expect(read.data).toEqual([])
      const list = await user.client.rpc('home_dismissed_items', {
        p_queue: 'falta_oc',
      })
      expect(list.error).toBeNull()
      expect(list.data).toEqual([])
      const resumen = await user.client.rpc('inicio_resumen')
      expect(resumen.error).toBeNull()
      expect(
        resumen.data?.every(
          (f) => f.cantidad === 0 && f.importe === 0 && f.dismissed_count === 0,
        ),
      ).toBe(true)
    }
    expect(await history(budget.id)).toEqual([
      expect.objectContaining({ restored: false, dismissed_by: operator.id }),
    ])

    // La secret key (service_role) sigue leyendo las colas, como antes de esta migración.
    const service = adminClient()
    const serviceQueue = await service
      .from('v_inicio_colas')
      .select('id')
      .eq('cliente_id', clientId)
      .eq('cola', 'falta_oc')
    expect(serviceQueue.error).toBeNull()
    expect(serviceQueue.data?.map((item) => item.id)).not.toContain(budget.id)
    for (const result of [
      await service.rpc('inicio_resumen'),
      await service.rpc('inicio_pendientes', { p_cola: 'falta_oc' }),
      await service.rpc('home_dismissed_items', { p_queue: 'falta_oc' }),
    ])
      expect(result.error).toBeNull()
    expect(
      (
        await service.rpc('home_dismissed_items', {
          p_queue: 'falta_oc',
          p_limit: 50,
        })
      ).data?.map((item) => item.id),
    ).toContain(budget.id)

    const anon = anonClient()
    expect(
      (
        await anon.rpc('dismiss_home_item', {
          p_queue: 'falta_oc',
          p_item_id: budget.id,
        })
      ).error,
    ).not.toBeNull()
    expect(
      (await anon.rpc('home_dismissed_items', { p_queue: 'falta_oc' })).error,
    ).not.toBeNull()
    expect(
      (await anon.from('home_dismissals').select('id')).error,
    ).not.toBeNull()
  })

  it('una doble omisión conserva la primera, aun en simultáneo', async () => {
    const budget = await quote({ aprobada: true, actualizacion: 5 })
    expect(
      (await dismiss(operator, 'falta_oc', budget.id, 'Primero')).data,
    ).toBe(true)
    const second = await dismiss(admin, 'falta_oc', budget.id, 'Segundo')
    expect(second.error).toBeNull()
    expect(second.data).toBe(false)
    expect(await history(budget.id)).toEqual([
      expect.objectContaining({
        reason: 'Primero',
        dismissed_by: operator.id,
        restored: false,
      }),
    ])

    const results = await Promise.all([
      dismiss(operator, 'actualizacion', budget.id, 'Uno'),
      dismiss(admin, 'actualizacion', budget.id, 'Otro'),
    ])
    expect(results.map((result) => result.error)).toEqual([null, null])
    expect(results.map((result) => result.data).sort()).toEqual([false, true])
    expect(
      (await history(budget.id)).filter((row) => row.queue === 'actualizacion'),
    ).toHaveLength(1)
  })

  it('reaparece cuando cambia la fecha de referencia y, si no cambia, sigue oculto', async () => {
    // Seguimiento: un reenvío cambia la fecha del último envío.
    const followUp = await quote({ hace: 20, validity: 30 })
    await envio(followUp.id, 10)
    const before = (await summary(admin)).seguimiento
    expect((await dismiss(admin, 'seguimiento', followUp.id)).data).toBe(true)
    expect(await visibleIds(admin, 'seguimiento')).not.toContain(followUp.id)
    expect((await summary(admin)).seguimiento).toMatchObject({
      cantidad: before.cantidad - 1,
      dismissed_count: before.dismissed_count + 1,
    })
    await envio(followUp.id, 6)
    expect(await visibleIds(admin, 'seguimiento')).toContain(followUp.id)
    expect(
      (await dismissedItems(admin, 'seguimiento')).map((row) => row.id),
    ).not.toContain(followUp.id)
    // La omisión vencida sigue guardada pero ya no se cuenta.
    expect((await summary(admin)).seguimiento).toMatchObject({
      cantidad: before.cantidad,
      dismissed_count: before.dismissed_count,
    })
    expect((await dismiss(operator, 'seguimiento', followUp.id)).data).toBe(
      true,
    )
    expect(await visibleIds(admin, 'seguimiento')).not.toContain(followUp.id)
    expect(await history(followUp.id)).toEqual([
      expect.objectContaining({
        reference_date: addDays(today, -10),
        dismissed_by: admin.id,
        restored_by: null,
        restored: true,
      }),
      expect.objectContaining({
        reference_date: addDays(today, -6),
        dismissed_by: operator.id,
        restored: false,
      }),
    ])

    // Actualización de tarifa: una nueva fecha de actualización la vuelve a mostrar.
    const budget = await quote({ aprobada: true, actualizacion: 10 })
    expect((await dismiss(admin, 'actualizacion', budget.id)).data).toBe(true)
    expect(await visibleIds(admin, 'actualizacion')).not.toContain(budget.id)
    const updated = await admin.client.rpc(
      'actualizar_seguimiento_cotizacion',
      {
        p_id: budget.id,
        p_updated_at: await versionOf(admin.client, budget.id),
        p_notas: marca,
        p_fecha: addDays(today, 20),
      },
    )
    expect(updated.error).toBeNull()
    expect(await visibleIds(admin, 'actualizacion')).toContain(budget.id)

    // Para facturar: corregir el período del remito lo vuelve a mostrar.
    const deliveryNote = await document('remito', [budget.id])
    expect((await dismiss(admin, 'para_facturar', deliveryNote)).data).toBe(
      true,
    )
    expect(await visibleIds(admin, 'para_facturar')).not.toContain(deliveryNote)
    await sql(
      'update public.documentos set periodo_desde = $1, periodo_hasta = $1 where id = $2',
      [addDays(today, -3), deliveryNote],
    )
    expect(await visibleIds(admin, 'para_facturar')).toContain(deliveryNote)
  })

  it('si el pendiente se resuelve después de omitirlo y vuelve a la cola, reaparece', async () => {
    // Para facturar: se factura el remito omitido y después se anula la factura.
    const budget = await quote({ aprobada: true })
    const deliveryNote = await document('remito', [budget.id])
    const before = (await summary(admin)).para_facturar
    expect(
      (await dismiss(operator, 'para_facturar', deliveryNote, 'No se factura'))
        .data,
    ).toBe(true)
    const invoice = await document('factura', [budget.id], 1000)
    await sql('update public.documentos set factura_id = $1 where id = $2', [
      invoice,
      deliveryNote,
    ])
    expect(await visibleIds(admin, 'para_facturar')).not.toContain(deliveryNote)
    expect(
      (await dismissedItems(admin, 'para_facturar')).map((row) => row.id),
    ).not.toContain(deliveryNote)
    const voided = await voidFinancialFixture(
      admin.client,
      'anular_documento',
      {
        p_id: invoice,
      },
    )
    expect(voided.error).toBeNull()
    expect(await visibleIds(operator, 'para_facturar')).toContain(deliveryNote)
    expect(
      (await dismissedItems(admin, 'para_facturar')).map((row) => row.id),
    ).not.toContain(deliveryNote)
    expect((await summary(admin)).para_facturar).toMatchObject({
      cantidad: before.cantidad,
      dismissed_count: before.dismissed_count,
    })

    // Omitido con la factura ya anulada, sigue oculto. Si la factura se restaura y se vuelve a anular, reaparece.
    expect((await dismiss(admin, 'para_facturar', deliveryNote)).data).toBe(
      true,
    )
    expect(await visibleIds(admin, 'para_facturar')).not.toContain(deliveryNote)
    expect(
      (await history(deliveryNote)).map(
        ({ dismissed_by, restored_by, restored }) => ({
          dismissed_by,
          restored_by,
          restored,
        }),
      ),
    ).toEqual([
      { dismissed_by: operator.id, restored_by: null, restored: true },
      { dismissed_by: admin.id, restored_by: null, restored: false },
    ])
    for (const action of ['restaurar_documento', 'anular_documento'] as const)
      expect(
        (await voidFinancialFixture(admin.client, action, { p_id: invoice }))
          .error,
        action,
      ).toBeNull()
    expect(await visibleIds(admin, 'para_facturar')).toContain(deliveryNote)

    // Falta OC: una OC anulada antes de omitir no cambia nada; una cargada después y anulada lo trae de vuelta.
    const withoutOrder = await quote({ aprobada: true })
    const earlyOrder = await document('orden_compra', [withoutOrder.id])
    expect(
      (await admin.client.rpc('anular_documento', { p_id: earlyOrder })).error,
    ).toBeNull()
    expect((await dismiss(admin, 'falta_oc', withoutOrder.id)).data).toBe(true)
    expect(await visibleIds(admin, 'falta_oc')).not.toContain(withoutOrder.id)
    const order = await document('orden_compra', [withoutOrder.id])
    expect(
      (await dismissedItems(admin, 'falta_oc')).map((row) => row.id),
    ).not.toContain(withoutOrder.id)
    expect(
      (await admin.client.rpc('anular_documento', { p_id: order })).error,
    ).toBeNull()
    expect(await visibleIds(admin, 'falta_oc')).toContain(withoutOrder.id)
    expect(
      (await dismissedItems(admin, 'falta_oc')).map((row) => row.id),
    ).not.toContain(withoutOrder.id)
  })

  it('pagina los omitidos del más reciente al más viejo y «Ver todos» no cuenta los omitidos', async () => {
    // Más de 50 omitidos con la misma fecha, para el tope y el desempate por id.
    const capReason = `${marca}-tope`
    await sql(
      `with nuevas as (
         insert into public.cotizaciones
           (cliente_id, formato, asunto, notas, fecha, validez_dias, estado, fecha_aprobacion, presupuesto_estado)
         select $1, 'jornada', $2, $2, $3, 30, 'aprobada', $3, 'en_curso' from generate_series(1, 51)
         returning id, fecha_aprobacion)
       insert into public.home_dismissals (queue, item_id, reference_date, reason, dismissed_by)
       select 'falta_oc', id, fecha_aprobacion, $2, $4 from nuevas`,
      [clientId, capReason, today, operator.id],
    )
    // Los tres más recientes van primero, del último omitido al primero.
    const budgets = [
      await quote({ aprobada: true }),
      await quote({ aprobada: true }),
      await quote({ aprobada: true }),
    ]
    for (const budget of budgets)
      expect((await dismiss(operator, 'falta_oc', budget.id)).data).toBe(true)
    const page = async (limit: number | null, offset: number | null) => {
      const { data, error } = await admin.client.rpc('home_dismissed_items', {
        p_queue: 'falta_oc',
        p_limit: limit as number,
        p_offset: offset as number,
      })
      if (error) throw error
      return data
    }

    const first = await page(50, 0)
    expect(first).toHaveLength(50)
    expect(
      first
        .filter((row) => budgets.some((budget) => budget.id === row.id))
        .map((row) => row.id),
    ).toEqual(budgets.map((budget) => budget.id).reverse())
    const all = [...first]
    for (let offset = 50; ; offset += 50) {
      const next = await page(50, offset)
      all.push(...next)
      if (next.length < 50) break
    }
    expect(all.length).toBeGreaterThanOrEqual(54)
    for (let index = 1; index < all.length; index++) {
      const [previous, current] = [all[index - 1], all[index]]
      if (previous.dismissed_at === current.dismissed_at)
        expect(previous.dismissal_id < current.dismissal_id).toBe(true)
      else
        expect(Date.parse(previous.dismissed_at)).toBeGreaterThanOrEqual(
          Date.parse(current.dismissed_at),
        )
    }
    expect(await page(1000, 0)).toEqual(first)
    expect(await page(null, 0)).toEqual(first.slice(0, 25))
    expect(await page(2, 0)).toEqual(first.slice(0, 2))
    expect(await page(2, 2)).toEqual(first.slice(2, 4))
    expect(await page(2, -5)).toEqual(first.slice(0, 2))
    expect(await page(2, null)).toEqual(first.slice(0, 2))
    expect(await page(0, 0)).toEqual(first.slice(0, 1))

    // «Ver todos» recorre solo lo que está a la vista: la cantidad coincide con el resumen.
    const visible: string[] = []
    for (let offset = 0; ; offset += 50) {
      const { data, error } = await admin.client.rpc('inicio_pendientes', {
        p_cola: 'falta_oc',
        p_limite: 50,
        p_desde: offset,
      })
      if (error) throw error
      visible.push(...data.map((row) => row.id!))
      if (data.length < 50) break
    }
    const resumen = (await summary(admin)).falta_oc
    expect(visible).toHaveLength(resumen.cantidad)
    expect(new Set(visible).size).toBe(visible.length)
    expect(resumen.dismissed_count).toBe(all.length)
    for (const row of all) expect(visible).not.toContain(row.id)

    await sql('delete from public.home_dismissals where reason = $1', [
      capReason,
    ])
  })

  it('Falta OC usa el estado de la ficha y Actualización de tarifa, el estado guardado', async () => {
    const archivo = await uploadFile(
      admin.client,
      clientId,
      'Factura histórica.pdf',
    )
    const imported = await adminClient().rpc('importar_factura_historica', {
      p_datos: {
        cliente_id: clientId,
        emisor_cuit: '30712345678',
        numero: `00007-${String(Math.floor(Math.random() * 100_000_000)).padStart(8, '0')}`,
        fecha: '2024-06-20',
        fecha_vencimiento: '2024-07-20',
        neto: 1000,
        iva: 210,
        otros_tributos: 0,
        monto: 1210,
        periodo_desde: '2024-06-01',
        periodo_hasta: '2024-06-15',
        items: [
          {
            descripcion: 'Servicio histórico sintético',
            cantidad: 2,
            precio_unitario: 500,
            unidad: 'HORA',
          },
        ],
        archivo,
        sha256: 'b'.repeat(64),
        lote: marca,
        confirmacion_cobro: 'El usuario confirmó que el total fue cobrado',
        fuente: {
          comprobante: 'FA',
          moneda: 'ARS',
          evidencia: { texto: 'Datos sintéticos de prueba' },
        },
      },
    })
    expect(imported.error).toBeNull()
    const historical = (imported.data as { presupuesto_id: string })
      .presupuesto_id
    await sql(
      'update public.cotizaciones set fecha_proxima_actualizacion = $1 where id = $2',
      [addDays(today, 5), historical],
    )
    const reopened = await operator.client.rpc('cambiar_estado_presupuesto', {
      p_id: historical,
      p_estado: 'en_curso',
    })
    expect(reopened.error).toBeNull()
    const sheet = await operator.client
      .from('v_presupuestos')
      .select('presupuesto_estado, paid_in_full, display_status')
      .eq('id', historical)
      .single()
    expect(sheet.data).toEqual({
      presupuesto_estado: 'en_curso',
      paid_in_full: true,
      display_status: 'finalizado',
    })

    // Al día: su remito está facturado y la factura cobrada con una orden de pago, y la actualización está vencida. La
    // ficha lo muestra finalizado hasta el próximo remito.
    const paid = await quote({ aprobada: true, actualizacion: -5 })
    const invoice = await document('factura', [paid.id], 1000)
    const billedNote = await document('remito', [paid.id])
    await sql('update public.documentos set factura_id = $1 where id = $2', [
      invoice,
      billedNote,
    ])
    const payment = await document('orden_pago', [paid.id], 1000)
    await applyCashFixture(payment, invoice, 1000)

    const pending = await quote({ aprobada: true, actualizacion: 5 })

    // Falta OC sigue a la ficha: ni el histórico reabierto ni el contrato al día esperan una OC.
    const missingOrder = await visibleIds(operator, 'falta_oc')
    expect(missingOrder).not.toContain(historical)
    expect(missingOrder).not.toContain(paid.id)
    expect(missingOrder).toContain(pending.id)
    expect((await dismiss(operator, 'falta_oc', historical)).error?.code).toBe(
      'P0001',
    )
    expect(await visibleIds(operator, 'cobranzas')).not.toContain(invoice)

    // Actualización de tarifa sigue al estado guardado: el contrato al día pide su ajuste vencido igual. El histórico
    // reabierto también aparece y se saca con «Omitir».
    const tariffUpdate = await visibleIds(operator, 'actualizacion')
    expect(tariffUpdate).toContain(paid.id)
    expect(tariffUpdate).toContain(pending.id)
    expect(tariffUpdate).toContain(historical)
    expect((await dismiss(operator, 'actualizacion', historical)).data).toBe(
      true,
    )
    expect(await visibleIds(operator, 'actualizacion')).not.toContain(
      historical,
    )

    // Un remito nuevo sin facturar lo deja otra vez en curso en la ficha: vuelve a esperar la OC.
    const nextNote = await document('remito', [paid.id])
    expect(await visibleIds(operator, 'actualizacion')).toContain(paid.id)
    expect(await visibleIds(operator, 'falta_oc')).toContain(paid.id)
    expect(await visibleIds(operator, 'para_facturar')).toContain(nextNote)
  })
})
