# Circuito financiero: referencia de formularios

Modo Operate. Extensión del formulario de documentos existente; conservar DESIGN.md, Inter, neutros fríos, índigo, hoja plana y controles del sistema. No reemplazar el mundo visual ni reparar drift global.

Referencia generada `referencias/19-payment-instruments.png`, con capturas vigentes de Documentos móvil y Empresa escritorio como restricciones. Prompt y refinamiento: `referencias/19-payment-instruments.prompt.txt`. Datos y banco de ejemplo son sintéticos, no registros de base.

## Composición

La cabecera y el contexto del trabajo mantienen su jerarquía; datos generales y comprobante conservan el comportamiento existente. La condición de pago es un campo de texto. La sección Medios de pago contiene filas editables de medio, importe, estado y fecha efectiva; el cheque expone referencia, banco de texto libre y vencimiento manual. Acción Agregar medio y eliminación visible, coherentes con la grilla de ítems. Cada medio es una tarjeta encabezada por su rótulo real («Cheque N° 12345678 · Banco Nación · $ 500.000,00», «Retención · $ 100.000,00»; un cheque sin número es «Cheque nuevo» y, sin importe, el rótulo lleva su posición), el mismo que lo nombra en el destino del cobro (`paymentInstrumentLabels` en `src/lib/finance/labels.ts`).

Aplicación del cobro se presenta aparte: cada porción identifica medio, trabajo, factura opcional e importe. Medios, destinos y distribución de factura ocupan todo el ancho de la hoja (título arriba) y cada destino va en dos líneas (medio e importe; trabajo y factura) para que el trabajo y el número de factura se lean enteros. El disponible de cada factura se calcula sin esta orden, así que es el mismo en todas las filas, y se resume una sola vez por factura y trabajo en «Disponible en las facturas» (disponible sin esta orden, lo que aplica esta orden con lo por acreditar aparte, y lo que queda). No se llama «saldo»: lo por acreditar ya ocupa lugar en la factura, pero el saldo de la ficha y de Inicio lo descuenta recién cuando se acredita. Sin factura es un destino del mismo instrumento; al aplicar un anticipo posteriormente no se crea otro cobro. Totales juntos: importe de OP, cancelado, cheques pendientes; debajo dinero acreditado y retenciones por separado. Las filas se apilan en móvil, con etiquetas visibles, controles de al menos 44px y tipografía legible, permitiendo scroll vertical. Barra de acciones existente; sin comprimir todo el formulario en un viewport.

El importe de cabecera se conserva al abrir una OP y se edita por separado: cambiar medios o destinos no lo reemplaza. Para guardar, la suma de medios no anulados debe coincidir con esa cabecera. Los destinos pueden sumar menos; el remanente sigue siendo dinero del cliente sin asignar. Una diferencia de conciliación mantiene campos y archivos para corregirla.

## Verdad funcional sobre detalles de la generación

- El select de estado de Transferencia móvil aparece etiquetado por error «Importe» en la imagen; debe decir Estado.
- Retenciones confirmadas también necesitan su fecha efectiva. La condición 30/45/60 no genera un calendario ni fechas de cheques.
- Un cheque pendiente no integra cancelado, dinero acreditado ni anticipo cobrado. La opción Sin factura indica su destino previsto; la etiqueta y desglose deben distinguir el importe todavía pendiente.
- El resumen separa dinero y retenciones, ambos cancelan. Legados sin medio identificado se muestran aparte cuando existan; no se inventa efectivo.
- El banco es entrada libre, sin catálogo inventado. Las acciones sobre instrumentos persistidos y las correcciones usan los flujos/versiones aprobados; la imagen muestra composición de alta, no todas las interacciones.
- Mantener las secciones de contexto, archivos y datos existentes que queden fuera del recorte. No copiar etiquetas artificiales o datos de ejemplo al producto ni a seeds.

## Distribución de factura

Referencia `referencias/22-invoice-allocations.png`, sobre el formulario móvil de documentos y la hoja de Empresa actual; prompt en `.prompt.txt`. Es un recorte de la sección nueva, no un reemplazo de contexto, archivos ni datos de factura. Mantener navegación real de Presupuestos/Documentos: Configuración aparece seleccionada por error en el ejemplo generado. Las cabeceras cortadas del recorte no se reproducen en el código.

