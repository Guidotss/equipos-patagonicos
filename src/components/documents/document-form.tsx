'use client'

import { useSyncExternalStore } from 'react'
import { ActionsForm, SheetForm } from '@/components/form/structure-form'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { LoaderCircle } from 'lucide-react'
import { Card } from '@/components/form/card'
import { Field } from '@/components/form/field'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'

import { DocumentAttachmentsSection } from './document-attachments-section'
import {
  DocumentBudgetTypeSection,
  DocumentEntryHeader,
} from './document-budget-type-section'
import { DocumentDetailsSection } from './document-details-section'
import {
  documentFormSelections,
  invoiceDeliveryNotesMode,
  isCreditNote,
} from './document-form-model'
import type { DocumentFormProps } from './document-form.types'
import {
  DeliveryNoteInvoiceSection,
  LinkedBudgetsSection,
  InvoiceDeliveryNotesSection,
} from './document-related-sections'
import { PaymentAllocationsSection } from './payment-allocations-section'
import { PaymentInstrumentsSection } from './payment-instruments-section'
import { InvoiceAllocationsSection } from './invoice-allocations-section'
import { useDocumentForm } from './use-document-form'
import { PaymentOrderProposalView } from './payment-order-proposal'
import {
  activeInstrumentCount,
  replacementRequiresReason,
} from './payment-order-proposal-model'

const subscribeToFormReadiness = () => () => undefined
const isBrowserFormReady = () => true
const isServerFormReady = () => false

