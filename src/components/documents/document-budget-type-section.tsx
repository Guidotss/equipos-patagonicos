import { Card } from '@/components/form/card'
import { Field } from '@/components/form/field'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import type { OptionBudget } from '@/lib/documents/screens'

import { DOCUMENT_TYPE_HELP } from './document-form-model'
import type { DocumentFormProps } from './document-form.types'
import { DocumentTypeChips, SavedDocumentType } from './document-type-field'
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
  context,
  finance,
  deliveryNotes,
}: Pick<DocumentFormProps, 'document'> & {
  quote: DocumentFormProps['quote']
  visibleOptions: OptionBudget[]
} & Pick<
    DocumentFormState,
    | 'errors'
    | 'selectedBudgetIds'
    | 'chooseBudget'
    | 'values'
    | 'changeField'
    | 'context'
    | 'finance'
    | 'deliveryNotes'
  >) {
  // Guardado, el tipo es un dato: cambiarlo pide confirmación (DOC-4). El presupuesto se edita más abajo.
  if (document)
    return (
      <Card
        titulo="Tipo de documento"
        descripcion="Define qué datos lleva el documento."
      >
        <SavedDocumentType
          document={document}
          values={values}
          changeField={changeField}
          context={context}
          finance={finance}
          deliveryNotes={deliveryNotes}
          selectedBudgetIds={selectedBudgetIds}
          error={errors['datos.tipo']}
        />
      </Card>
    )
  return (
    <Card
      titulo="Presupuesto y tipo"
      descripcion="Seleccioná el presupuesto y el tipo de documento que vas a registrar."
    >
      <div className="flex flex-col gap-4">
        {!quote ? (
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
          <DocumentTypeChips
            id="tipo-documento"
            value={values.tipo}
            onValueChange={(type) => changeField('tipo', type)}
            className="grid-cols-2 sm:grid-cols-4"
            disabled={Boolean(quote)}
            label="Tipo de documento"
          />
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
