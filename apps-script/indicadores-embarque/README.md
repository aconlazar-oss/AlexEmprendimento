# Indicadores de embarque · Control Tower · Shalom · Agencia HUACHIPA CO

Módulo nuevo `?vista=indicadores-embarque`. Son dos archivos que se agregan al proyecto de Apps Script. No cambian ningún módulo existente.

| Archivo | Qué es |
|---|---|
| `IndicadoresEmbarque.gs` | Servidor: PIN, sincronización, cálculo de indicadores. Todo lleva el prefijo `emb` para no chocar con tus funciones. |
| `IndicadoresEmbarque.html` | Página: registro en rampa (celular o PDA) y dashboard. |

## 1. Qué reutiliza de los módulos existentes

No tuve acceso al código de Control Tower. La web app no se abre desde mi entorno, y en Drive solo encontré un proyecto de Apps Script sin título. Por eso el módulo se conecta a lo que ya existe mediante el bloque `EMB_CFG`, al inicio del `.gs`:

| Necesita | De dónde lo toma | Qué revisar |
|---|---|---|
| Lista de unidades (hora, destino, unidad, rampa, estado, productos, flete) | La misma fuente que la **Pantalla de Salidas**. `EMB_CFG.SALIDAS.FUNCION` = nombre de la función que ya alimenta `?vista=salidas`. Si se deja vacío, lee la hoja `EMB_CFG.SALIDAS.HOJA`. | El nombre de esa función o de la hoja. Las columnas se reconocen por nombre, con o sin tildes (`Hora`, `Unidad`/`Placa`, `Rampa`, `Estado en Shalom`, etc.). |
| PIN | `EMB_CFG.PIN.FUNCION` = la función con que **Descargas** valida su PIN (debe devolver `true` o `{ok:true}`). Si se deja vacío, usa la propiedad del script `EMB_PIN`. | El nombre de la función de Descargas, o crea la propiedad. |
| Lista de colaboradores | Hoja `Personal` (columna `Colaborador`), o la función o libro que use Descargas. | Ajusta `EMB_CFG.PERSONAL`. Por ejemplo, el libro *Rol Embarque - Programación (vigente)* tiene una hoja `Personal` con la columna `Colaborador`: basta poner su ID en `PERSONAL.SPREADSHEET_ID`. |
| Estilo visual | Variables CSS al inicio del `.html` (`--bg`, `--acc`, etc.). | Copia los colores o la fuente de tus otras vistas. Si tienen un archivo de estilos compartido, inclúyelo ahí. |
| Turnos | `EMB_CFG.TURNOS` (por defecto Día 07:00–19:00 y Noche 19:00–07:00). | Pon tus horarios reales. |

**Ojo con la hora programada.** Para el % de salida a tiempo uso la columna **Hora** de la Pantalla de Salidas como hora programada. No pude confirmar qué guarda esa columna. Si es la hora en que se registró la unidad o la hora real de salida (y no la programada), avísame: el indicador saldría mal.

También tomé el **cierre de la carga** como la hora de salida real. Si la Pantalla de Salidas registra cuándo la unidad sale de verdad, conviene usar ese dato.

## 2. Hojas nuevas

Se crean solas la primera vez que se abre la vista (o ejecutando `embSetup()`). Si faltan columnas, se agregan al final sin borrar nada.

**EMB_Cargas** (una fila por unidad):
`ID_Carga, Fecha_Turno, Turno, Unidad, Destino, Rampa, Hora_Programada, Esquema, Lider, Rol_1, Persona_1, Rol_2, Persona_2, Rol_3, Persona_3, N_Personas, Estado, Inicio, Cierre, Coolers, Narrow, Segregacion, Pallets, Min_Pausa, Min_Carga, Pallets_Hora, MH_Pallet, Desfase_Salida_Min, A_Tiempo, Dispositivo, Creado, Actualizado`