export function DocumentForm(props: DocumentFormProps) {
  const { options, budgetId = '', document, filesExisting = [], quote } = props
  // Las selecciones necesitan sus eventos de React antes de aceptar cambios.
  const ready = useSyncExternalStore(
    subscribeToFormReadiness,
    isBrowserFormReady,
    isServerFormReady,
  )
  const form = useDocumentForm(props)
  const {
    pending,
    context,
    selectedBudgetIds,
    setSelectedBudgetIds,
    clientId,
    loading,
    equipment,
    equipmentLabel,
    contextReady,
    values,
    entryTitle,
    entryNotes,
    showBudgetType,
    changeEntry,
    deliveryNotes,
    setDeliveryNotes,
    linkedDeliveryNotes,
    removedFileIds: remove,
    setRemovedFileIds,
    uploading,
    message,
    errors,
    onChangeFiles,
    paymentOrderProposal,
    paymentOrderPreviewError,
    paymentOrderPreviewing,
    paymentOrderPreviewKey,
    paymentOrderBackup,
    restorePaymentOrderBackup,
    applyPaymentOrder,
    changeField,
    chooseBudget,
    save,
    finance,
    statusPending,
    statusErrors,
    changeStatus,
    dirty,
    lostWork,
  } = form
  const { duplicate, clientBudgets, availableDeliveryNotes, visibleOptions } =
    documentFormSelections({ ...form, options, document })
  const back = budgetId ? `/presupuestos/${budgetId}` : '/presupuestos'
  const deliveryNotesMode = invoiceDeliveryNotesMode(
    values,
    linkedDeliveryNotes,
  )
  const typeChosen = Boolean(values.tipo)

  return (
    <form
      onSubmit={save}
      id="nuevo-documento"
      className="mx-auto flex w-full max-w-6xl flex-col gap-6 pb-28"
    >
      {message ? (
        <Alert variant="destructive">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      ) : null}
      {quote ? (
        <Alert>
          <AlertDescription>
            Al guardar la orden de compra también se aprueba la cotización y se
            conserva su PDF.
          </AlertDescription>
        </Alert>
      ) : null}
      <fieldset
        disabled={!ready || pending || loading || statusPending}
        className="min-w-0"
      >
        <legend className="sr-only">Contenido del documento</legend>
        <SheetForm>
          {entryTitle && !showBudgetType ? (
            <DocumentEntryHeader
              title={entryTitle}
              client={entryNotes.client}
              help={entryNotes.help}
              onChange={quote ? undefined : changeEntry}
            />
          ) : (
            <DocumentBudgetTypeSection
              document={document}
              quote={quote}
              errors={errors}
              selectedBudgetIds={selectedBudgetIds}
              chooseBudget={chooseBudget}
              values={values}
              changeField={changeField}
              visibleOptions={visibleOptions}
              context={context}
              finance={finance}
              deliveryNotes={deliveryNotes}
            />
          )}
          {/* Sin tipo elegido solo se ve «Presupuesto y tipo»: los archivos se suben después, con el tipo ya definido. */}
          {typeChosen ? (
            <DocumentAttachmentsSection
              filesExisting={filesExisting}
              removedFileIds={remove}
              setRemovedFileIds={setRemovedFileIds}
              clientId={clientId}
              pending={pending}
              onChangeFiles={onChangeFiles}
              errors={errors}
            />
          ) : null}
          {values.tipo === 'orden_pago' &&
          (paymentOrderProposal ||
            paymentOrderPreviewError ||
            paymentOrderPreviewing) ? (
            <PaymentOrderProposalView
              key={paymentOrderPreviewKey}
              proposal={paymentOrderProposal}
              error={paymentOrderPreviewError}
              busy={paymentOrderPreviewing}
              existingCount={activeInstrumentCount(
                finance.snapshot.paymentInstruments,
              )}
              requiresReason={replacementRequiresReason(
                finance.persistedSnapshot,
              )}
              onApply={applyPaymentOrder}
              reason={finance.reason}
              onReasonChange={finance.setReason}
            />
          ) : null}
          {values.tipo === 'orden_pago' && paymentOrderBackup ? (
            <Button
              id="payment-order-restore"
              type="button"
              variant="outline"
              onClick={restorePaymentOrderBackup}
            >
              Restaurar medios anteriores
            </Button>
          ) : null}
          {typeChosen ? (
            <DocumentDetailsSection
              values={values}
              changeField={changeField}
              errors={errors}
              equipment={equipment}
              equipmentLabel={equipmentLabel}
              duplicate={duplicate}
            />
          ) : null}
          {values.tipo === 'remito' ? (
            <DeliveryNoteInvoiceSection {...form} />
          ) : null}
          {typeChosen && !quote && clientBudgets.length ? (
            <LinkedBudgetsSection
              clientBudgets={clientBudgets}
              selectedBudgetIds={selectedBudgetIds}
              setSelectedBudgetIds={setSelectedBudgetIds}
            />
          ) : null}
          {values.tipo === 'factura' ? (
            <>
              {deliveryNotesMode === 'hidden' ? null : (
                <InvoiceDeliveryNotesSection
                  availableDeliveryNotes={
                    deliveryNotesMode === 'unlink'
                      ? availableDeliveryNotes.filter((item) =>
                          linkedDeliveryNotes.includes(item.id),
                        )
                      : availableDeliveryNotes
                  }
                  deliveryNotes={deliveryNotes}
                  setDeliveryNotes={setDeliveryNotes}
                  creditNote={deliveryNotesMode === 'unlink'}
                />
              )}
              {isCreditNote(values) ? null : (
                <InvoiceAllocationsSection
                  finance={finance}
                  context={context}
                  selectedBudgetIds={selectedBudgetIds}
                  total={values.monto}
                  isNew={!document}
                  errors={errors}
                  invoiceBudget={form.invoiceBudget}
                  assignTotal={form.assignInvoiceTotal}
                  setAssignTotal={form.setAssignInvoiceTotal}
                />
              )}
            </>
          ) : null}
          {values.tipo === 'orden_pago' ? (
            <>
              <Card titulo="Condición de pago">
                <Field
                  id="payment-condition"
                  label="Condición de pago (opcional)"
                >
                  <Input
                    id="payment-condition"
                    maxLength={200}
                    value={finance.condition}
                    onChange={(event) =>
                      finance.setCondition(event.target.value)
                    }
                  />
                </Field>
              </Card>
              <PaymentInstrumentsSection
                finance={finance}
                total={values.monto}
                persistedIds={finance.persistedInstruments}
                unsaved={dirty}
                onStatus={changeStatus}
                errors={statusErrors}
                fieldErrors={errors}
              />
              <PaymentAllocationsSection
                finance={finance}
                context={context}
                selectedBudgetIds={selectedBudgetIds}
                total={values.monto}
                errors={errors}
                persistedIds={finance.persistedInstruments}
                persistedAllocations={finance.persistedAllocations}
                documentId={document?.id}
              />
            </>
          ) : null}
          {document &&
          (values.tipo === 'factura' || values.tipo === 'orden_pago') ? (
            <Card titulo="Motivo de corrección">
              <Field
                id="financial-reason"
                label="Motivo (cuando corresponda)"
                error={errors['finance.correctionReason']}
              >
                <Input
                  id="financial-reason"
                  maxLength={2000}
                  value={finance.reason}
                  onChange={(event) => finance.setReason(event.target.value)}
                />
              </Field>
            </Card>
          ) : null}
        </SheetForm>
      </fieldset>
      {Object.entries(errors)
        .filter(
          ([field]) => !field.startsWith('datos.') && field !== 'archivos',
        )
        .map(([field, error]) => (
          <p key={field} role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ))}
      <ActionsForm
        back={back}
        textButton={
          document
            ? 'Guardar cambios'
            : quote
              ? 'Aprobar y guardar OC'
              : 'Guardar documento'
        }
        pendiente={pending}
        changes={dirty}
        lost={lostWork}
        disabled={
          !ready ||
          statusPending ||
          uploading ||
          loading ||
          !clientId ||
          !contextReady ||
          (values.tipo === 'remito' && equipment.ambiguous)
        }
      >
        {uploading || loading ? (
          <span
            role="status"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            <LoaderCircle aria-hidden className="size-4 animate-spin" />
            <span className="sr-only sm:not-sr-only">
              {uploading ? 'Subiendo archivos…' : 'Cargando documentos…'}
            </span>
          </span>
        ) : null}
      </ActionsForm>
    </form>
  )
}
