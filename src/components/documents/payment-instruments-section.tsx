import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { AmountInput } from '@/components/form/amount-input'
import { Field } from '@/components/form/field'
import { SectionForm } from '@/components/form/structure-form'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import type { PaymentInstrument } from '@/lib/finance/contracts'
import {
  PAYMENT_KIND_LABELS as KINDS,
  paymentInstrumentLabels,
  paymentStatusOptionLabel,
  settledOnLabel,
} from '@/lib/finance/labels'
import type { DocumentFinanceState } from './use-document-finance'
import type { InstrumentStatusError } from './use-document-form'
import { paymentInstrumentsLine } from './document-finance-model'
import { BalanceLineView } from './balance-line'
import {
  PaymentInstrumentStatus,
  type StatusHandler,
} from './payment-instrument-status'

type Props = {
  finance: DocumentFinanceState
  /** «Monto de la orden de pago», tal como está escrito. */
  total: string
  persistedIds: Set<string>
  /** Hay cambios o archivos sin guardar: acreditar, rechazar y revertir piden guardar antes. */
  unsaved: boolean
  onStatus: StatusHandler
  errors: Record<string, InstrumentStatusError>
  fieldErrors: Record<string, string>
}

function CheckReplacement({
  instrument,
  finance,
}: {
  instrument: PaymentInstrument
  finance: DocumentFinanceState
}) {
  const [kind, setKind] = useState('')
  const id = `replacement-${instrument.id}`
  if (finance.replacedInstruments.has(instrument.id))
    return (
      <p className="text-sm text-muted-foreground">
        Cheque conservado como anulado. Completá el nuevo medio y el motivo del
        reemplazo.
      </p>
    )
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        El cheque conserva su evidencia. Reemplazarlo lo anula y traslada sus
        destinos a un medio nuevo; requiere motivo al guardar.
      </p>
      <Field id={id} label="Medio de reemplazo">
        <NativeSelect
          id={id}
          value={kind}
          onChange={(event) => setKind(event.target.value)}
        >
          <NativeSelectOption value="">Elegí un medio</NativeSelectOption>
          {Object.entries(KINDS)
            .filter(([value]) => value !== 'legacy_unidentified')
            .map(([value, label]) => (
              <NativeSelectOption key={value} value={value}>
                {label}
              </NativeSelectOption>
            ))}
        </NativeSelect>
      </Field>
      <Button
        type="button"
        variant="outline"
        className="w-fit"
        disabled={!kind}
        onClick={() =>
          finance.replaceInstrument(
            instrument.id,
            kind as Exclude<PaymentInstrument['kind'], 'legacy_unidentified'>,
          )
        }
      >
        Reemplazar cheque
      </Button>
    </div>
  )
}

