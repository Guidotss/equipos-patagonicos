import { Card } from '@/components/form/card'
import { Field } from '@/components/form/field'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { DOCUMENT_TYPES } from '@/lib/documents/schemas'
import type { OptionBudget } from '@/lib/documents/screens'
import { FileText } from 'lucide-react'

import { DOCUMENT_TYPE_HELP } from './document-form-model'
import type { DocumentFormProps } from './document-form.types'
import type { DocumentFormState } from './use-document-form'

export function DocumentBudgetTypeSection({
  document,
  quote,
  errors,
  selectedBudgetIds,
  chooseBudget,
  values,
  changeField,
  visibleOptions,
}: Pick<DocumentFormProps, 'document'> & {
  quote: DocumentFormProps['quote']
  visibleOptions: OptionBudget[]
} & Pick<
    DocumentFormState,
    'errors' | 'selectedBudgetIds' | 'chooseBudget' | 'values' | 'changeField'
  >) {
  return (
    <Card
      titulo="Presupuesto y tipo"
      descripcion="Seleccioná el presupuesto y el tipo de documento que vas a registrar."
    >
      <div className="flex flex-col gap-4">
        {!document && !quote ? (
          <div className="flex flex-col gap-3">
            <Field id="presupuesto" label="Presupuesto" error={errors.budgets}>
              <NativeSelect
                id="presupuesto"
                className="w-full"
                value={selectedBudgetIds[0] ?? ''}
                onChange={(event) => void chooseBudget(event.target.value)}
                required
              >
                <NativeSelectOption value="">
                  Elegí un presupuesto
                </NativeSelectOption>
                {visibleOptions.map((item) => (
                  <NativeSelectOption key={item.id} value={item.id}>
                    {item.numero} · {item.cliente_razon_social} · {item.asunto}
                    {item.presupuesto_estado === 'finalizado'
                      ? ' · Finalizado'
                      : ''}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            {visibleOptions.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No hay presupuestos disponibles para cargar documentos.
              </p>
            ) : null}
          </div>
        ) : null}
        <Field
          id="tipo-documento"
          label="Tipo de documento"
          error={errors['datos.tipo']}
          help={values.tipo ? undefined : DOCUMENT_TYPE_HELP}
        >
          <ToggleGroup
            id="tipo-documento"
            type="single"
            value={values.tipo}
            onValueChange={(value) => {
              if (value) changeField('tipo', value)
            }}
            variant="outline"
            className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4"
            disabled={Boolean(quote)}
            aria-label="Tipo de documento"
          >
            {Object.entries(DOCUMENT_TYPES).map(([value, label]) => (
              <ToggleGroupItem
                key={value}
                value={value}
                className="h-17 flex-col gap-1 text-xs"
              >
                <FileText aria-hidden />
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>
      </div>
    </Card>
  )
}

/**
 * Encabezado del alta cuando la entrada ya definió presupuesto y tipo: reemplaza a «Presupuesto y tipo» en la hoja.
 * «Cambiar» la vuelve a mostrar; sin `onChange` (la OC de una cotización) no hay nada que cambiar.
 */
export function DocumentEntryHeader({
  title,
  client,
  help,
  onChange,
}: {
  title: string
  client?: string | null
  help?: string | null
  onChange?: () => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
      <div className="min-w-0">
        <h2 className="text-base leading-6 font-semibold tracking-tight [overflow-wrap:anywhere]">
          {title}
        </h2>
        {client ? (
          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
            {client}
          </p>
        ) : null}
      </div>
      {onChange ? (
        <Button type="button" variant="ghost" size="sm" onClick={onChange}>
          Cambiar
          <span className="sr-only"> presupuesto o tipo de documento</span>
        </Button>
      ) : null}
      {help ? (
        <p className="w-full text-sm text-muted-foreground">{help}</p>
      ) : null}
    </div>
  )
}
