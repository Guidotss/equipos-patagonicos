import { useState } from 'react'
import { Card } from '@/components/form/card'
import { Field } from '@/components/form/field'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { AMBIGUOUS_EQUIPMENT_MESSAGE } from '@/lib/documents/equipment'
import { getDocumentTextLimits, INVOICE_TYPES } from '@/lib/documents/schemas'
import {
  centsToDecimal,
  formatFinancialAmount,
  parseAmountCents,
} from '@/lib/finance/amounts'

import {
  CREDIT_NOTE_NOTICE,
  isCreditNote,
  type DocumentFormValues,
} from './document-form-model'
import type { DocumentFormState } from './use-document-form'

export function DocumentDetailsSection({
  values,
  changeField,
  errors,
  equipment,
  equipmentLabel,
  duplicate,
}: Pick<
  DocumentFormState,
  'values' | 'changeField' | 'errors' | 'equipment' | 'equipmentLabel'
> & { duplicate: string | boolean }) {
  const [editingAmount, setEditingAmount] = useState(false)
  const amountCents = editingAmount ? null : parseAmountCents(values.monto)
  const displayedAmount =
    amountCents === null
      ? values.monto
      : formatFinancialAmount(centsToDecimal(amountCents))
  const creditNote = isCreditNote(values)
  const textLimits = getDocumentTextLimits(values.tipo)
  // maxlength cuenta UTF-16: dos unidades por punto de código evitan recortar caracteres suplementarios.
  const inputLengthMultiplier = values.tipo === 'remito' ? 2 : 1

  function field(
    name: keyof DocumentFormValues,
    label: string,
    inputType = 'text',
    required = false,
  ) {
    return (
      <Field id={name} label={label} error={errors[`datos.${name}`]}>
        <Input
          id={name}
          value={name === 'monto' ? displayedAmount : values[name]}
          onChange={(event) => {
            // Mantener el texto al tomar el foco para no perder la selección ni mover el cursor.
            if (name === 'monto') setEditingAmount(true)
            changeField(name, event.target.value)
          }}
          onBlur={name === 'monto' ? () => setEditingAmount(false) : undefined}
          type={inputType}
          required={required}
          maxLength={
            name === 'numero'
              ? textLimits.number * inputLengthMultiplier
              : name === 'numero_oc_ref'
                ? 50
                : undefined
          }
          inputMode={name === 'monto' ? 'decimal' : undefined}
          aria-invalid={Boolean(errors[`datos.${name}`])}
        />
      </Field>
    )
  }
  return (
    <Card titulo="Datos del documento">
      <div className="grid gap-4 sm:grid-cols-2">
        {field('numero', 'Número (opcional)')}
        {field('fecha', 'Fecha (opcional)', 'date')}
        {duplicate ? (
          <Alert className="sm:col-span-2">
            <AlertDescription>
              Ya hay un documento del mismo tipo con este número. Revisalo antes
              de guardar.
            </AlertDescription>
          </Alert>
        ) : null}
        {field(
          'monto',
          values.tipo === 'factura'
            ? 'Monto total con IVA'
            : values.tipo === 'orden_pago'
              ? 'Monto de la orden de pago'
              : 'Monto (opcional)',
          'text',
          values.tipo === 'factura' || values.tipo === 'orden_pago',
        )}
        {values.tipo === 'factura' ? (
          <>
            <Field
              id="tipo_comprobante"
              label="Comprobante"
              error={errors['datos.tipo_comprobante']}
            >
              <NativeSelect
                id="tipo_comprobante"
                value={values.tipo_comprobante}
                onChange={(event) =>
                  changeField('tipo_comprobante', event.target.value)
                }
                className="w-full"
              >
                {Object.entries(INVOICE_TYPES).map(([value, label]) => (
                  <NativeSelectOption value={value} key={value}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            {/* Región fija: anuncia el aviso al elegir la NC; vacía, sale de la grilla sin dejar un hueco. */}
            <div
              aria-live="polite"
              className={creditNote ? 'sm:col-span-2' : 'sr-only'}
            >
              {creditNote ? (
                <Alert role="note">
                  <AlertDescription>{CREDIT_NOTE_NOTICE}</AlertDescription>
                </Alert>
              ) : null}
            </div>
            {field('fecha_vencimiento', 'Vencimiento (opcional)', 'date')}
            {field('numero_oc_ref', 'OC de referencia (opcional)')}
          </>
        ) : null}
        {values.tipo === 'remito' ? (
          <>
            <Field
              id="document-equipment"
              label="Equipo"
              error={
                equipment.ambiguous ? AMBIGUOUS_EQUIPMENT_MESSAGE : undefined
              }
            >
              <Input id="document-equipment" value={equipmentLabel} readOnly />
            </Field>
            {field('periodo_desde', 'Período desde (opcional)', 'date')}
            {field('periodo_hasta', 'Período hasta (opcional)', 'date')}
          </>
        ) : null}
        <Field
          id="notas"
          label="Notas (opcional)"
          error={errors['datos.notas']}
          className="sm:col-span-2"
        >
          <Textarea
            id="notas"
            value={values.notas}
            onChange={(event) => changeField('notas', event.target.value)}
            rows={3}
            maxLength={textLimits.notes * inputLengthMultiplier}
          />
        </Field>
      </div>
    </Card>
  )
}