- `Estado`: CARGANDO, PAUSADA, CERRADA o ANULADA. `Esquema`: ACTUAL o NUEVO.
- Las columnas de `Coolers` a `A_Tiempo` son una copia de consulta que se escribe al cerrar. El dashboard **siempre recalcula desde EMB_Eventos**.

**EMB_Eventos** (cada clic):
`ID_Evento, ID_Carga, Fecha_Hora, Fecha_Lima, Tipo, Detalle, Ref_Evento, Usuario, Dispositivo, Recibido, Offline, Datos`

- `Tipo`: INICIO, CUADRILLA, PALLET, DESHACER, PAUSA, REANUDAR, CIERRE, ANULAR.
- `Detalle`: tipo de pallet (COOLER, NARROW, SEGREGACION) o motivo de pausa (SIN_PALLET, ESPERANDO_UNIDAD, PDA_SENAL, TRANSPALETA, REFRIGERIO, OTRO).
- `Ref_Evento`: en DESHACER, el pallet que se anula. `Datos`: JSON con la unidad y la cuadrilla (en INICIO y CUADRILLA) o con la nota de "Otro".
- `Fecha_Hora` es la hora del clic en el equipo, corregida con el reloj del servidor. `Recibido` es la hora en que llegó al servidor. Si se registró sin señal, `Offline` dice "Sí".

**EMB_Muestreo**:
`ID_Muestra, ID_Carga, Ronda, Fecha_Hora, Fecha_Lima, Esquema, Rampa, Rol, Persona, Estado, Usuario, Dispositivo, Recibido, Offline`

- `Estado`: TRABAJANDO, ESPERANDO o FUERA.

## 3. Cómo se calcula cada indicador

| Indicador | Fórmula |
|---|---|
| Tiempo de carga | cierre − inicio − pausas (minutos). Si se cierra durante una pausa, la pausa termina en el cierre. |
| Pallets por hora | pallets ÷ (tiempo de carga ÷ 60). Las tarjetas usan las unidades cerradas: total de pallets ÷ total de horas. |
| Minutos-hombre por pallet | (personas × minutos de carga) ÷ pallets. |
| % de espera por rol | marcas "Esperando" ÷ total de marcas del rol (muestreo cada 10 min). |
| Pareto de pausas | minutos de pausa por motivo, de mayor a menor, con % acumulado. |
| Salida a tiempo | cierre ≤ hora programada + 15 min. Las unidades sin hora programada no cuentan (el dashboard avisa cuántas son). |
| Unidades cargando a la vez | por hora del día: promedio y máximo de unidades cargando (sin contar pausas). |
| Tiempo estándar | regresión sin intercepto: minutos-hombre = a·cooler + b·narrow + c·segregación. Usa las unidades cerradas de los últimos 60 días. Muestra "datos insuficientes" si hay menos de 20 unidades, si algún tipo casi no aparece o si algún coeficiente sale negativo. También da R² y el error medio. |
| Carga vs capacidad | carga = Σ pallets de cada tipo × su estándar. Capacidad = personas × horas del turno × 0,85. Ocupación = carga ÷ capacidad. "Personas" = las registradas en las cuadrillas del turno, salvo que se escriba otro número en el filtro "Personas presentes". |
| Comparación de esquemas | pallets por hora, minutos-hombre por pallet y % de espera de cada esquema. Agrega la mezcla de pallets y un **índice vs estándar** (minutos-hombre estándar ÷ reales). El índice corrige que un esquema haya cargado más segregación manual que el otro. |
| Colaborador | unidades, horas cargando, pallets atribuidos (pallets de la unidad ÷ personas), pallets por hora por persona, % de espera. |

Filtros: **En vivo** (turno actual, se actualiza cada 30 s), **Hoy**, **Ayer**, **7 días** y **Desde-Hasta** (máximo 92 días), más turno, esquema y rampa. Todo en hora de Lima (UTC−5). Una unidad cerrada cuenta en el periodo en que se cerró. Las unidades en curso aparecen cuando el periodo incluye el momento actual.

