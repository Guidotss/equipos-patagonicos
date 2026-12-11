import { expect, test } from '@playwright/test'
import { withBase } from './database'
import { iniciarSession } from './helpers'

test('muestra el skeleton al abrir un formulario mientras carga la vista', async ({
  page,
}) => {
  await iniciarSession(page)
  await page.goto('/clientes')

  await page.route('**/clientes/nuevo?*', async (route) => {
    if (route.request().headers().rsc) {
      await new Promise((resolve) => setTimeout(resolve, 1800))
    }
    await route.continue()
  })

  await page
    .getByRole('link', { name: 'Nuevo cliente' })
    .click({ noWaitAfter: true })
  await expect(
    page.getByRole('status', { name: 'Cargando vista' }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Nuevo cliente' }),
  ).toBeVisible()
})

test('muestra el skeleton al abrir una cotización desde su fila', async ({
  page,
}) => {
  const clientName = `Cliente navegación ${crypto.randomUUID()}`
  const { clientId, quoteId, quoteNumber } = await withBase(async (db) => {
    const client = await db.query<{ id: string }>(
      'insert into public.clientes (razon_social) values ($1) returning id',
      [clientName],
    )
    const quote = await db.query<{ id: string; numero: number }>(
      `insert into public.cotizaciones (cliente_id, origen, formato, asunto)
       values ($1, 'directa', 'jornada', 'Prueba de navegación')
       returning id, numero`,
      [client.rows[0].id],
    )
    return {
      clientId: client.rows[0].id,
      quoteId: quote.rows[0].id,
      quoteNumber: quote.rows[0].numero,
    }
  })

  try {
    await iniciarSession(page)
    await page.route(`**/cotizaciones/${quoteId}*`, async (route) => {
      if (route.request().headers().rsc) {
        await new Promise((resolve) => setTimeout(resolve, 1800))
      }
      await route.continue()
    })
    await page.goto(`/cotizaciones?q=${quoteNumber}`)

    await page
      .getByRole('row')
      .filter({ hasText: clientName })
      .getByText(clientName)
      .click({ noWaitAfter: true })
    await expect(
      page.getByRole('status', { name: 'Cargando vista' }),
    ).toBeVisible()
    await expect(page).toHaveURL(`/cotizaciones/${quoteId}`)
    await expect(page.getByText('Prueba de navegación')).toBeVisible()
  } finally {
    await withBase(async (db) => {
      await db.query('delete from public.cotizaciones where id = $1', [quoteId])
      await db.query('delete from public.clientes where id = $1', [clientId])
    })
  }
})
