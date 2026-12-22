'use client'

import {
  changeInstrumentStatus,
  readDocumentContext,
  saveDocument,
  previewPaymentOrder,
} from '@/app/(app)/documentos/actions'
import {
  AMBIGUOUS_EQUIPMENT_MESSAGE,
  deliveryNoteEquipment,
  hasSelectedBudgetContext,
} from '@/lib/documents/equipment'
import type { UploadedFile } from '@/lib/documents/service'
import { useRouter } from 'next/navigation'
import { useCallback, useRef, useState, useTransition } from 'react'
import { flushSync } from 'react-dom'
import { toast } from 'sonner'

import {
  creditNoteDeliveryNotes,
  documentEntryNotes,
  documentEntryTitle,
  documentTypeErrors,
  EMPTY_DOCUMENT_CONTEXT,
  initialDeliveryNotes,
  initialDocumentValues,
  invoiceCoversBudgets,
  isCreditNote,
  matchingDeliveryNoteInvoices,
  sameIds,
  type DocumentFormValues,
} from './document-form-model'
import type { DocumentFormProps } from './document-form.types'
import { useDocumentFinance } from './use-document-finance'
import type { PaymentInstrument } from '@/lib/finance/contracts'
import { parseAmountCents } from '@/lib/finance/amounts'
import type { PaymentOrderProposal } from '@/lib/documents/payment-order-extraction'
import {
  applyPaymentOrderProposal,
  replacementRequiresReason,
} from './payment-order-proposal-model'
import {
  PAYMENT_CHANGE_REASON_REQUIRED,
  paymentAllocationBudgetErrors,
  paymentChangesRequireReason,
} from './document-finance-model'
import { typeChangeFinance } from './document-type-change'
import { documentLostWork } from './document-lost-work'

export type InstrumentStatusError = { message: string } | { settledOn: string }

