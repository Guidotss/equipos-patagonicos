import { expect, test } from '@playwright/test'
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
