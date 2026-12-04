import { requireStaff } from '@/lib/auth'
import { BarCrumbs } from '@/components/app-shell/header'
import { FormSpecial } from '@/components/quotes/specials/form-special'
import { todayArgentina } from '@/lib/format/dates'

export default async function ExistingInvoicePage() {
  await requireStaff()
  return (
    <>
      <BarCrumbs
        crumbs={[
          { texto: 'Cotizaciones', href: '/cotizaciones' },
          { texto: 'Cargar existente', href: '/cotizaciones/cargar' },
          { texto: 'Factura sin cotización' },
        ]}
      />
      <FormSpecial
        origen="directa"
        today={todayArgentina()}
        nextStep="invoice"
      />
    </>
  )
}
