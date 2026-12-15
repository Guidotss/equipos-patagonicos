import { useMemo } from 'react'
import { Card } from '@/components/form/card'
import { Field } from '@/components/form/field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import {
  centsToDecimal,
  formatFinancialAmount,
  parseAmountCents,
} from '@/lib/finance/amounts'
import type { PaymentAllocation } from '@/lib/finance/contracts'
import { PAYMENT_KIND_LABELS } from '@/lib/finance/labels'
import type { DocumentContext } from '@/lib/documents/screens'
import type { DocumentFinanceState } from './use-document-finance'
import { paymentInvoiceCapacity } from './payment-capacity'
import { suggestPaymentAllocations } from './payment-allocation-suggestion'
import {
  changeAllocationBudget,
  isLegacyUnknownBudget,
  paymentInvoiceOptionLabel,
  paymentOrderTotals,
} from './document-finance-model'

type Props = {
  finance: DocumentFinanceState
  context: DocumentContext
  selectedBudgetIds: string[]
  total: string
  errors: Record<string, string>
  persistedIds: Set<string>
  persistedAllocations: PaymentAllocation[]
  documentId?: string
}
const money = (cents: bigint) => formatFinancialAmount(centsToDecimal(cents))

export function PaymentAllocationsSection({
  finance,
  context,
  selectedBudgetIds,
  total,
  errors,
  persistedIds,
  persistedAllocations,
  documentId,
}: Props) {
  const { paymentAllocations: rows, paymentInstruments: instruments } =
    finance.snapshot
  const active = instruments.filter((item) => item.status !== 'voided')
  const totals = paymentOrderTotals(instruments, rows)
  function change(index: number, patch: Partial<PaymentAllocation>) {
    finance.updateAllocations(
      rows.map((row, rowIndex) =>
        rowIndex === index ? { ...row, ...patch } : row,
      ),
    )
  }
  const capacity = useMemo(
    () => paymentInvoiceCapacity(context, persistedIds, finance.snapshot),
    [context, persistedIds, finance.snapshot],
  )
  const suggestion = useMemo(
    () =>
      suggestPaymentAllocations(
        context,
        selectedBudgetIds,
        finance.snapshot,
        documentId,
      ),
    [context, selectedBudgetIds, finance.snapshot, documentId],
  )
  return (
    <Card
      titulo="Destino del cobro"
      descripcion="Asigná cada porción de un medio a un trabajo y, si corresponde, aplicala a una factura."
    >
      <div className="flex flex-col gap-4">
        {suggestion.kind === 'ready' ? (
          <div className="flex flex-col gap-2 rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
            <p>
              Encontramos una factura compatible con este trabajo y saldo para
              todos los medios. Revisá los destinos antes de guardar.
            </p>
            <Button
              type="button"
              variant="outline"
              className="w-fit"
              onClick={() =>
                finance.updateAllocations(
                  suggestion.allocations.map((allocation) => ({
                    ...allocation,
                    id: crypto.randomUUID(),
                  })),
                )
              }
            >
              Aplicar los medios a la factura
            </Button>
          </div>
        ) : null}
        {suggestion.kind === 'duplicate' ? (
          <p role="alert" className="rounded-md border bg-muted p-3 text-sm">
            Hay otra orden de pago activa con los mismos medios e importes.
            Revisá cuál corresponde antes de aplicarlos automáticamente.
          </p>
        ) : null}
        {rows.map((row, index) => {
          const prefix = `payment-allocation-${row.id ?? index}`
          const legacyUnknown = isLegacyUnknownBudget(row, persistedAllocations)
          return (
            <div
              key={row.id ?? index}
              className="grid gap-3 rounded-md border p-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              <Field id={`${prefix}-instrument`} label="Medio">
                <NativeSelect
                  id={`${prefix}-instrument`}
                  className="w-full"
                  value={row.instrumentId}
                  onChange={(event) =>
                    change(index, { instrumentId: event.target.value })
                  }
                >
                  {active.map((item, number) => (
                    <NativeSelectOption key={item.id} value={item.id}>
                      {PAYMENT_KIND_LABELS[item.kind]} {number + 1}
                    </NativeSelectOption>
                  ))}
                  {!active.some((item) => item.id === row.instrumentId) ? (
                    <NativeSelectOption value={row.instrumentId}>
                      Medio anulado o no disponible
                    </NativeSelectOption>
                  ) : null}
                </NativeSelect>
              </Field>
              <Field
                id={`${prefix}-budget`}
                label="Trabajo"
                error={errors[`finance.paymentAllocations.${index}.budgetId`]}
              >
                <NativeSelect
                  id={`${prefix}-budget`}
                  className="w-full"
                  value={row.budgetId ?? ''}
                  onChange={(event) =>
                    change(
                      index,
                      changeAllocationBudget(
                        row,
                        event.target.value || null,
                        persistedAllocations,
                      ),
                    )
                  }
                >
                  {/* La base solo acepta un destino sin trabajo si es el heredado guardado, con su medio y su factura. */}
                  <NativeSelectOption value="" disabled={!legacyUnknown}>
                    {legacyUnknown
                      ? 'Trabajo desconocido (anterior al sistema)'
                      : 'Elegí un trabajo'}
                  </NativeSelectOption>
                  {context.budgets
                    .filter((item) => selectedBudgetIds.includes(item.id))
                    .map((item) => (
                      <NativeSelectOption key={item.id} value={item.id}>
                        N° {item.numero} · {item.asunto}
                      </NativeSelectOption>
                    ))}
                  {row.budgetId &&
                  !context.budgets.some(
                    (item) =>
                      selectedBudgetIds.includes(item.id) &&
                      item.id === row.budgetId,
                  ) ? (
                    <NativeSelectOption value={row.budgetId}>
                      Trabajo anterior no disponible
                    </NativeSelectOption>
                  ) : null}
                </NativeSelect>
              </Field>
              <Field id={`${prefix}-invoice`} label="Factura (opcional)">
                <NativeSelect
                  id={`${prefix}-invoice`}
                  className="w-full"
                  value={row.invoiceId ?? ''}
                  onChange={(event) =>
                    change(index, { invoiceId: event.target.value || null })
                  }
                >
                  <NativeSelectOption value="">Sin factura</NativeSelectOption>
                  {context.facturas
                    .filter(
                      (item) =>
                        item.id &&
                        item.tipo_comprobante !== 'NC' &&
                        (item.id === row.invoiceId ||
                          capacity(item.id, row) > BigInt(0)),
                    )
                    .map((item) => (
                      <NativeSelectOption key={item.id} value={item.id!}>
                        {paymentInvoiceOptionLabel(
                          item,
                          row.budgetId ? capacity(item.id!, row) : null,
                        )}
                      </NativeSelectOption>
                    ))}
                  {row.invoiceId &&
                  !context.facturas.some(
                    (item) => item.id === row.invoiceId,
                  ) ? (
                    <NativeSelectOption value={row.invoiceId}>
                      Factura anulada o no disponible
                    </NativeSelectOption>
                  ) : null}
                </NativeSelect>
              </Field>
              <Field
                id={`${prefix}-amount`}
                label="Importe"
                error={errors[`finance.paymentAllocations.${index}.amount`]}
              >
                <Input
                  id={`${prefix}-amount`}
                  inputMode="decimal"
                  value={row.amount}
                  onChange={(event) =>
                    change(index, { amount: event.target.value })
                  }
                />
              </Field>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  finance.updateAllocations(
                    rows.filter((_, rowIndex) => rowIndex !== index),
                  )
                }
              >
                Quitar destino {index + 1}
              </Button>
              {(!row.invoiceId ||
                context.documentos.some(
                  (item) =>
                    item.id === row.invoiceId &&
                    item.tipo === 'factura' &&
                    item.deleted_at,
                )) &&
              row.budgetId &&
              row.id &&
              persistedAllocations.some(
                (item) =>
                  item.id === row.id &&
                  item.instrumentId === row.instrumentId &&
                  item.budgetId === row.budgetId &&
                  item.invoiceId === row.invoiceId,
              ) &&
              persistedIds.has(row.instrumentId) &&
              instruments.some(
                (item) =>
                  item.id === row.instrumentId &&
                  ['confirmed', 'cleared', 'legacy_recognized'].includes(
                    item.status,
                  ),
              ) ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    document.getElementById(`${prefix}-invoice`)?.focus()
                  }
                >
                  Aplicar a una factura
                </Button>
              ) : null}
            </div>
          )
        })}
        <Button
          type="button"
          variant="outline"
          disabled={!active.length}
          onClick={() =>
            finance.updateAllocations([
              ...rows,
              {
                id: crypto.randomUUID(),
                instrumentId: active[0].id,
                budgetId:
                  selectedBudgetIds.length === 1 ? selectedBudgetIds[0] : null,
                invoiceId: null,
                amount: '',
              },
            ])
          }
        >
          Agregar destino
        </Button>
        <p className="text-sm text-muted-foreground">
          Si no elegís una factura, lo acreditado o retenido queda como pago sin
          factura del trabajo. Lo que está por acreditar queda reservado para
          ese destino y cuenta recién cuando se acredita. Para ver las facturas,
          primero elegí el trabajo.
        </p>
        <div className="grid gap-2 rounded-md bg-muted p-4 text-sm sm:grid-cols-2">
          <p>
            Monto de la orden:{' '}
            {parseAmountCents(total) === null
              ? '—'
              : money(parseAmountCents(total)!)}
          </p>
          <p>
            Acreditado y retenido: {money(totals.money + totals.withholding)}
          </p>
          <p>Dinero acreditado: {money(totals.money)}</p>
          <p>Retenciones: {money(totals.withholding)}</p>
          {totals.legacy > BigInt(0) ? (
            <p>Cobros anteriores al sistema: {money(totals.legacy)}</p>
          ) : null}
          <p>Por acreditar: {money(totals.pending)}</p>
          <p>
            Acreditado y retenido sin asignar a un trabajo:{' '}
            {money(totals.unassigned)}
          </p>
          {totals.legacyUnassigned > BigInt(0) ? (
            <p>
              Cobros anteriores al sistema sin asignar a un trabajo:{' '}
              {money(totals.legacyUnassigned)}
            </p>
          ) : null}
          {totals.pendingUnassigned > BigInt(0) ? (
            <p>
              Por acreditar sin asignar a un trabajo:{' '}
              {money(totals.pendingUnassigned)}
            </p>
          ) : null}
          {totals.unclassified > BigInt(0) ? (
            <p>Cobro anterior sin clasificar: {money(totals.unclassified)}</p>
          ) : null}
        </div>
      </div>
    </Card>
  )
}