export function PaymentInstrumentsSection({
  finance,
  total,
  persistedIds,
  unsaved,
  onStatus,
  errors,
  fieldErrors,
}: Props) {
  const [newKind, setNewKind] = useState('')
  const rows = finance.snapshot.paymentInstruments
  const labels = paymentInstrumentLabels(rows, persistedIds)
  const isTerminalCheck = (row: PaymentInstrument) =>
    persistedIds.has(row.id) &&
    row.kind === 'check' &&
    ['rejected', 'voided'].includes(row.status)
  function change(index: number, patch: Partial<PaymentInstrument>) {
    if (isTerminalCheck(rows[index])) return
    finance.updateInstruments(
      rows.map((row, rowIndex) =>
        rowIndex === index ? { ...row, ...patch } : row,
      ),
    )
  }
  function add() {
    if (!(newKind in KINDS) || newKind === 'legacy_unidentified') return
    const kind = newKind as Exclude<
      PaymentInstrument['kind'],
      'legacy_unidentified'
    >
    finance.updateInstruments([
      ...rows,
      {
        id: crypto.randomUUID(),
        kind,
        status: kind === 'check' ? 'pending' : 'confirmed',
        amount: '',
        receivedOn: null,
        dueOn: null,
        settledOn: null,
        reference: '',
        bank: '',
      },
    ])
    setNewKind('')
  }
  // A todo el ancho de la hoja (como la ref. 19): con el título al costado, a 1200 px los campos quedaban más angostos
  // que a 1024 y los importes se cortaban.
  return (
    <SectionForm
      stacked
      titulo="Medios de pago"
      descripcion="Ingresá cada medio con su fecha de acreditación (en una retención, la fecha de la retención). Lo que está por acreditar todavía no cuenta como cobrado."
    >
      <div className="flex flex-col gap-4">
        {rows.map((row, index) => {
          const prefix = `instrument-${row.id}`
          const terminal = isTerminalCheck(row)
          return (
            <div
              key={row.id}
              data-instrument-card
              className="overflow-hidden rounded-lg border"
            >
              {/* El mismo rótulo que el medio tiene en «Destino del cobro». */}
              <div className="flex min-h-12 items-center justify-between gap-3 border-b bg-muted/40 py-1 pr-1 pl-3">
                <h3 className="min-w-0 text-sm font-medium tabular-nums [overflow-wrap:anywhere]">
                  {labels.get(row.id)}
                </h3>
                {terminal ? null : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Quitar medio ${index + 1}`}
                    title={`Quitar medio ${index + 1}`}
                    className="size-11 shrink-0 text-muted-foreground hover:text-destructive sm:size-9"
                    onClick={() => finance.removeInstrument(row.id)}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                )}
              </div>
              <div className="space-y-3 p-3">
                <div className="grid gap-3 @xl:grid-cols-2 @3xl:grid-cols-4">
                  <Field id={`${prefix}-kind`} label="Medio">
                    <NativeSelect
                      id={`${prefix}-kind`}
                      className="w-full"
                      disabled={terminal}
                      value={row.kind}
                      onChange={(event) => {
                        const kind = event.target
                          .value as PaymentInstrument['kind']
                        change(index, {
                          kind,
                          status: kind === 'check' ? 'pending' : 'confirmed',
                          settledOn: null,
                          dueOn: null,
                        })
                      }}
                    >
                      {Object.entries(KINDS)
                        .filter(
                          ([kind]) =>
                            kind !== 'legacy_unidentified' || row.kind === kind,
                        )
                        .map(([kind, label]) => (
                          <NativeSelectOption key={kind} value={kind}>
                            {label}
                          </NativeSelectOption>
                        ))}
                    </NativeSelect>
                  </Field>
                  <Field
                    id={`${prefix}-amount`}
                    label="Importe"
                    error={
                      fieldErrors[`finance.paymentInstruments.${index}.amount`]
                    }
                  >
                    <AmountInput
                      id={`${prefix}-amount`}
                      disabled={terminal}
                      value={row.amount}
                      onValueChange={(amount) => change(index, { amount })}
                    />
                  </Field>
                  <Field
                    id={`${prefix}-status`}
                    label={
                      row.kind === 'transfer' && !persistedIds.has(row.id)
                        ? 'Acreditación'
                        : 'Estado'
                    }
                  >
                    <NativeSelect
                      id={`${prefix}-status`}
                      className="w-full"
                      value={row.status}
                      disabled={
                        persistedIds.has(row.id) ||
                        !['check', 'transfer'].includes(row.kind)
                      }
                      onChange={(event) =>
                        change(index, {
                          status: event.target
                            .value as PaymentInstrument['status'],
                          settledOn: null,
                          dueOn:
                            event.target.value === 'pending' ? row.dueOn : null,
                        })
                      }
                    >
                      {(row.kind === 'check' && !persistedIds.has(row.id)
                        ? ['pending', 'cleared']
                        : row.kind === 'transfer' && !persistedIds.has(row.id)
                          ? ['confirmed', 'pending']
                          : [row.status]
                      ).map((status) => (
                        <NativeSelectOption key={status} value={status}>
                          {paymentStatusOptionLabel(
                            row.kind,
                            status as PaymentInstrument['status'],
                            !persistedIds.has(row.id),
                          )}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                  {['confirmed', 'cleared'].includes(row.status) ||
                  (terminal && row.settledOn) ? (
                    <Field
                      id={`${prefix}-settled`}
                      label={settledOnLabel(row.kind)}
                      error={
                        fieldErrors[
                          `finance.paymentInstruments.${index}.settledOn`
                        ]
                      }
                    >
                      <Input
                        id={`${prefix}-settled`}
                        type="date"
                        disabled={terminal}
                        value={row.settledOn ?? ''}
                        onChange={(event) =>
                          change(index, {
                            settledOn: event.target.value || null,
                          })
                        }
                      />
                    </Field>
                  ) : null}
                  {row.kind === 'transfer' && row.status === 'pending' ? (
                    <Field
                      id={`${prefix}-due`}
                      label="Fecha programada"
                      error={
                        fieldErrors[`finance.paymentInstruments.${index}.dueOn`]
                      }
                    >
                      <Input
                        id={`${prefix}-due`}
                        type="date"
                        value={row.dueOn ?? ''}
                        onChange={(event) =>
                          change(index, { dueOn: event.target.value || null })
                        }
                      />
                    </Field>
                  ) : null}
                  {row.kind === 'check' ? (
                    <>
                      <Field id={`${prefix}-reference`} label="Referencia">
                        <Input
                          id={`${prefix}-reference`}
                          disabled={terminal}
                          value={row.reference}
                          onChange={(event) =>
                            change(index, { reference: event.target.value })
                          }
                        />
                      </Field>
                      <Field id={`${prefix}-bank`} label="Banco">
                        <Input
                          id={`${prefix}-bank`}
                          disabled={terminal}
                          value={row.bank}
                          onChange={(event) =>
                            change(index, { bank: event.target.value })
                          }
                        />
                      </Field>
                      <Field
                        id={`${prefix}-received`}
                        label="Fecha de recepción"
                      >
                        <Input
                          id={`${prefix}-received`}
                          disabled={terminal}
                          type="date"
                          value={row.receivedOn ?? ''}
                          onChange={(event) =>
                            change(index, {
                              receivedOn: event.target.value || null,
                            })
                          }
                        />
                      </Field>
                      <Field id={`${prefix}-due`} label="Vencimiento">
                        <Input
                          id={`${prefix}-due`}
                          disabled={terminal}
                          type="date"
                          value={row.dueOn ?? ''}
                          onChange={(event) =>
                            change(index, { dueOn: event.target.value || null })
                          }
                        />
                      </Field>
                    </>
                  ) : null}
                </div>
                {persistedIds.has(row.id) ? (
                  <PaymentInstrumentStatus
                    instrument={row}
                    unsaved={unsaved}
                    onStatus={onStatus}
                    error={errors[row.id]}
                  />
                ) : null}
                {terminal ? (
                  <CheckReplacement instrument={row} finance={finance} />
                ) : null}
              </div>
            </div>
          )
        })}
        <div className="flex flex-wrap items-end gap-3">
          <Field id="new-instrument-kind" label="Nuevo medio">
            <NativeSelect
              id="new-instrument-kind"
              value={newKind}
              onChange={(event) => setNewKind(event.target.value)}
            >
              <NativeSelectOption value="">Elegí un medio</NativeSelectOption>
              {Object.entries(KINDS)
                .filter(([kind]) => kind !== 'legacy_unidentified')
                .map(([kind, label]) => (
                  <NativeSelectOption key={kind} value={kind}>
                    {label}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          </Field>
          <Button
            type="button"
            variant="outline"
            disabled={!newKind}
            onClick={add}
          >
            Agregar medio
          </Button>
        </div>
        <BalanceLineView
          id="payment-instruments-balance"
          line={paymentInstrumentsLine(rows, total)}
        />
      </div>
    </SectionForm>
  )
}
