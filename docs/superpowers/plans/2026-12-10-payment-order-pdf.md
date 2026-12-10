# Payment Order PDF Assistance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mostrar y actualizar cada medio de pago desde el presupuesto y proponer medios al cargar órdenes de pago PDF de los dos formatos comprobados.

**Architecture:** La ficha lee `financeByDocument` ya disponible y usa la RPC financiera existente para cambiar estados con versión capturada. Una acción staff lee exclusivamente el PDF recién subido del cliente, extrae texto con `unpdf` y ejecuta analizadores puros IEB/JMB; la propuesta se confirma en el formulario y pasa por su validación financiera actual.

**Tech Stack:** Next.js 16 App Router y Server Actions, React 19, TypeScript, Supabase Storage/RPC, unpdf, Vitest y Playwright.

**Diseño:** `docs/plans/2026-12-10-payment-order-pdf-design.md`.

---

## Task 1: Desglose de pagos en presupuestos

**Files:** modificar `src/app/(app)/presupuestos/[id]/page.tsx`, `src/components/budgets/sections-documents.tsx`; crear `src/components/budgets/payment-order-instruments.tsx` y `src/components/budgets/test/payment-order-instruments.test.ts` (modelo puro; Vitest solo incluye `src/**/test/*.test.ts`).

- [x] Escribir prueba del modelo de filas con OP activa que tiene cheque pendiente y retención confirmada, y OP anulada. La lista debe mostrar importes, vencimientos y estados; solo la activa ofrece acciones. Ejecutar `npx vitest run --project unit src/components/budgets/test/payment-order-instruments.test.ts` y comprobar que falla por función ausente.
- [x] Pasar `contexto.financeByDocument` al listado y renderizar `PaymentOrderInstruments` para OP. Usar `formatFinancialAmount`, `formatShortDate` y etiquetas en español. Mantener orden estable, cero duplicados y ancho móvil sin desbordes.
- [x] Repetir la prueba focalizada y `npm run typecheck`; corregir únicamente errores introducidos.
- [x] Guardar con `git add -A` y `git commit -m "feat: show payment order instruments on budgets"`.

## Task 2: Acciones por cheque desde el listado

**Files:** modificar `src/components/budgets/payment-order-instruments.tsx`, `src/app/(app)/presupuestos/[id]/page.tsx`; crear `src/components/budgets/payment-order-status.tsx` y `src/components/budgets/test/payment-order-status.test.ts` para helpers de estado y fecha.

- [x] Probar que un cheque pendiente abre la edición de fecha efectiva y ofrece acreditar/rechazar, mientras uno acreditado o una OP anulada no ofrece esas acciones. La fecha impresa en el PDF solo se usa como vencimiento.
- [x] En componente cliente, llamar `changeInstrumentStatus` con `opId`, `instrumentId`, `expectedVersion` obtenido al renderizar, `status`, `settledOn` y `correctionReason`; bloquear doble envío. Mostrar errores por fila, refrescar con `router.refresh()` tras éxito y avisar si la versión quedó obsoleta.
- [x] Verificar unidad, `npm run typecheck` y el E2E financiero focalizado; guardar commit `feat: settle checks from budget details`.

## Task 3: Analizadores puros de texto

**Files:** crear `src/lib/documents/payment-order-extraction.ts`, `src/lib/documents/test/payment-order-extraction.test.ts`, `tests/fixtures/payment-orders/ieb.txt` y `tests/fixtures/payment-orders/jmb.txt` con texto sintético que conserve la estructura de las muestras sin datos privados.

- [x] Escribir pruebas rojas para IEB (copia repetida, eCheq, dos retenciones y total), JMB (tres cheques de fechas distintas y retención), número argentino/inglés y documento no reconocido. La suma se hace en centavos enteros con `parseDecimalCents` y serialización decimal; ninguna fecha de vencimiento genera acreditación.
- [x] Implementar `extractPaymentOrder(text): PaymentOrderProposal | null`. Separar identificación de formato, lectura de filas y conciliación. Deduplicar la copia interna de IEB por identidad de cheque y retención, sin colapsar instrumentos distintos del mismo importe.
- [x] Ejecutar `npx vitest run --project unit src/lib/documents/test/payment-order-extraction.test.ts` y `npm run typecheck`; guardar commit `feat: parse supported payment order text`.

## Task 4a: Leer PDF privado con sesión staff

**Files:** modificar `src/app/(app)/documentos/actions.ts`; crear `src/lib/documents/payment-order-pdf.ts` y `src/lib/documents/test/payment-order-pdf.test.ts`.

- [ ] Probar acción staff de lectura: validar UUID de cliente y ruta Storage dentro de su carpeta, PDF de hasta 10 MB y límite de páginas; rechazar formato desconocido con mensaje de carga manual. Descargar con cliente de sesión, usar `getDocumentProxy(new Uint8Array(buffer))` y `extractText(pdf, { mergePages: true })`, y pasar texto al analizador puro.
- [ ] La acción `previewPaymentOrder` recibe solo `clientId` y `path`, ejecuta `requireStaff` antes de descargar, valida pertenencia de la ruta y devuelve `Result<PaymentOrderProposal>` sin texto crudo ni URL firmada. Probar que entradas inválidas no acceden a Storage.
- [ ] Verificar unidad, tipado y build; guardar commit `feat: read private payment order PDF for preview`.

## Task 4b: Propuesta revisable en el formulario

**Files:** modificar `src/components/documents/document-attachments-section.tsx`, `src/components/documents/document-form.tsx`, `src/components/documents/use-document-form.ts`, `src/components/documents/use-document-finance.ts`; crear `src/components/documents/payment-order-proposal.tsx` y pruebas de modelo en `src/components/documents/test/*.test.ts`.

- [ ] Tras `onChangeFiles`, solicitar propuesta para un único PDF nuevo de OP, con control de respuesta obsoleta. Mostrar número, emisión, total, medios, suma y advertencias. «Aplicar datos» copia a `values` y `finance.snapshot` solo al confirmar; si hay medios existentes, pedir revisión explícita y conservarlos por defecto. Nunca crear instrumento acreditado a partir de la fecha impresa.
- [ ] Los datos propuestos de retenciones conservan fecha efectiva vacía: la vista avisa que el personal debe completarla en «Medios de pago» antes de guardar. El destino trabajo/factura se selecciona en «Aplicación del cobro» existente.
- [ ] Probar aplicación de propuesta, formato desconocido, error de red, archivo quitado y suma distinta; verificar `npm run check`, `npm run build`, E2E financiero y vistas 390/1200 px. Guardar commit `feat: propose payment details from uploaded PDF`.

## Task 5: Revisión final

- [ ] Ejecutar `git diff --check`, `npm run check` y pruebas focalizadas del circuito de documentos/presupuestos. Revisar accesibilidad de controles y foco tras acciones.
- [ ] Inspeccionar que las dos muestras reales producen las propuestas esperadas, sin persistir ni copiar los PDFs privados al repositorio.
- [ ] Documentar límites de formatos y cierre en `docs/plans/2026-12-10-payment-order-pdf-design.md`; guardar commit final si hay cambios.
