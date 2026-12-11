# Órdenes de pago: desglose visible y lectura del PDF

## Objetivo

En el detalle del presupuesto, cada orden de pago muestra sus medios, importes, fechas y estados. El personal puede acreditar o rechazar un cheque desde esa lista. Al adjuntar una orden nueva, el sistema propone los datos que reconoce en el PDF para revisión antes de guardar.

## Evidencia y alcance

La orden activa de la captura ya tiene un cheque pendiente de $4.702.543,40 con vencimiento el 04/12/2026 y una retención confirmada de $863.456,60. La sección del presupuesto solo muestra el total de la OP y su destino; por eso parece necesario volver a descargar el PDF. Otro PDF real contiene tres cheques de $1.346.194,00, $1.346.194,00 y $1.346.192,00 con fechas diferentes. Los dos formatos tienen texto extraíble, pero uno usa separadores argentinos y el otro separadores ingleses. El primer archivo incluye una copia interna y certificados de retención: la lectura debe evitar contar dos veces las filas repetidas.

## Vista y acciones

La sección de órdenes de pago muestra debajo de cada OP una lista compacta por medio: tipo, referencia cuando exista, importe, vencimiento o fecha programada, fecha efectiva y estado. Los medios de una OP anulada se ven como historial sin acciones. Un cheque pendiente ofrece «Acreditar» y «Rechazar» en su propia fila. La acreditación pide la fecha efectiva; el rechazo pide motivo. Las acciones usan la versión financiera cargada en la página y la RPC existente `change_payment_instrument_status`, actualizan la vista al terminar y muestran errores junto a la fila. El vencimiento impreso nunca se interpreta como acreditación.

La referencia visual es `docs/diseno/referencias/21-payment-order-list.png`: en escritorio, datos del documento a la izquierda y medios a la derecha dentro de la misma fila; en móvil, las columnas se apilan. Se conserva el borde fino, la tipografía y la densidad del listado actual. Las acciones aparecen junto al cheque pendiente y el divisor existente separa órdenes, sin tarjetas nuevas dentro de la tarjeta.

## Lectura asistida

Después de subir un PDF para una OP, un servicio del servidor lee el archivo privado con la sesión staff y extrae texto. Dos analizadores acotados reconocen los formatos reales IEB y JMB. Devuelven número, emisión, importe total, medios y advertencias; los importes se normalizan a centavos exactos. El analizador IEB deduplica sus dos copias y separa el eCheq de las retenciones. El analizador JMB registra cada cheque con su fecha y la retención indicada. Un PDF sin texto o con formato desconocido produce una explicación clara y permite seguir con carga manual.

La propuesta aparece como vista previa editable en el formulario. Se aplica solo cuando el usuario la confirma; no reemplaza medios ya registrados ni marca cheques como acreditados. Antes de aplicarla se comprueba la suma de los medios contra el total de la OP y se avisa de cualquier diferencia. Los medios propuestos se distribuyen mediante el flujo financiero existente; el usuario conserva la decisión sobre el trabajo y la factura de destino. Para documentos existentes, la lista muestra los datos estructurados actuales; una lectura posterior del PDF debe requerir una acción explícita y revisión para evitar duplicados.

## Límites y verificación

La extracción se limita a texto seleccionable de los dos formatos comprobados. No se infieren fechas de cobro, fondos acreditados ni destinos a partir de una fecha impresa. El archivo permanece en Storage privado. Las pruebas usan muestras anonimizadas de texto y cubren duplicados, formatos de importes, fechas, totales, fallo de lectura, OP anuladas y cambios de estado con versión desactualizada. La vista se verifica en escritorio y móvil, y el circuito financiero existente conserva sus pruebas.

## Cierre de implementación

Se implementó la vista de medios en el presupuesto, la acreditación/rechazo de cheques desde su fila y la propuesta de importes y fechas al subir un PDF nuevo. Las propuestas solo se aplican tras confirmación; cheques quedan pendientes y cada retención requiere fecha efectiva. Los reemplazos financieros piden motivo y cuentan con restauración completa de medios, destinos y cabecera. La lectura se limita a 10 MB, 8 páginas y 100.000 caracteres, procesa páginas en serie y libera los recursos del PDF. `unpdf` está en dependencias de producción.

Verificación final: `npm run check` verde (717 unitarias, 20 históricas, 1 prueba de funciones DB, 106 definiciones SQL); pruebas E2E de acreditación/rechazo en el presupuesto 1/1; parser probado contra las dos órdenes reales, además de fixtures sintéticos. El build pasó tras integrar el lector; el build de cierre después de mover `unpdf` a dependencia de producción no pudo repetirse en este entorno: Turbopack chocó con la restricción de proceso/puerto y el fallback Webpack no resolvió `fonts.googleapis.com`. No se agregaron PDFs reales al repo y no se escribieron datos en producción. La vista previa de extracción no tiene un E2E de navegador dedicado.