## 4. Sin señal

Cada clic se guarda primero en el equipo, en una cola con un ID único, y se envía en segundo plano. Si se corta la señal, la pantalla dice "Sin señal · N por enviar" y se sigue trabajando normal. Al volver la señal la cola se envía sola (también cada 30 s y con el botón "N por enviar"). Si un lote llega dos veces, el servidor lo reconoce por el ID y no lo duplica. Cerrar o recargar la página no borra la cola. Recargarla sí necesita conexión.

Si el PIN vence mientras no hay señal, lo registrado no se pierde: la página pide el PIN y luego envía la cola.

## 5. Pasos para publicar

1. Abre el proyecto de Apps Script de Control Tower. **Haz una copia de seguridad**: Archivo → Hacer una copia, o anota la versión actual en Implementar → Gestionar implementaciones.
2. Crea el archivo de script `IndicadoresEmbarque` (botón **+** → Secuencia de comandos) y pega el contenido de `IndicadoresEmbarque.gs`.
3. Crea el archivo HTML `IndicadoresEmbarque` (botón **+** → HTML) y pega el contenido de `IndicadoresEmbarque.html`. El nombre debe ser exacto.
4. Ajusta `EMB_CFG` (sección 1): función o hoja de salidas, PIN, personal y turnos.
5. Si no usas la función de PIN de Descargas: Configuración del proyecto → Propiedades del script → agrega `EMB_PIN` con el PIN.
6. En el editor, elige `embSetup` y presiona **Ejecutar**. Crea las 3 hojas; acepta los permisos si los pide.
7. En tu `doGet`, junto a las demás vistas, agrega una línea. Es el único cambio fuera de los archivos nuevos:
   ```js
   if (vista === 'indicadores-embarque') return embVista(e);
   ```
   Usa el nombre de variable que ya tenga tu `doGet` (por ejemplo `e.parameter.vista`).
8. Agrega la tarjeta en el menú, copiando el formato de una tarjeta existente (por ejemplo la de Descargas):
   ```html
   <a class="(misma clase que las otras tarjetas)" href="<?= url ?>?vista=indicadores-embarque" target="_top">
     <div>Indicadores de embarque</div>
     <small>Tiempo de carga, pallets por hora, espera y esquemas de cuadrilla</small>
   </a>
   ```
9. Implementar → **Gestionar implementaciones** → lápiz de la implementación actual → Versión: **Nueva versión** → Implementar. Así se mantiene la misma URL `/exec`.
10. Prueba en un celular: `…/exec?vista=indicadores-embarque` → PIN → Nueva carga → algunos pallets → Pausa → Reanudar → Cerrar. Revisa que aparezcan filas en las 3 hojas y en la pestaña Indicadores.
11. Prueba sin señal: activa el modo avión, suma 2 pallets, desactívalo y confirma que "por enviar" vuelve a 0.

## 6. Supuestos y límites

- Una carga tiene 3 roles. Los dos esquemas están en `EMB_CFG.ESQUEMAS`.
- "Cambiar cuadrilla" queda registrado como evento. Los indicadores de la unidad usan la cuadrilla final.
- El muestreo avisa con sonido, vibración y una ventana cada 10 min por unidad. "Posponer" lo deja para 2 min después. Si la página está en segundo plano, el celular puede retrasar el aviso.
- El dashboard lee las hojas completas. Con más de ~100.000 eventos conviene archivar los meses viejos en otra hoja.
- La hora de cada clic sale del reloj del equipo, corregido con la hora del servidor en cada sincronización.
- El tiempo estándar mezcla los dos esquemas. Cuando haya suficientes unidades de cada uno, conviene calcularlo por separado.
- Excel se descarga como `.xls`. Al abrirlo, Excel puede mostrar un aviso de formato: elige "Sí".
