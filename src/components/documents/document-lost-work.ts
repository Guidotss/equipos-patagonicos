const DOCUMENT_NAMES: Record<
  string,
  { name: string; of: string; noun: string }
> = {
  orden_compra: {
    name: 'la orden de compra',
    of: 'de la orden de compra',
    noun: 'orden de compra',
  },
  remito: { name: 'el remito', of: 'del remito', noun: 'remito' },
  factura: { name: 'la factura', of: 'de la factura', noun: 'factura' },
  orden_pago: {
    name: 'la orden de pago',
    of: 'de la orden de pago',
    noun: 'orden de pago',
  },
}

const UNKNOWN = { name: 'el documento', of: 'del documento', noun: 'documento' }

function count(amount: number, singular: string, plural: string) {
  return amount ? `${amount} ${amount === 1 ? singular : plural}` : ''
}

/**
 * Qué se pierde al salir sin guardar un documento, para «¿Salir sin guardar?»: «la orden de pago a medio cargar, con
 * 2 medios de pago y 1 archivo subido» en un alta, «los cambios de la factura» en uno guardado. En uno guardado se
 * nombra lo guardado (`savedType`): si se le cambió el tipo sin guardar, «los cambios de la factura (incluido el
 * cambio a remito)». Los medios y archivos que se cuentan son los nuevos: los archivos ya subidos a Storage quedan sin
 * documento si se sale.
 */
export function documentLostWork({
  type,
  savedType,
  saved,
  newInstruments,
  newFiles,
}: {
  type: string
  /** El tipo guardado, en un documento que ya existe. */
  savedType?: string
  saved: boolean
  newInstruments: number
  newFiles: number
}) {
  const named = saved && savedType ? savedType : type
  const document = DOCUMENT_NAMES[named] ?? UNKNOWN
  const typeChange =
    saved && savedType && type !== savedType && DOCUMENT_NAMES[type]
      ? ` (incluido el cambio a ${DOCUMENT_NAMES[type].noun})`
      : ''
  const base = saved
    ? `los cambios ${document.of}${typeChange}`
    : `${document.name} a medio cargar`
  const extras = [
    count(newInstruments, 'medio de pago', 'medios de pago'),
    count(newFiles, 'archivo subido', 'archivos subidos'),
  ].filter(Boolean)
  return extras.length ? `${base}, con ${extras.join(' y ')}` : base
}
