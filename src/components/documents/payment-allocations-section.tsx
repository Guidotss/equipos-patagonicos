import { useId, useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { AmountInput } from '@/components/form/amount-input'
import { Field } from '@/components/form/field'
import { SectionForm } from '@/components/form/structure-form'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import {
  centsToDecimal,
  formatFinancialAmount,
  parseAmountCents,
} from '@/lib/finance/amounts'
import type { PaymentAllocation } from '@/lib/finance/contracts'
import { paymentInstrumentLabels } from '@/lib/finance/labels'
import type { DocumentContext } from '@/lib/documents/screens'
import type { DocumentFinanceState } from './use-document-finance'
import { paymentInvoiceLedger } from './payment-capacity'
import {
  HISTORICAL_REPLACEMENT_NOTE,
  paymentAllocationShortcut,
  paymentShortcutAction,
  paymentShortcutHelp,
  rowHistoricalNote,
  shortcutAppliedNotice,
  type ShortcutApplied,
} from './payment-allocation-shortcut'
import {
  changeAllocationBudget,
  isLegacyUnknownBudget,
  paymentChangesRequireReason,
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
  const labels = paymentInstrumentLabels(instruments, persistedIds)
  const totals = paymentOrderTotals(instruments, rows)
  function change(index: number, patch: Partial<PaymentAllocation>) {
    finance.updateAllocations(
      rows.map((row, rowIndex) =>
        rowIndex === index ? { ...row, ...patch } : row,
      ),
    )
  }
  const ledger = useMemo(
    () => paymentInvoiceLedger(context, persistedIds, finance.snapshot),
    [context, persistedIds, finance.snapshot],
  )
  const { capacity } = ledger
  const balances = ledger.balances()
  const balancesId = useId()
  const invoiceName = (invoiceId: string) => {
    const invoice = context.facturas.find((item) => item.id === invoiceId)
    return invoice
      ? paymentInvoiceOptionLabel(invoice, null)
      : 'Factura anulada o no disponible'
  }
  const budgetName = (budgetId: string) => {
    const budget = context.budgets.find((item) => item.id === budgetId)
    return budget ? `N° ${budget.numero}` : 'Trabajo no disponible'
  }
  const shortcut = useMemo(
    () =>
      paymentAllocationShortcut({
        context,
        selectedBudgetIds,
        draft: finance.snapshot,
        persistedIds,
        documentId,
        newId: () => crypto.randomUUID(),
      }),
    [context, selectedBudgetIds, finance.snapshot, persistedIds, documentId],
  )
  const shortcutAction = paymentShortcutAction(shortcut)
  const shortcutHelp = paymentShortcutHelp(shortcut)
  // El atajo solo agrega destino, que no pide motivo. Lo pide si antes se cambió un medio ya acreditado o retenido, o
  // se quitó, redirigió o achicó un destino que ya tenía guardado.
  const shortcutNeedsReason =
    (shortcut.kind === 'invoice' || shortcut.kind === 'advance') &&
    paymentChangesRequireReason(finance.persistedSnapshot, {
      ...finance.snapshot,
      paymentAllocations: shortcut.allocations,
    })
  const [shortcutApplied, setShortcutApplied] =
    useState<ShortcutApplied | null>(null)
  // «Listo» solo mientras los destinos y los medios sean los que dejó el atajo: si después se tocan, ya no lo completó él.
  const appliedNotice = shortcutAppliedNotice(shortcutApplied, finance.snapshot)
  const appliedId = useId()
  function applyShortcut() {
    if (shortcut.kind !== 'invoice' && shortcut.kind !== 'advance') return
    finance.updateAllocations(shortcut.allocations)
    setShortcutApplied({
      reason: shortcutNeedsReason,
      instruments: finance.snapshot.paymentInstruments,
      allocations: shortcut.allocations,
    })
    // El botón desaparece con lo que faltaba asignar: el foco pasa al aviso que lo reemplaza.
    requestAnimationFrame(() =>
      globalThis.document.getElementById(appliedId)?.focus(),
    )
  }
  // A todo el ancho de la hoja y en dos líneas por destino (medio e importe; trabajo y factura) para que el medio, el
  // trabajo y el número de factura se lean enteros.
  return (
    <SectionForm
      stacked
      titulo="Destino del cobro"
      descripcion="Asigná cada porción de un medio a un trabajo y, si corresponde, aplicala a una factura."
    >
      <div className="flex flex-col gap-4">
        {shortcutAction ? (
          <div
            data-payment-shortcut
            className="flex flex-col gap-2 rounded-md border border-primary/30 bg-primary/5 p-3 text-sm"
          >
            <p>{shortcutHelp}</p>
            {shortcut.kind === 'invoice' && shortcut.historical > BigInt(0) ? (
              <p>{HISTORICAL_REPLACEMENT_NOTE}</p>
            ) : null}
            {shortcutNeedsReason ? (
              <p className="text-muted-foreground">
                Como cambiaste pagos ya acreditados o retenidos, o destinos que
                ya tenían, al guardar te vamos a pedir un motivo.
              </p>
            ) : null}
            <Button
              type="button"
              className="h-auto min-h-10 w-fit max-w-full whitespace-normal"
              onClick={applyShortcut}
            >
              {shortcutAction}
            </Button>
          </div>
        ) : shortcutHelp ? (
          <p
            data-payment-shortcut
            className="rounded-md border bg-muted p-3 text-sm"
          >
            {shortcutHelp}
          </p>
        ) : appliedNotice && shortcut.kind === 'none' ? (
          <p
            id={appliedId}
            role="status"
            tabIndex={-1}
            className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {appliedNotice.reason
              ? 'Listo: completamos los destinos. Revisalos, escribí el motivo en «Motivo de corrección» y guardá.'
              : 'Listo: completamos los destinos. Revisalos y guardá.'}
          </p>
        ) : null}
        {rows.map((row, index) => {
          const prefix = `payment-allocation-${row.id ?? index}`
          const legacyUnknown = isLegacyUnknownBudget(row, persistedAllocations)
          // Un pago cargado sin factura puede ser el comprobante de un cobro de la carga histórica: si queda así, el
          // mismo dinero se cuenta dos veces (como pago sin factura y como cobro histórico). Solo se nombran las que
          // esta fila todavía puede elegir en «Factura»; si elegirla corrige un destino guardado, avisa el motivo.
          const historicalNote = rowHistoricalNote({
            context,
            ledger,
            persisted: finance.persistedSnapshot,
            draft: finance.snapshot,
            index,
          })
          return (
            <div
              key={row.id ?? index}
              data-allocation-card
              className="overflow-hidden rounded-lg border"
            >
              <div className="flex min-h-12 items-center justify-between gap-3 border-b bg-muted/40 py-1 pr-1 pl-3">
                <h3 className="text-sm font-medium">Destino {index + 1}</h3>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Quitar destino ${index + 1}`}
                  title={`Quitar destino ${index + 1}`}
                  className="size-11 shrink-0 text-muted-foreground hover:text-destructive sm:size-9"
                  onClick={() =>
                    finance.updateAllocations(
                      rows.filter((_, rowIndex) => rowIndex !== index),
                    )
                  }
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
              <div className="grid gap-3 p-3 @xl:grid-cols-6">
                <Field
                  id={`${prefix}-instrument`}
                  label="Medio"
                  className="@xl:col-span-4"
                >
                  <NativeSelect
                    id={`${prefix}-instrument`}
                    className="w-full"
                    value={row.instrumentId}
                    onChange={(event) =>
                      change(index, { instrumentId: event.target.value })
                    }
                  >
                    {active.map((item) => (
                      <NativeSelectOption key={item.id} value={item.id}>
                        {labels.get(item.id)}
                      </NativeSelectOption>
                    ))}
                    {!active.some((item) => item.id === row.instrumentId) ? (
                      <NativeSelectOption value={row.instrumentId}>
                        {labels.has(row.instrumentId)
                          ? `${labels.get(row.instrumentId)} · anulado`
                          : 'Medio anulado o no disponible'}
                      </NativeSelectOption>
                    ) : null}
                  </NativeSelect>
                </Field>
                <Field
                  id={`${prefix}-amount`}
                  label="Importe"
                  error={errors[`finance.paymentAllocations.${index}.amount`]}
                  className="@xl:col-span-2"
                >
                  <AmountInput
                    id={`${prefix}-amount`}
                    value={row.amount}
                    onValueChange={(amount) => change(index, { amount })}
                  />
                </Field>
                <Field
                  id={`${prefix}-budget`}
                  label="Trabajo"
                  error={errors[`finance.paymentAllocations.${index}.budgetId`]}
                  className="@xl:col-span-6 @3xl:col-span-3"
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
                <Field
                  id={`${prefix}-invoice`}
                  label="Factura (opcional)"
                  help={
                    row.invoiceId &&
                    row.budgetId &&
                    ledger.historical(row.invoiceId, row.budgetId) > BigInt(0)
                      ? HISTORICAL_REPLACEMENT_NOTE
                      : undefined
                  }
                  className="@xl:col-span-6 @3xl:col-span-3"
                >
                  <NativeSelect
                    id={`${prefix}-invoice`}
                    className="w-full"
                    value={row.invoiceId ?? ''}
                    onChange={(event) =>
                      change(index, { invoiceId: event.target.value || null })
                    }
                  >
                    <NativeSelectOption value="">
                      Sin factura
                    </NativeSelectOption>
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
                          {/* Lo que puede llevar este destino: lo que queda con los demás destinos de esta orden, más
                              lo que ya lleva él. El mismo criterio que decide qué facturas se ofrecen. */}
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
                {historicalNote ? (
                  <p className="text-sm text-muted-foreground @xl:col-span-6">
                    {historicalNote}
                  </p>
                ) : null}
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
                    className="w-fit @xl:col-span-6"
                    onClick={() =>
                      document.getElementById(`${prefix}-invoice`)?.focus()
                    }
                  >
                    Aplicar a una factura
                  </Button>
                ) : null}
              </div>
            </div>
          )
        })}
        <Button
          type="button"
          variant="outline"
          className="w-fit"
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
        {balances.length ? (
          // Una línea por factura (y trabajo), aunque varios destinos la usen: el disponible no cambia de fila en fila.
          // No se llama «saldo»: cuenta lo por acreditar, y el saldo de la ficha y de Inicio lo descuenta recién al
          // acreditarse.
          <section
            aria-labelledby={balancesId}
            className="space-y-1.5 rounded-lg border p-3 text-sm"
          >
            <h3 id={balancesId} className="font-medium">
              Disponible en las facturas
            </h3>
            {balances.some((balance) => balance.pending > BigInt(0)) ? (
              <p className="text-muted-foreground">
                Lo que está por acreditar ya ocupa lugar en la factura, pero su
                saldo baja recién cuando se acredita.
              </p>
            ) : null}
            <ul className="divide-y">
              {balances.map((balance) => (
                <li
                  key={`${balance.invoiceId}:${balance.budgetId}`}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-1.5 tabular-nums"
                >
                  <span className="font-medium">
                    {invoiceName(balance.invoiceId)}
                    {selectedBudgetIds.length > 1
                      ? ` · ${budgetName(balance.budgetId)}`
                      : ''}
                  </span>
                  <span className="text-muted-foreground">
                    disponible sin esta orden {money(balance.available)} · esta
                    orden {money(balance.applied)}
                    {balance.pending > BigInt(0)
                      ? ` (por acreditar ${money(balance.pending)})`
                      : ''}{' '}
                    ·{' '}
                    {balance.remaining < BigInt(0) ? (
                      <span className="font-medium text-destructive">
                        se pasa por {money(-balance.remaining)}
                      </span>
                    ) : (
                      <span className="font-medium text-foreground">
                        queda {money(balance.remaining)}
                      </span>
                    )}
                  </span>
                  {balance.historical > BigInt(0) ? (
                    // El cobro histórico no resta del disponible: lo que aplica esta orden lo reemplaza.
                    <span className="basis-full text-muted-foreground">
                      Figura cobrada en la carga histórica por{' '}
                      {money(balance.historical)}: lo que aplica esta orden
                      reemplaza ese cobro, no se suma.
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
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
    </SectionForm>
  )
}