La sección reúne trabajo, grúa e importe en una tarjeta por distribución con eliminación visible en su encabezado; en escritorio el trabajo va en su propia línea y la grúa y el importe debajo, para que el asunto y el nombre de la grúa se lean enteros; en móvil, etiquetas y campos apilados. Mostrar total documental, distribuido y remanente Sin distribuir con sumas exactas. El remanente se persiste como porción explícita con trabajo nulo y equipo desconocido, no se reparte automáticamente. Propuesta de trabajo/equipo actual solo en altas nuevas de trabajo único, siempre visible. Editar legados conserva desconocido hasta elección explícita. Sin equipo y Equipo desconocido son opciones distintas.

En facturas históricas, añadir por fila el importe de cancelación histórica atribuida, con total conocido protegido y motivo de corrección al cambiarlo; no distribuir cobros proporcionalmente al facturado. En otras facturas no se muestra ni crea ese campo. Errores de suma/importes asociados a filas y un resumen accesible; conservar el resto del formulario y archivos ante un fallo.

## Resumen del trabajo

Referencia generada `referencias/20-budget-financial-summary.png`, desde la captura vigente del presupuesto (`/tmp/equipos-2026-11-04-evidence/presupuesto-escritorio.png`), contrastada con `BudgetPage`, DESIGN.md y los componentes actuales. Prompt en el archivo hermano `.prompt.txt`.

Mantener banda, ficha y secciones de documentos. Sustituir los cinco indicadores equivalentes por un resumen financiero único: Facturado, Cancelado y Saldo; debajo, dinero acreditado, retenciones y, si existen, cancelaciones anteriores sin medio identificado. Anticipos y cheques pendientes tienen una línea propia. Los contadores documentales se reúnen en una línea secundaria, conservando sus etiquetas. En móvil, importes apilados o alineados en pares, sin scroll horizontal de página. No copiar el estado pagado de la factura de la captura original si tiene saldo.

El caso ilustrado usa factura de 1.000.000, cancelación de 400.000 (350.000 de dinero + 50.000 de retención), saldo 600.000 y cheque pendiente de 300.000. Son datos sintéticos de composición. Si el saldo asignado es negativo, usar «Crédito a favor». Si falta reparto monetario, mostrar «Saldo pendiente de distribución» y explicar qué factura/cobro resolver; no sustituir por cero ni ocultar los importes conocidos. Equipo desconocido por sí solo no vuelve indeterminado un saldo de trabajo.

El total reconocido del trabajo incluye anticipos asignados. Cuando los haya, aclarar «Incluye anticipos» junto a Cancelado; la línea Anticipos sin aplicar es un desglose, no otro importe que se suma a Cancelado. Aplicarlos a una factura conserva el total recibido y disminuye ese desglose. Un cheque pendiente con destino sin factura no es un anticipo ya cobrado.

«Aplicar anticipo» usa únicamente un instrumento y una asignación de OP existentes, conservando sus IDs. El crédito histórico protegido de una factura anulada no tiene esos registros: mostrar su factura de origen y enlazar a revisarla/restaurarla, sin crear OP ni medio ficticio. No presentar una transferencia de ese cobro histórico a otra factura como si estuviera implementada; se conserva la fuente protegida original.

En la tarjeta Facturas del trabajo, una factura repartida entre trabajos muestra primero la parte de este trabajo y su saldo atribuido («Este trabajo $ 600.000,00 · Saldo $ 600.000,00»), con la misma cuenta que «Saldo a cobrar» (`src/lib/budgets/invoice-shares.ts`), y debajo, como dato secundario, el total y el saldo de la factura completa. La marca «Compartida con N° …» enlaza a los otros trabajos. El estado de cobro y «Registrar pago» siguen la parte del trabajo: la orden de pago nueva precarga el saldo de esa parte (no el de toda la factura) y avisa que la factura es compartida. Si los saldos de las facturas no dan el saldo a cobrar (pagos sin factura), una franja al pie de la tarjeta muestra la cuenta: «Saldos de facturas − pagos sin factura = saldo a cobrar». Las facturas de un solo trabajo se ven igual que antes.

