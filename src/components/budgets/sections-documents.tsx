import { FileText, Plus, Split } from 'lucide-react'
import Link from 'next/link'
import { Fragment } from 'react'
import { ActionsDocument } from '@/components/documents/actions-document'
import { Card } from '@/components/form/card'
import { Button } from '@/components/ui/button'
import { Pill } from '@/components/ui/pill'
import { DOCUMENT_TYPES, type DocumentType } from '@/lib/documents/schemas'
import {
  numberDocument,
  type FileDocument,
  type Document,
  type Invoice,
} from '@/lib/documents/screens'
import { formatCurrency } from '@/lib/format/amounts'
import { formatShortDate, todayArgentina } from '@/lib/format/dates'
import type { FinanceByDocument } from '@/lib/finance/contracts'
import type {
  InvoiceReconciliation,
  InvoiceShare,
} from '@/lib/budgets/invoice-shares'
import { PaymentOrderInstruments } from './payment-order-instruments'
import {
  canRegisterPayment,
  collectionStatusPill,
  documentSummaryParts,
  invoiceTotalParts,
  reconciliationParts,
  shareCollectionStatus,
} from './sections-documents-model'

const TITULOS: Record<DocumentType, string> = {
  orden_compra: 'Órdenes de compra',
  remito: 'Remitos',
  factura: 'Facturas',
  orden_pago: 'Órdenes de pago',
}

