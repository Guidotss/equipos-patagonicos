import { requireStaff } from '@/lib/auth'
import { BarCrumbs } from '@/components/app-shell/header'
import { FormSpecial } from '@/components/quotes/specials/form-special'
import { todayArgentina } from '@/lib/format/dates'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
export default async function CargarQuotePage() {
  await requireStaff()
  return (
    <>
      <BarCrumbs
        crumbs={[
          { texto: 'Cotizaciones', href: '/cotizaciones' },
          { texto: 'Cargar existente' },
        ]}
      />
      <div className="mx-auto flex w-full max-w-6xl justify-end px-4 pt-4">
        <Button asChild variant="outline">
          <Link href="/cotizaciones/cargar/factura">
            Cargar factura sin cotización
          </Link>
        </Button>
      </div>
      <FormSpecial origen="importada" today={todayArgentina()} />
    </>
  )
}