export function useDocumentForm(props: DocumentFormProps) {
  const {
    options,
    budgetId = '',
    initialContext = EMPTY_DOCUMENT_CONTEXT,
    document,
    linkedBudgetIds = [],
    quote,
  } = props
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const submitting = useRef(false)
  const [context, setContext] = useState(initialContext)
  const [selection, setSelection] = useState({
    budgetIds: linkedBudgetIds.length
      ? linkedBudgetIds
      : budgetId
        ? [budgetId]
        : [],
    invoiceId: '',
  })
  const { budgetIds: selectedBudgetIds, invoiceId: requestedInvoiceId } =
    selection
  const [clientId, setClientId] = useState(
    document?.cliente_id ??
      options.find((option) => option.id === budgetId)?.cliente_id ??
      '',
  )
  const [loading, setLoading] = useState(false)
  const contextRequest = useRef(0)
  const [values, setValues] = useState(() => initialDocumentValues(props))
  // La entrada fija presupuesto y tipo: se muestra un encabezado y «Cambiar» vuelve a mostrar la tarjeta.
  const [entryTitle] = useState(() => documentEntryTitle(props))
  const [entryNotes] = useState(() => documentEntryNotes(props))
  const [changingEntry, setChangingEntry] = useState(false)
  const showBudgetType = !entryTitle || changingEntry
  const [originalDeliveryNotes] = useState(() => initialDeliveryNotes(props))
  const [deliveryNotes, setDeliveryNotes] = useState(originalDeliveryNotes)
  // En un alta, los iniciales son una preselección (?remito=), no remitos ya vinculados a la factura.
  const linkedDeliveryNotes = document ? originalDeliveryNotes : []
  const [newFiles, setNewFiles] = useState<UploadedFile[]>([])
  const [paymentOrderProposal, setPaymentOrderProposal] =
    useState<PaymentOrderProposal | null>(null)
  const [paymentOrderPreviewKey, setPaymentOrderPreviewKey] = useState('')
  const [paymentOrderPreviewError, setPaymentOrderPreviewError] = useState('')
  const [paymentOrderPreviewing, setPaymentOrderPreviewing] = useState(false)
  const [paymentOrderBackup, setPaymentOrderBackup] = useState<{
    instruments: PaymentInstrument[]
    allocations: typeof finance.snapshot.paymentAllocations
    values: DocumentFormValues
  } | null>(null)
  const proposalRequest = useRef(0)
  const currentFiles = useRef<UploadedFile[]>([])
  const currentType = useRef(values.tipo)
  const currentClientId = useRef(clientId)
  const [uploading, setUploading] = useState(false)
  const [remove, setRemovedFileIds] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const [savedErrors, setSavedErrors] = useState<Record<string, string>>({})
  // Tras un guardado frenado por destinos sin trabajo, se revisan en vivo: el error sigue a su fila al quitar
  // destinos y se va al elegir el trabajo (o al volver a «Trabajo desconocido» en el heredado).
  const [checkAllocationBudgets, setCheckAllocationBudgets] = useState(false)
  const finance = useDocumentFinance(props)
  const errors =
    checkAllocationBudgets && values.tipo === 'orden_pago'
      ? {
          ...savedErrors,
          ...paymentAllocationBudgetErrors(
            finance.snapshot.paymentAllocations,
            finance.persistedAllocations,
          ),
        }
      : savedErrors
  function setErrors(next: Record<string, string>, checkBudgets = false) {
    setSavedErrors(next)
    setCheckAllocationBudgets(checkBudgets)
  }
  const [assignInvoiceTotal, setAssignInvoiceTotal] = useState(true)
  const [statusPending, setStatusPending] = useState(false)
  const [statusErrors, setStatusErrors] = useState<
    Record<string, InstrumentStatusError>
  >({})
  const statusSubmitting = useRef(false)
  const [initialForm] = useState(() =>
    JSON.stringify({ values, deliveryNotes, selectedBudgetIds }),
  )
  const unlinkedInvoice =
    document?.tipo === 'factura' &&
    values.tipo === 'factura' &&
    !linkedBudgetIds.length &&
    !budgetId &&
    !selectedBudgetIds.length
  const contextReady =
    Boolean(quote) ||
    unlinkedInvoice ||
    hasSelectedBudgetContext(context, selectedBudgetIds)
  const equipment = deliveryNoteEquipment(context, selectedBudgetIds, document)
  const equipmentLabel = contextReady
    ? equipment.ambiguous
      ? 'Equipos diferentes'
      : equipment.name
    : loading
      ? 'Cargando equipo…'
      : selectedBudgetIds.length
        ? 'Volvé a seleccionar el presupuesto'
        : 'Seleccioná un presupuesto'
  const linkedInvoice =
    values.tipo === 'remito' && document?.factura_id
      ? context.facturas.find((invoice) => invoice.id === document.factura_id)
      : undefined
  const selectableInvoices =
    values.tipo === 'remito' &&
    (!document || document.tipo === 'remito') &&
    !linkedInvoice
      ? matchingDeliveryNoteInvoices(context, selectedBudgetIds)
      : []
  const selectedInvoiceId = selectableInvoices.some(
    (invoice) => invoice.id === requestedInvoiceId,
  )
    ? requestedInvoiceId
    : ''
  // La factura elegida para un remito sin facturar (arranca vacía) también se graba al guardar: cuenta como cambio.
  const dirty =
    finance.dirty ||
    newFiles.length > 0 ||
    remove.length > 0 ||
    uploading ||
    selectedInvoiceId !== '' ||
    JSON.stringify({ values, deliveryNotes, selectedBudgetIds }) !== initialForm
  const invoiceBudget =
    values.tipo === 'factura' &&
    values.tipo_comprobante !== 'NC' &&
    selectedBudgetIds.length === 1
      ? context.budgets.find(
          (budget) =>
            budget.id === selectedBudgetIds[0] &&
            budget.presupuesto_estado !== 'anulado',
        )
      : undefined
  const onChangeFiles = useCallback(
    (files: UploadedFile[], pendingList: boolean) => {
      setNewFiles(files)
      currentFiles.current = files
      setUploading(pendingList)
      const request = ++proposalRequest.current
      setPaymentOrderProposal(null)
      setPaymentOrderPreviewError('')
      const pdfs = files.filter((file) =>
        file.nombre_original.toLowerCase().endsWith('.pdf'),
      )
      setPaymentOrderPreviewKey(
        pdfs.length === 1 && files.length === 1 ? pdfs[0].path : '',
      )
      if (
        values.tipo !== 'orden_pago' ||
        pdfs.length !== 1 ||
        files.length !== 1 ||
        pendingList ||
        !clientId
      ) {
        setPaymentOrderPreviewing(false)
        return
      }
      setPaymentOrderPreviewing(true)
      void previewPaymentOrder({ clientId, path: pdfs[0].path })
        .then((result) => {
          if (
            request !== proposalRequest.current ||
            currentType.current !== 'orden_pago' ||
            currentClientId.current !== clientId ||
            currentFiles.current.length !== 1 ||
            currentFiles.current[0]?.path !== pdfs[0].path
          )
            return
          if (result.ok) setPaymentOrderProposal(result.datos)
          else setPaymentOrderPreviewError(result.message)
        })
        .catch(() => {
          if (
            request === proposalRequest.current &&
            currentType.current === 'orden_pago' &&
            currentClientId.current === clientId &&
            currentFiles.current[0]?.path === pdfs[0].path
          )
            setPaymentOrderPreviewError(
              'No se pudo leer el PDF. Podés cargar los datos manualmente.',
            )
        })
        .finally(() => {
          if (request === proposalRequest.current)
            setPaymentOrderPreviewing(false)
        })
    },
    [clientId, values.tipo],
  )
  function setRequestedInvoiceId(invoiceId: string) {
    setSelection((previous) => ({ ...previous, invoiceId }))
  }
  function setSelectedBudgetIds(update: (budgetIds: string[]) => string[]) {
    setSelection((previous) => {
      const budgetIds = update(previous.budgetIds)
      const invoiceId = invoiceCoversBudgets(
        context,
        previous.invoiceId,
        budgetIds,
      )
        ? previous.invoiceId
        : ''
      return { budgetIds, invoiceId }
    })
  }
  function changeField(field: keyof DocumentFormValues, value: string) {
    if (field === 'tipo' && value !== values.tipo) {
      currentType.current = value
      setRequestedInvoiceId('')
      proposalRequest.current += 1
      setPaymentOrderProposal(null)
      setPaymentOrderPreviewError('')
      setPaymentOrderPreviewing(false)
      setPaymentOrderPreviewKey('')
      if (value !== 'orden_pago') currentFiles.current = []
    }
    if (isCreditNote({ ...values, [field]: value }) && !isCreditNote(values))
      setDeliveryNotes((list) =>
        creditNoteDeliveryNotes(list, linkedDeliveryNotes),
      )
    setValues((previous) => ({ ...previous, [field]: value }))
  }
  function changeEntry() {
    flushSync(() => setChangingEntry(true))
    globalThis.document.getElementById('presupuesto')?.focus()
  }
  function applyPaymentOrder(dates: Record<number, string>, replace: boolean) {
    if (!paymentOrderProposal) return
    // En una orden guardada, la base pide motivo si el reemplazo anula medios que ya cuentan.
    if (
      replace &&
      replacementRequiresReason(finance.persistedSnapshot) &&
      !finance.reason.trim()
    )
      return
    const instruments = applyPaymentOrderProposal(
      paymentOrderProposal,
      dates,
      finance.snapshot.paymentInstruments,
      replace,
      () => crypto.randomUUID(),
    )
    if (!instruments) return
    if (replace) {
      setPaymentOrderBackup({
        instruments: finance.snapshot.paymentInstruments,
        allocations: finance.snapshot.paymentAllocations,
        values,
      })
      finance.updateAllocations([])
    }
    finance.updateInstruments(instruments)
    setValues((previous) => ({
      ...previous,
      numero: paymentOrderProposal.number,
      ...(paymentOrderProposal.issuedOn
        ? { fecha: paymentOrderProposal.issuedOn }
        : {}),
      monto: paymentOrderProposal.total,
    }))
    setPaymentOrderProposal(null)
    // La confirmación desaparece: el foco pasa a la forma de deshacer el reemplazo.
    if (replace)
      requestAnimationFrame(() =>
        globalThis.document.getElementById('payment-order-restore')?.focus(),
      )
  }
  function restorePaymentOrderBackup() {
    if (!paymentOrderBackup) return
    finance.updateInstruments(paymentOrderBackup.instruments)
    finance.updateAllocations(paymentOrderBackup.allocations)
    setValues(paymentOrderBackup.values)
    setPaymentOrderBackup(null)
  }

  async function chooseBudget(id: string) {
    const option = options.find((item) => item.id === id)
    const request = ++contextRequest.current
    setSelectedBudgetIds(() => (id ? [id] : []))
    if (
      !option ||
      (option.cliente_id === clientId &&
        context.budgets.some((budget) => budget.id === id))
    ) {
      setLoading(false)
      return
    }
    if (option.cliente_id !== clientId) {
      currentClientId.current = option.cliente_id
      proposalRequest.current += 1
      currentFiles.current = []
      setPaymentOrderProposal(null)
      setPaymentOrderPreviewError('')
      setPaymentOrderPreviewing(false)
      setPaymentOrderPreviewKey('')
      setClientId(option.cliente_id)
      setDeliveryNotes([])
      setRequestedInvoiceId('')
      setNewFiles([])
      setUploading(false)
      finance.reset()
    }
    setLoading(true)
    try {
      const response = await readDocumentContext(option.cliente_id)
      if (request !== contextRequest.current) return
      if (response.ok) {
        setContext(response.datos)
        setMessage('')
      } else {
        setContext(EMPTY_DOCUMENT_CONTEXT)
        setSelectedBudgetIds(() => [])
        setMessage(response.message)
      }
    } catch {
      if (request !== contextRequest.current) return
      setContext(EMPTY_DOCUMENT_CONTEXT)
      setSelectedBudgetIds(() => [])
      setMessage(
        'No se pudieron cargar los documentos del cliente. Volvé a seleccionar el presupuesto.',
      )
    } finally {
      if (request === contextRequest.current) setLoading(false)
    }
  }
  async function changeStatus(
    instrument: PaymentInstrument,
    status: PaymentInstrument['status'],
    settledOn: string | null,
    reason: string,
  ) {
    if (statusSubmitting.current || !document || !finance.version) return
    const showError = (message: string) =>
      setStatusErrors({ [instrument.id]: { message } })
    if (dirty) {
      showError(
        'Guardá los cambios y archivos antes de modificar el estado del medio de pago.',
      )
      return
    }
    statusSubmitting.current = true
    setStatusPending(true)
    setStatusErrors({})
    try {
      const result = await changeInstrumentStatus({
        opId: document.id,
        instrumentId: instrument.id,
        expectedVersion: finance.version,
        status,
        settledOn,
        correctionReason: reason,
      })
      if (!result.ok) {
        const dateError = result.errors?.settledOn
        if (dateError)
          setStatusErrors({ [instrument.id]: { settledOn: dateError } })
        else showError(result.message)
        return
      }
      const refreshed = await readDocumentContext(clientId)
      if (!refreshed.ok) {
        showError(
          'El estado cambió. Volvé a abrir el documento para actualizarlo.',
        )
        return
      }
      const refreshedDocument = refreshed.datos.documentos.find(
        (item) => item.id === document.id,
      )
      const refreshedFinance = refreshed.datos.financeByDocument[document.id]
      if (
        !refreshedDocument ||
        !refreshedFinance ||
        refreshedDocument.financial_version !== result.datos.financialVersion
      ) {
        showError(
          'El documento volvió a cambiar. Volvé a abrirlo antes de continuar.',
        )
        return
      }
      setContext(refreshed.datos)
      finance.synchronize(
        refreshedFinance,
        result.datos.financialVersion,
        refreshedDocument.payment_condition ?? '',
      )
      toast.success('Estado del medio de pago actualizado')
    } catch {
      showError(
        'No se pudo confirmar el estado. Volvé a abrir el documento antes de reintentar.',
      )
    } finally {
      statusSubmitting.current = false
      setStatusPending(false)
    }
  }
  function save(event: React.FormEvent) {
    event.preventDefault()
    if (
      submitting.current ||
      statusSubmitting.current ||
      uploading ||
      loading ||
      !contextReady
    )
      return
    const typeErrors = documentTypeErrors(values)
    if (Object.keys(typeErrors).length) {
      setMessage('Revisá los datos marcados')
      setErrors(typeErrors)
      // Sin tipo no hay encabezado de entrada: la tarjeta «Presupuesto y tipo» está a la vista.
      globalThis.document
        .querySelector<HTMLElement>('#tipo-documento [role="radio"]')
        ?.focus()
      return
    }
    if (finance.replacedInstruments.size && !finance.reason.trim()) {
      const error =
        'Indicá el motivo del reemplazo del cheque antes de guardar.'
      setMessage(error)
      setErrors({ 'finance.correctionReason': error })
      globalThis.document.getElementById('financial-reason')?.focus()
      return
    }
    if (values.tipo === 'orden_pago') {
      const allocations = finance.snapshot.paymentAllocations
      const allocationErrors = paymentAllocationBudgetErrors(
        allocations,
        finance.persistedAllocations,
      )
      const first = allocations.findIndex(
        (_, index) =>
          `finance.paymentAllocations.${index}.budgetId` in allocationErrors,
      )
      if (first >= 0) {
        setMessage('Revisá los datos marcados')
        setErrors({}, true)
        globalThis.document
          .getElementById(
            `payment-allocation-${allocations[first].id ?? first}-budget`,
          )
          ?.focus()
        return
      }
      // La base pide motivo si cambia un pago ya acreditado o retenido, o si se quita, redirige o achica un destino que
      // ya tenía guardado (darle destino a lo que no lo tenía, como «Aplicar todo…», no): se avisa antes y el foco va al
      // motivo.
      if (
        document?.tipo === 'orden_pago' &&
        !finance.reason.trim() &&
        paymentChangesRequireReason(finance.persistedSnapshot, finance.snapshot)
      ) {
        setMessage(PAYMENT_CHANGE_REASON_REQUIRED)
        setErrors({
          'finance.correctionReason': PAYMENT_CHANGE_REASON_REQUIRED,
        })
        globalThis.document.getElementById('financial-reason')?.focus()
        return
      }
    }
    if (values.tipo === 'remito' && equipment.ambiguous) {
      setMessage(AMBIGUOUS_EQUIPMENT_MESSAGE)
      return
    }
    submitting.current = true
    setMessage('')
    setErrors({})
    startTransition(async () => {
      try {
        const invoiceTotal = parseAmountCents(values.monto)
        const defaultInvoiceAllocation =
          !document &&
          assignInvoiceTotal &&
          invoiceBudget &&
          !finance.snapshot.invoiceAllocations.length &&
          invoiceTotal !== null &&
          invoiceTotal > BigInt(0)
            ? {
                budgetId: invoiceBudget.id,
                equipmentId: invoiceBudget.equipmentId,
                equipmentStatus: invoiceBudget.equipmentId
                  ? ('assigned' as const)
                  : ('unknown' as const),
                amount: values.monto,
                historicalSettledAmount: '0',
              }
            : undefined
        const savedDeliveryNotes = isCreditNote(values)
          ? creditNoteDeliveryNotes(deliveryNotes, linkedDeliveryNotes)
          : deliveryNotes
        const replaceDeliveryNotes =
          values.tipo === 'factura' &&
          (document?.tipo !== 'factura' ||
            !sameIds(savedDeliveryNotes, originalDeliveryNotes))
        // Una factura u orden de pago guardada que pasa a otro tipo: la base pide la versión leída y el motivo.
        const typeChangeFinanceInput = typeChangeFinance(
          document?.tipo,
          values.tipo,
          finance.version,
          finance.reason,
        )
        const result = await saveDocument({
          id: document?.id,
          clientId,
          budgets: selectedBudgetIds,
          datos: {
            ...values,
            equipo_id: values.tipo === 'remito' ? (equipment.id ?? '') : '',
          },
          archivos: newFiles,
          quitar: remove,
          ...(replaceDeliveryNotes ? { remitos: savedDeliveryNotes } : {}),
          ...(selectedInvoiceId ? { linkedInvoiceId: selectedInvoiceId } : {}),
          ...(values.tipo === 'orden_pago' || values.tipo === 'factura'
            ? {
                finance: finance.input(
                  values.tipo,
                  values.monto,
                  defaultInvoiceAllocation,
                  values.tipo_comprobante,
                ),
                ...(values.tipo === 'orden_pago'
                  ? { paymentCondition: finance.condition }
                  : {}),
              }
            : typeChangeFinanceInput
              ? { finance: typeChangeFinanceInput }
              : { aplicaciones: [] }),
          cotizacion: quote,
        })
        if (!result.ok) {
          setMessage(result.message)
          setErrors(result.errors ?? {})
          // Los errores de presupuesto o tipo se ven en su tarjeta, aunque la entrada la hubiera ocultado.
          if (result.errors?.budgets || result.errors?.['datos.tipo'])
            setChangingEntry(true)
          return
        }
        toast.success(document ? 'Cambios guardados' : 'Documento guardado')
        router.push(
          result.datos.presupuesto
            ? `/presupuestos/${result.datos.presupuesto}`
            : '/presupuestos',
        )
        router.refresh()
      } catch {
        setMessage(
          'No se pudo guardar. Tus datos y archivos siguen acá para reintentar.',
        )
      } finally {
        submitting.current = false
      }
    })
  }
  return {
    pending,
    equipment,
    equipmentLabel,
    contextReady,
    context,
    selectedBudgetIds,
    setSelectedBudgetIds,
    clientId,
    loading,
    values,
    entryTitle,
    entryNotes,
    showBudgetType,
    changeEntry,
    deliveryNotes,
    setDeliveryNotes,
    linkedDeliveryNotes,
    linkedInvoice,
    selectableInvoices,
    selectedInvoiceId,
    setRequestedInvoiceId,
    invoiceBudget,
    assignInvoiceTotal,
    setAssignInvoiceTotal,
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
    paymentOrderBackup: Boolean(paymentOrderBackup),
    restorePaymentOrderBackup,
    applyPaymentOrder,
    changeField,
    chooseBudget,
    save,
    finance,
    statusPending,
    statusErrors,
    changeStatus,
    /** Cambios o archivos sin guardar: el estado de un medio no se cambia hasta guardarlos. */
    dirty,
    /** Qué se pierde al salir sin guardar, para «¿Salir sin guardar?». */
    lostWork: documentLostWork({
      type: values.tipo,
      savedType: document?.tipo,
      saved: Boolean(document),
      newInstruments: finance.snapshot.paymentInstruments.filter(
        (instrument) => !finance.persistedInstruments.has(instrument.id),
      ).length,
      newFiles: newFiles.length,
    }),
  }
}

export type DocumentFormState = ReturnType<typeof useDocumentForm>
