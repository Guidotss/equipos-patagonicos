# Document Save Operations Implementation Plan

> **For agentic workers:** Execute the tasks in this plan in order and verify each outcome before continuing.

**Goal:** Separar los caminos de guardado de documentos sin modificar la API pública ni las reglas existentes.

**Architecture:** La Server Action seguirá autenticando, validando, traduciendo errores y revalidando rutas. Un módulo interno recibirá el cliente de Supabase y el dato ya validado para ejecutar la operación correspondiente: actualización, remito vinculado, aprobación con orden de compra o alta común. La base conservará las transacciones y reglas actuales.

**Tech Stack:** Next.js 16 Server Actions, TypeScript, Supabase y Vitest.

---

### Task 1: Cubrir las decisiones con pruebas

**Files:**

- Create: `src/lib/documents/test/save.test.ts`

- [x] Probar que una factura existente sin presupuesto puede editarse y que la RPC no recibe `p_presupuestos`.
- [x] Probar que un documento existente de otro cliente se rechaza antes de escribir.
- [x] Probar que un documento que no es factura y queda sin presupuesto se rechaza antes de escribir.
- [x] Probar que un remito existente usa la RPC atómica de vinculación.
- [x] Ejecutar `npm test -- src/lib/documents/test/save.test.ts` y comprobar que falla porque falta el módulo nuevo.

### Task 2: Extraer las operaciones internas

**Files:**

- Create: `src/lib/documents/save.ts`
- Modify: `src/app/(app)/documentos/actions.ts`

- [x] Definir `saveDocumentRecord(client, input)` con `input` tipado desde `schemaSaveDocument`.
- [x] Separar `updateDocument`, `updateRegularDocument` y `createDocument` para que cada camino tenga sus controles propios.
- [x] Mantener los parámetros de las RPC, las consultas de pertenencia, las validaciones y las excepciones existentes.
- [x] Dejar `saveDocument` como límite público de autenticación, validación, errores y revalidación.
- [x] Ejecutar las pruebas de Task 1 y comprobar que pasan.

### Task 3: Verificar el comportamiento del proyecto

**Files:**

- Modify: `docs/superpowers/plans/2026-12-04-document-save-operations.md` para marcar las tareas terminadas.

- [x] Ejecutar lint, typecheck, pruebas unitarias y `git diff --check`.
- [x] Ejecutar la integración completa en un Supabase descartable.
- [x] Revisar el diff para confirmar que no cambiaron contratos de cliente ni parámetros de base.

Verificación: 61 archivos y 685 pruebas unitarias aprobados; integración: 483 aprobadas y 9 omitidas; lint, TypeScript y build de producción con Webpack aprobados. La corrida completa de Playwright aprobó 109 casos y detectó dos expectativas de texto anteriores al cambio; la repetición de los dos archivos afectados aprobó sus cinco casos, incluidos los dos que la corrida completa no había ejecutado. `npm run check` llega hasta `db:functions:check`, que informa diferencias preexistentes entre los archivos de definiciones SQL y las migraciones; esta extracción no modifica SQL.