export function SectionsDocuments({
  budgetId,
  documentos,
  archivos,
  facturas,
  anulados,
  aplicaciones,
  financeByDocument,
  invoiceShares = {},
  reconciliation = null,
}: {
  budgetId: string
  documentos: Document[]
  archivos: FileDocument[]
  facturas: Invoice[]
  anulados: boolean
  aplicaciones: { op_id: string; factura_id: string; monto_aplicado: number }[]
  financeByDocument: FinanceByDocument
  /** Parte de este trabajo en cada factura vigente (lib/budgets/invoice-shares). */
  invoiceShares?: Record<string, InvoiceShare>
  /** Cuenta que lleva de los saldos de las facturas a «Saldo a cobrar», si no coinciden. */
  reconciliation?: InvoiceReconciliation | null
}) {
  const invoicesById = new Map(facturas.map((invoice) => [invoice.id, invoice]))
  const today = todayArgentina()
  return (
    <div className="flex flex-col gap-4">
      {(Object.keys(DOCUMENT_TYPES) as DocumentType[]).map((tipo) => {
        const list = documentos.filter((item) => item.tipo === tipo)
        const activos = list.filter((item) => !item.deleted_at)
        return (
          <Card
            key={tipo}
            titulo={`${TITULOS[tipo]} · ${activos.length}`}
            compacta
            band={
              tipo === 'factura' && reconciliation ? (
                <p
                  className="text-muted-foreground tabular-nums"
                  data-testid="conciliacion-facturas"
                >
                  <Parts parts={reconciliationParts(reconciliation)} />
                </p>
              ) : undefined
            }
            actions={
              !anulados ? (
                <Button variant="outline" size="sm" asChild>
                  <Link
                    href={`/presupuestos/${budgetId}?nuevo=${tipo}#nuevo-documento`}
                  >
                    <Plus data-icon="inline-start" />
                    Agregar
                    <span className="sr-only"> {DOCUMENT_TYPES[tipo]}</span>
                  </Link>
                </Button>
              ) : undefined
            }
          >
            {list.length ? (
              <ul className="flex flex-col divide-y">
                {list.map((document) => {
                  const invoice = invoicesById.get(document.id)
                  const share = document.deleted_at
                    ? undefined
                    : invoiceShares[document.id]
                  const linkedInvoice = document.factura_id
                    ? invoicesById.get(document.factura_id)
                    : undefined
                  const documentFiles = archivos.filter(
                    (item) => item.documento_id === document.id,
                  )
                  const pagos = aplicaciones.filter(
                    (item) => item.op_id === document.id,
                  )
                  const shareStatus = share
                    ? shareCollectionStatus(
                        share,
                        document.fecha_vencimiento,
                        today,
                      )
                    : null
                  const collection = shareStatus
                    ? collectionStatusPill(shareStatus)
                    : invoice?.estado_cobro
                      ? collectionStatusPill(invoice.estado_cobro)
                      : null
                  const totalParts = invoiceTotalParts(document, invoice, share)
                  return (
                    <li
                      key={document.id}
                      className="py-4 first:pt-0 last:pb-0"
                      data-documento={document.id}
                    >
                      <div
                        className={
                          tipo === 'orden_pago'
                            ? 'grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 gap-y-3 lg:grid-cols-[1.25rem_minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-x-6'
                            : 'flex flex-wrap items-start gap-3'
                        }
                      >
                        <FileText
                          aria-hidden
                          className="mt-0.5 size-5 shrink-0 text-muted-foreground"
                        />
                        <div className="flex min-w-0 flex-1 basis-56 flex-col gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              href={`/documentos/${document.id}`}
                              className="font-medium text-primary hover:underline"
                            >
                              {numberDocument(document)}
                            </Link>
                            {document.deleted_at ? (
                              <Pill>Anulado</Pill>
                            ) : collection ? (
                              <Pill tone={collection.tone}>
                                {collection.text}
                              </Pill>
                            ) : tipo === 'remito' ? (
                              <Pill tone={linkedInvoice ? 'exito' : 'aviso'}>
                                {linkedInvoice ? 'Facturado' : 'Sin facturar'}
                              </Pill>
                            ) : null}
                            {share?.split && share.sharedWith.length ? (
                              <span className="inline-flex min-h-6 flex-wrap items-center gap-x-1 rounded-md border px-2 text-[13px] text-muted-foreground">
                                <Split
                                  aria-hidden
                                  className="mr-0.5 size-3.5 shrink-0"
                                />
                                Compartida con{' '}
                                {share.sharedWith.map((other, index) => (
                                  <Fragment key={other.id}>
                                    {index
                                      ? index === share.sharedWith.length - 1
                                        ? ' y '
                                        : ', '
                                      : null}
                                    {/* En el celular, un área invisible lleva el toque a 44 px de alto sin agrandar la pastilla. */}
                                    <Link
                                      href={`/presupuestos/${other.id}`}
                                      className="relative font-medium whitespace-nowrap text-primary hover:underline max-sm:after:absolute max-sm:after:-inset-x-1 max-sm:after:-inset-y-3.5"
                                    >
                                      {other.number
                                        ? `N° ${other.number}`
                                        : 'otro trabajo'}
                                    </Link>
                                  </Fragment>
                                ))}
                              </span>
                            ) : null}
                          </div>
                          {linkedInvoice ? (
                            <Link
                              href={`/documentos/${linkedInvoice.id}`}
                              className="w-fit break-words text-sm text-primary underline underline-offset-2"
                            >
                              Factura {numberDocument(linkedInvoice)}
                            </Link>
                          ) : null}
                          {tipo === 'orden_pago' ? (
                            <div>
                              {document.monto ? (
                                <p className="text-xl font-semibold tracking-tight tabular-nums text-foreground">
                                  {formatCurrency(document.monto)}
                                </p>
                              ) : null}
                              <p className="text-xs text-muted-foreground">
                                {document.fecha
                                  ? `Emitida el ${formatShortDate(document.fecha)}`
                                  : 'Sin fecha de emisión'}
                              </p>
                            </div>
                          ) : (
                            <div className="flex flex-col gap-0.5">
                              <p className="text-sm text-muted-foreground">
                                <Parts
                                  parts={documentSummaryParts(
                                    document,
                                    invoice,
                                    share,
                                  )}
                                  separator=" · "
                                />
                              </p>
                              {totalParts.length ? (
                                <p className="text-xs text-muted-foreground">
                                  <Parts parts={totalParts} separator=" · " />
                                </p>
                              ) : null}
                            </div>
                          )}
                          {document.periodo_desde || document.periodo_hasta ? (
                            <p className="text-sm text-muted-foreground">
                              Período{' '}
                              {document.periodo_desde
                                ? formatShortDate(document.periodo_desde)
                                : '—'}{' '}
                              –{' '}
                              {document.periodo_hasta
                                ? formatShortDate(document.periodo_hasta)
                                : '—'}
                            </p>
                          ) : null}
                          {pagos.length ? (
                            <p className="text-xs text-muted-foreground">
                              Facturas que paga (incluye importes por
                              acreditar):{' '}
                              {pagos
                                .map((pago) => {
                                  const item = documentos.find(
                                    (item) => item.id === pago.factura_id,
                                  )
                                  return `${item ? numberDocument(item) : 'factura vinculada'} (${formatCurrency(pago.monto_aplicado)})`
                                })
                                .join(', ')}
                            </p>
                          ) : null}
                          {document.notas ? (
                            <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                              {document.notas}
                            </p>
                          ) : null}
                          <ul className="flex flex-wrap gap-x-4 gap-y-1">
                            {documentFiles.map((archivo) => (
                              <li
                                key={archivo.id}
                                className="min-w-0 max-w-full"
                              >
                                <a
                                  href={`/documentos/archivos/${archivo.id}`}
                                  target="_blank"
                                  className="block truncate text-xs text-primary underline underline-offset-2"
                                >
                                  {archivo.nombre_original}
                                </a>
                              </li>
                            ))}
                          </ul>
                        </div>
                        {tipo === 'orden_pago' ? (
                          <div className="col-span-2 min-w-0 border-t pt-3 lg:col-span-1 lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:border-l lg:border-t-0 lg:py-0 lg:pl-6">
                            <PaymentOrderInstruments
                              opId={document.id}
                              financialVersion={document.financial_version}
                              instruments={
                                financeByDocument[document.id]
                                  ?.paymentInstruments ?? []
                              }
                              orderVoided={
                                Boolean(document.deleted_at) || anulados
                              }
                            />
                          </div>
                        ) : null}
                        <div
                          className={
                            tipo === 'orden_pago'
                              ? 'col-span-2 flex flex-wrap items-start gap-2 lg:col-span-1 lg:col-start-2'
                              : 'flex flex-wrap items-start gap-2'
                          }
                        >
                          {!document.deleted_at ? (
                            <>
                              <Button variant="ghost" size="sm" asChild>
                                <Link href={`/documentos/${document.id}`}>
                                  Editar
                                </Link>
                              </Button>
                              {tipo === 'remito' &&
                              !linkedInvoice &&
                              !anulados ? (
                                <Button variant="outline" size="sm" asChild>
                                  <Link
                                    href={`/presupuestos/${budgetId}?nuevo=factura&remito=${document.id}#nuevo-documento`}
                                  >
                                    Facturar
                                  </Link>
                                </Button>
                              ) : null}
                              {canRegisterPayment(document, invoice, share) &&
                              !anulados ? (
                                <Button variant="outline" size="sm" asChild>
                                  <Link
                                    href={`/presupuestos/${budgetId}?nuevo=orden_pago&factura=${document.id}#nuevo-documento`}
                                  >
                                    Registrar pago
                                  </Link>
                                </Button>
                              ) : null}
                            </>
                          ) : null}
                          <ActionsDocument
                            id={document.id}
                            anulado={Boolean(document.deleted_at)}
                            financialVersion={
                              ['factura', 'orden_pago'].includes(document.tipo)
                                ? document.financial_version
                                : undefined
                            }
                          />
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                Todavía no hay {TITULOS[tipo].toLowerCase()}.
              </p>
            )}
          </Card>
        )
      })}
    </div>
  )
}

const MONEY = /(\$[\s\u00a0]-?[\d.]+,\d{2})/

/** Une las partes con el separador; cada importe va entero en un renglón, sin cortar entre «$» y el número. */
function Parts({
  parts,
  separator = ' ',
}: {
  parts: string[]
  separator?: string
}) {
  return parts.map((part, index) => (
    <Fragment key={index}>
      {index ? separator : null}
      {part.split(MONEY).map((piece, position) =>
        position % 2 ? (
          <span key={position} className="whitespace-nowrap">
            {piece}
          </span>
        ) : (
          piece
        ),
      )}
    </Fragment>
  ))
}