Las acciones de acreditar/rechazar sobre un documento guardado deben conservar el formulario. Si hay cambios o archivos sin guardar, pedir guardarlos antes de ejecutar la acción, sin descartarlos ni refrescar silenciosamente. En el formulario de la orden van en una franja propia de cada medio («Estado del cheque · se aplica al confirmar») y cada una pide confirmación en el lugar, como en la ficha: fecha para acreditar, motivo para rechazar o revertir. Usar la versión que la pantalla recibió; al completar una acción y refrescar un formulario limpio, inicializar desde el nuevo contexto. Anular/restaurar documentos financieros pide motivo en la confirmación existente, incluyendo deshacer; evitar el deshacer antiguo que reenvía una versión anterior.

## Facturación por grúa

Referencia `referencias/21-equipment-revenue.png`, generada con la ficha actual para el shell y la grilla vigente de Presupuestos para tabla/filtros. Prompt en `.prompt.txt`. La captura antigua de grilla no contiene las entradas más recientes del sidebar; la navegación real actual prevalece.

Página Operate de consulta, sin banda de ficha ni gráficos. Título y descripción, filtros Desde/Hasta, total del período con recuento único de facturas, tabla de grúa/facturas/facturado con IVA. Reutilizar el marco plano de listado: filtros, resultados y pie comparten contorno cuando convenga al componente existente. Equipos inactivos siguen presentes. Grupos Sin equipo, Equipo desconocido y Sin distribuir distintos. Recuentos por grupo no son sumables; explicar la diferencia junto a la tabla. Sin fecha se presenta separado y fuera del total filtrado, con acceso a los comprobantes que requieren revisión. Revisar facturas conduce a comprobantes reales editables, nunca un botón sin destino.

La referencia conserva una tabla de tres columnas en móvil; si importes largos no caben, apilar cada fila con etiquetas visibles siguiendo la grilla existente. Mínimo táctil 44px. Fecha nativa, filtrado real, enlaces de revisión con foco claro. Los ejemplos son sintéticos; no introducir registros ni fechas de ejemplo al producto. Carga, error y vacío deben conservar el mismo marco.

## Verificación

El corte de resumen y ciclo de vida (4a) se verificó en `32d8360`: desktop 1200×805, móvil 390×844 y máximo permitido también a 768/1024. Capturas cargadas y abiertas: `verificaciones/2026-11-05-financial-summary/`. E2E real cubre importes separados, crédito, indeterminación, anular/restaurar con motivo, formulario obsoleto y foco con teclado. Dos rondas acotadas: corrección de nombres completos/foco y adaptación por espacio disponible; detector manual una vez sin hallazgos.

El 10/11 se recuperó el corte 4b en `e8c8e14`. Lint/typecheck, 660 unitarias y 20 históricas verdes. Playwright completo: 105/106; único fallo de selector en el caso nuevo corregido, con cheques/distribución y los dos casos pendientes posteriormente verdes. Se verificó conciliación fallida sin pérdida de archivo, reaplicación desde factura anulada con los mismos IDs y enlace del histórico protegido.

SPEC PASS tras `9dda36f`: editar recupera capacidad propia sin contar de más y un cheque terminal se reemplaza conservando evidencia, con nuevo ID y motivo. Foco Playwright 5/5, 9 unitarias afectadas, lint y tipos verdes. Calidad APPROVED tras `85c3ae7`: revertir cambios recupera las acciones del cheque y una fecha futura marca y enfoca su campo; caso focal 1/1. Capturas cargadas y abiertas en `verificaciones/2026-11-05-financial-forms/`; detector acotado sin hallazgos. El runner eliminó su stack, recursos y bloqueo. Sin cambios persistentes ni publicación financiera. El reporte y la revisión visual/documental fresca final quedan en Task 5.

Captura desktop/móvil con datos descartables, estados vacío/error/carga y cheque pendiente/acreditado; una ronda batched, un lote de correcciones y confirmación acotada. Revisar importes largos, foco/etiquetas, filas dinámicas y conservación de archivos. Traspasos frescos de revisión visual y documentación al terminar.
