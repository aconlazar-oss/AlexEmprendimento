/**
 * Control Tower · Shalom · Agencia HUACHIPA CO
 * Módulo: Indicadores de embarque  (?vista=indicadores-embarque)
 *
 * Archivo independiente. No modifica ningún módulo existente.
 * Todas las funciones y variables llevan el prefijo "emb" para no chocar
 * con las del resto del proyecto.
 *
 * Funciones que llama la página (google.script.run):
 *   embLogin, embInit, embSalidas, embActivas, embSync, embDashboard
 * Funciones para el editor:
 *   embSetup()  -> crea las hojas EMB_Cargas, EMB_Eventos y EMB_Muestreo
 * Función para el router (doGet):
 *   embVista(e)
 */

// ---------------------------------------------------------------------------
// CONFIGURACIÓN  (lo único que debería ajustarse al integrar)
// ---------------------------------------------------------------------------
var EMB_CFG = {
  VISTA: 'indicadores-embarque',
  TITULO: 'Indicadores de embarque',
  TZ: 'America/Lima',            // Perú no usa horario de verano: UTC-5 fijo
  SPREADSHEET_ID: '',            // vacío = libro vinculado al proyecto

  HOJAS: { CARGAS: 'EMB_Cargas', EVENTOS: 'EMB_Eventos', MUESTREO: 'EMB_Muestreo' },

  // Fuente de la lista de unidades (la misma que usa la Pantalla de Salidas).
  // Opción A: FUNCION = nombre de la función que ya alimenta ?vista=salidas.
  //           Puede devolver un arreglo de objetos o una tabla (primera fila = encabezados).
  // Opción B: dejar FUNCION vacío y leer la hoja HOJA (en SPREADSHEET_ID o el libro vinculado).
  SALIDAS: {
    FUNCION: '',
    SPREADSHEET_ID: '',
    HOJA: 'Salidas',
    FILA_ENCABEZADO: 1,
    CAMPOS: {   // nombres posibles de cada columna (se comparan sin tildes ni mayúsculas)
      hora: ['hora', 'hora salida', 'hora de salida', 'hora programada', 'hora prog', 'salida programada'],
      destino: ['destino', 'agencia destino', 'ruta'],
      unidad: ['unidad', 'placa', 'tracto', 'vehiculo'],
      rampa: ['rampa', 'puerta', 'anden'],
      estado: ['estado', 'estado shalom', 'estado en shalom'],
      productos: ['productos', 'producto'],
      flete: ['flete']
    },
    ESTADOS_EXCLUIR: ['salio', 'despachado', 'anulado', 'cancelado', 'en ruta']
  },

  // Lista de colaboradores para elegir quién está en cada rol.
  PERSONAL: {
    FUNCION: '',
    SPREADSHEET_ID: '',
    HOJA: 'Personal',
    CAMPOS: ['colaborador', 'nombre', 'nombres', 'apellidos y nombres', 'personal']
  },

  // PIN: si Descargas ya valida el PIN con una función, pon su nombre en FUNCION
  // (debe devolver true o {ok:true}). Si no, se usa la propiedad del script PROPIEDAD.
  PIN: { FUNCION: '', PROPIEDAD: 'EMB_PIN' },

  TURNOS: [
    { nombre: 'Día', inicio: '07:00', fin: '19:00' },
    { nombre: 'Noche', inicio: '19:00', fin: '07:00' }
  ],

  ESQUEMAS: {
    ACTUAL: { nombre: 'Actual', detalle: '1 jalador + 1 embarcador + 1 estibador', roles: ['JALADOR', 'EMBARCADOR', 'ESTIBADOR'] },
    NUEVO: { nombre: 'Nuevo', detalle: '1 jalador-embarcador + 2 estibadores', roles: ['JALADOR_EMBARCADOR', 'ESTIBADOR_1', 'ESTIBADOR_2'] }
  },
  ROLES: {
    JALADOR: 'Jalador',
    EMBARCADOR: 'Embarcador',
    ESTIBADOR: 'Estibador',
    JALADOR_EMBARCADOR: 'Jalador-embarcador',
    ESTIBADOR_1: 'Estibador 1',
    ESTIBADOR_2: 'Estibador 2'
  },
  TIPOS_PALLET: { COOLER: 'Cooler', NARROW: 'Narrow', SEGREGACION: 'Segregación manual' },
  MOTIVOS_PAUSA: {
    SIN_PALLET: 'Sin pallet en la puerta',
    ESPERANDO_UNIDAD: 'Esperando unidad',
    PDA_SENAL: 'PDA o señal',
    TRANSPALETA: 'Transpaleta',
    REFRIGERIO: 'Refrigerio',
    OTRO: 'Otro'
  },
  ESTADOS_MUESTREO: { TRABAJANDO: 'Trabajando', ESPERANDO: 'Esperando', FUERA: 'Fuera' },

  RAMPAS: 46,
  PERSONAS_EQUIPO: 24,
  TOLERANCIA_SALIDA_MIN: 15,
  MUESTREO_MIN: 10,
  FACTOR_CAPACIDAD: 0.85,
  MIN_UNIDADES_ESTANDAR: 20,
  DIAS_ESTANDAR: 60,              // ventana de unidades cerradas para la regresión
  FILAS_SYNC: 8000,               // últimas filas de EMB_Eventos que se revisan al sincronizar
  SESION_SEG: 21600,              // 6 h (máximo de CacheService); se renueva con cada uso
  CACHE_DASHBOARD_SEG: 20
};

// ---------------------------------------------------------------------------
// COLUMNAS DE LAS HOJAS
// ---------------------------------------------------------------------------
var EMB_COLS = {
  CARGAS: ['ID_Carga', 'Fecha_Turno', 'Turno', 'Unidad', 'Destino', 'Rampa', 'Hora_Programada',
    'Esquema', 'Lider', 'Rol_1', 'Persona_1', 'Rol_2', 'Persona_2', 'Rol_3', 'Persona_3', 'N_Personas',
    'Estado', 'Inicio', 'Cierre', 'Coolers', 'Narrow', 'Segregacion', 'Pallets', 'Min_Pausa',
    'Min_Carga', 'Pallets_Hora', 'MH_Pallet', 'Desfase_Salida_Min', 'A_Tiempo',
    'Dispositivo', 'Creado', 'Actualizado'],
  EVENTOS: ['ID_Evento', 'ID_Carga', 'Fecha_Hora', 'Fecha_Lima', 'Tipo', 'Detalle', 'Ref_Evento',
    'Usuario', 'Dispositivo', 'Recibido', 'Offline', 'Datos'],
  MUESTREO: ['ID_Muestra', 'ID_Carga', 'Ronda', 'Fecha_Hora', 'Fecha_Lima', 'Esquema', 'Rampa', 'Rol',
    'Persona', 'Estado', 'Usuario', 'Dispositivo', 'Recibido', 'Offline']
};

var EMB_TIPOS_EVENTO = { INICIO: 1, CUADRILLA: 1, PALLET: 1, DESHACER: 1, PAUSA: 1, REANUDAR: 1, CIERRE: 1, ANULAR: 1 };
var EMB_MIN_MS = 60000, EMB_HORA_MS = 3600000, EMB_DIA_MS = 86400000;
var EMB_OFFSET_LIMA_MS = -5 * EMB_HORA_MS;

// ---------------------------------------------------------------------------
// VISTA Y SETUP
// ---------------------------------------------------------------------------

/** Llamar desde doGet cuando e.parameter.vista === 'indicadores-embarque'. */
function embVista(e) {
  var t = HtmlService.createTemplateFromFile('IndicadoresEmbarque');
  var url = '';
  try { url = ScriptApp.getService().getUrl() || ''; } catch (err) { url = ''; }
  t.urlMenu = url;
  return t.evaluate()
    .setTitle('Control Tower · Shalom · ' + EMB_CFG.TITULO)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1');
}

/** Ejecutar una vez desde el editor: crea las hojas con sus encabezados. */
function embSetup() {
  var a = embHoja_(EMB_CFG.HOJAS.CARGAS, EMB_COLS.CARGAS);
  var b = embHoja_(EMB_CFG.HOJAS.EVENTOS, EMB_COLS.EVENTOS);
  var c = embHoja_(EMB_CFG.HOJAS.MUESTREO, EMB_COLS.MUESTREO);
  var pin = PropertiesService.getScriptProperties().getProperty(EMB_CFG.PIN.PROPIEDAD);
  var msg = 'Hojas listas: ' + [a.getName(), b.getName(), c.getName()].join(', ') + '. ';
  if (!EMB_CFG.PIN.FUNCION && !pin) msg += 'Falta el PIN: crea la propiedad del script "' + EMB_CFG.PIN.PROPIEDAD + '".';
  Logger.log(msg);
  return msg;
}

// ---------------------------------------------------------------------------
// API PÚBLICA (google.script.run)
// ---------------------------------------------------------------------------

function embLogin(pin) {
  pin = String(pin == null ? '' : pin).trim();
  if (!pin) return { ok: false, error: 'Ingresa el PIN' };
  var ok = false;
  var fn = EMB_CFG.PIN.FUNCION ? globalThis[EMB_CFG.PIN.FUNCION] : null;
  if (typeof fn === 'function') {
    var r = fn(pin);
    ok = r === true || !!(r && (r.ok === true || r.valido === true));
  } else {
    var p = PropertiesService.getScriptProperties().getProperty(EMB_CFG.PIN.PROPIEDAD);
    if (!p) return { ok: false, error: 'Falta configurar el PIN (propiedad ' + EMB_CFG.PIN.PROPIEDAD + ')' };
    ok = pin === String(p).trim();
  }
  if (!ok) { Utilities.sleep(700); return { ok: false, error: 'PIN incorrecto' }; }
  var token = Utilities.getUuid();
  CacheService.getScriptCache().put('emb_t_' + token, '1', EMB_CFG.SESION_SEG);
  return { ok: true, token: token };
}

function embInit(token) {
  embAuth_(token);
  embSetupSilencioso_();
  var sal = embObtenerSalidas_();
  return {
    ok: true,
    serverNow: Date.now(),
    config: embConfigCliente_(),
    personal: embObtenerPersonal_(),
    salidas: sal.salidas,
    salidasError: sal.error || '',
    activas: embCargasActivas_()
  };
}

function embSalidas(token) {
  embAuth_(token);
  var sal = embObtenerSalidas_();
  return { ok: true, serverNow: Date.now(), salidas: sal.salidas, salidasError: sal.error || '' };
}

function embActivas(token) {
  embAuth_(token);
  return { ok: true, serverNow: Date.now(), activas: embCargasActivas_() };
}

/**
 * Recibe la cola del equipo: { eventos:[...], muestras:[...] }.
 * Es idempotente: un ID que ya está en la hoja se devuelve como duplicado y no se vuelve a escribir.
 */
function embSync(token, lote) {
  embAuth_(token);
  lote = lote || {};
  var eventos = (lote.eventos || []).slice(0, 500);
  var muestras = (lote.muestras || []).slice(0, 500);
  var aceptados = [], duplicados = [], rechazados = [];

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var now = Date.now();
    var shE = embHoja_(EMB_CFG.HOJAS.EVENTOS, EMB_COLS.EVENTOS);
    var shM = embHoja_(EMB_CFG.HOJAS.MUESTREO, EMB_COLS.MUESTREO);
    var shC = embHoja_(EMB_CFG.HOJAS.CARGAS, EMB_COLS.CARGAS);

    var idsE = embIdsRecientes_(shE), idsM = embIdsRecientes_(shM);
    var tablaC = embLeerTabla_(shC);
    var porId = {};
    tablaC.rows.forEach(function (o) { if (o.ID_Carga) porId[o.ID_Carga] = o; });

    var filasE = [], filasM = [], nuevasCargas = [], tocadas = {}, cerradas = {}, eventosNuevos = [];

    eventos.sort(function (a, b) { return (Number(a && a.ts) || 0) - (Number(b && b.ts) || 0); });
    eventos.forEach(function (ev) {
      try {
        if (!ev || !ev.id || !ev.carga || !EMB_TIPOS_EVENTO[ev.tipo]) {
          rechazados.push({ id: ev && ev.id, motivo: 'Evento incompleto' });
          return;
        }
        if (idsE[ev.id]) { duplicados.push(ev.id); return; }
        var ts = embTs_(ev.ts, now);
        var c = porId[ev.carga];

        if (ev.tipo === 'INICIO') {
          if (!c) {
            c = embNuevaCarga_(ev, ts, now);
            porId[ev.carga] = c;
            nuevasCargas.push(c);
          } else if (!c.Inicio) {
            c.Inicio = new Date(ts);
          }
        } else if (!c) {
          rechazados.push({ id: ev.id, motivo: 'La carga ' + ev.carga + ' no existe (falta su inicio)' });
          return;
        }

        if (c.Estado === 'CERRADA' && ev.tipo !== 'ANULAR' && ev.tipo !== 'DESHACER' && ev.tipo !== 'PALLET') {
          // Eventos de estado que llegan tarde a una carga cerrada se guardan, pero no cambian su estado.
        } else {
          embAplicarEvento_(c, ev, ts);
        }
        if (ev.tipo === 'CIERRE' || c.Estado === 'CERRADA') cerradas[c.ID_Carga] = true;
        c.Actualizado = new Date(now);
        tocadas[c.ID_Carga] = c;

        var fila = {
          ID_Evento: ev.id, ID_Carga: ev.carga, Fecha_Hora: new Date(ts), Fecha_Lima: embFmt_(ts, 'yyyy-MM-dd HH:mm:ss'),
          Tipo: ev.tipo, Detalle: ev.detalle || '', Ref_Evento: ev.ref || '', Usuario: ev.usuario || '',
          Dispositivo: ev.dispositivo || '', Recibido: new Date(now), Offline: ev.offline ? 'Sí' : 'No',
          Datos: ev.datos ? JSON.stringify(ev.datos) : ''
        };
        filasE.push(fila);
        eventosNuevos.push(fila);
        idsE[ev.id] = true;
        aceptados.push(ev.id);
      } catch (err) {
        rechazados.push({ id: ev && ev.id, motivo: String(err && err.message || err) });
      }
    });

    muestras.forEach(function (m) {
      try {
        if (!m || !m.id || !m.carga || !m.rol || !EMB_CFG.ESTADOS_MUESTREO[m.estado]) {
          rechazados.push({ id: m && m.id, motivo: 'Muestra incompleta' });
          return;
        }
        if (idsM[m.id]) { duplicados.push(m.id); return; }
        var c = porId[m.carga];
        if (!c) { rechazados.push({ id: m.id, motivo: 'La carga ' + m.carga + ' no existe' }); return; }
        var ts = embTs_(m.ts, now);
        filasM.push({
          ID_Muestra: m.id, ID_Carga: m.carga, Ronda: Number(m.ronda) || '', Fecha_Hora: new Date(ts),
          Fecha_Lima: embFmt_(ts, 'yyyy-MM-dd HH:mm:ss'), Esquema: c.Esquema || '', Rampa: c.Rampa || '',
          Rol: m.rol, Persona: m.persona || '', Estado: m.estado, Usuario: m.usuario || '',
          Dispositivo: m.dispositivo || '', Recibido: new Date(now), Offline: m.offline ? 'Sí' : 'No'
        });
        idsM[m.id] = true;
        aceptados.push(m.id);
      } catch (err) {
        rechazados.push({ id: m && m.id, motivo: String(err && err.message || err) });
      }
    });

    // Columnas calculadas de las cargas cerradas (copia de consulta: el dashboard recalcula desde los eventos).
    var idsCerradas = Object.keys(cerradas);
    if (idsCerradas.length) {
      var evs = embLeerTabla_(shE).rows.concat(eventosNuevos).map(embNormEvento_);
      var porCarga = embAgruparPor_(evs, 'carga');
      idsCerradas.forEach(function (id) {
        var c = porId[id];
        var k = embCalcCarga_(c, porCarga[id] || [], now);
        embEscribirDerivados_(c, k);
      });
    }

    embAppend_(shE, EMB_COLS.EVENTOS, filasE);
    embAppend_(shM, EMB_COLS.MUESTREO, filasM);
    embAppend_(shC, tablaC.headers, nuevasCargas);
    Object.keys(tocadas).forEach(function (id) {
      var c = tocadas[id];
      if (c._fila) shC.getRange(c._fila, 1, 1, tablaC.headers.length).setValues([embFilaDesdeObj_(c, tablaC.headers)]);
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  return {
    ok: true, serverNow: Date.now(), aceptados: aceptados, duplicados: duplicados,
    rechazados: rechazados, activas: embCargasActivas_()
  };
}

/**
 * filtro: { modo:'vivo'|'hoy'|'ayer'|'7d'|'rango', desde:'yyyy-MM-dd', hasta:'yyyy-MM-dd',
 *           turno:'', esquema:'', rampa:'', personasPresentes:number }
 */
function embDashboard(token, filtro) {
  embAuth_(token);
  filtro = filtro || {};
  var cache = CacheService.getScriptCache();
  var claveCache = 'emb_d_' + Utilities.base64EncodeWebSafe(JSON.stringify(filtro)).slice(0, 200);
  var enCache = cache.get(claveCache);
  if (enCache) { try { return JSON.parse(enCache); } catch (e) { /* recalcular */ } }

  var r = embCalcularDashboard_(filtro, Date.now(), embLeerTodo_());
  try { cache.put(claveCache, JSON.stringify(r), EMB_CFG.CACHE_DASHBOARD_SEG); } catch (e) { /* respuesta grande: sin caché */ }
  return r;
}

// ---------------------------------------------------------------------------
// CÁLCULO DE INDICADORES (funciones puras: reciben datos y devuelven números)
// ---------------------------------------------------------------------------

function embCalcularDashboard_(filtro, now, datos) {
  var rango = embRango_(filtro, now);
  var calc = datos.cargas
    .filter(function (c) { return c.ID_Carga && c.Estado !== 'ANULADA'; })
    .map(function (c) { return embCalcCarga_(c, datos.evPorCarga[c.ID_Carga] || [], now); })
    .filter(function (k) { return k.ini; });

  var incl = calc.filter(function (k) { return embIncluir_(k, rango, filtro, now); });
  var cerradas = incl.filter(function (k) { return k.estado === 'CERRADA'; });
  var abiertas = incl.filter(function (k) { return k.estado !== 'CERRADA'; });
  var musPorCarga = datos.muPorCarga;
  var muestrasIncl = [];
  incl.forEach(function (k) { (musPorCarga[k.id] || []).forEach(function (m) { muestrasIncl.push(m); }); });

  var std = embEstandares_(calc.filter(function (k) {
    return k.estado === 'CERRADA' && k.cierre >= rango.t1 - EMB_CFG.DIAS_ESTANDAR * EMB_DIA_MS && k.cierre < rango.t1;
  }));

  var resumen = embResumen_(cerradas, incl, musPorCarga);
  var horaFin = Math.min(rango.t1, now);
  var dias = Math.max(1, Math.ceil((horaFin - rango.t0) / EMB_DIA_MS - 1e-9));

  var cerradasPorHora = embCeros_(24);
  cerradas.forEach(function (k) { cerradasPorHora[embHoraLima_(k.cierre)]++; });

  return {
    ok: true,
    serverNow: now,
    rango: { t0: rango.t0, t1: rango.t1, etiqueta: rango.etiqueta, modo: rango.modo, dias: dias },
    tarjetas: resumen,
    enCurso: abiertas.map(function (k) { return embFilaUnidad_(k, musPorCarga[k.id]); })
      .sort(function (a, b) { return a.inicio - b.inicio; }),
    cerradasPorHora: cerradasPorHora,
    simultaneas: embSimultaneas_(incl, rango.t0, horaFin, dias),
    pareto: embPareto_(incl),
    esperaPorRol: embEsperaPorRol_(muestrasIncl),
    estandar: std,
    capacidad: embCapacidad_(incl, std, filtro),
    esquemas: embComparaEsquemas_(cerradas, musPorCarga, std),
    porTurno: embAgruparResumen_(cerradas, incl, musPorCarga, function (k) { return k.fechaTurno + ' · ' + k.turno; }),
    porRampa: embAgruparResumen_(cerradas, incl, musPorCarga, function (k) { return 'Rampa ' + k.rampa; }),
    colaboradores: embColaboradores_(cerradas, musPorCarga),
    unidades: incl.map(function (k) { return embFilaUnidad_(k, musPorCarga[k.id]); })
      .sort(function (a, b) { return (b.cierre || b.inicio) - (a.cierre || a.inicio); }),
    avisos: embAvisos_(incl, cerradas, std)
  };
}

/** Reconstruye una carga a partir de sus eventos. */
function embCalcCarga_(c, evs, now) {
  evs = (evs || []).slice().sort(function (a, b) { return a.ts - b.ts; });
  var ini = embMs_(c.Inicio), cierre = embMs_(c.Cierre);
  var activos = {}, orden = [];
  var pausas = [], abierta = null;

  evs.forEach(function (e) {
    if (e.tipo === 'INICIO' && (!ini || e.ts < ini)) ini = e.ts;
    else if (e.tipo === 'CIERRE') cierre = e.ts;
    else if (e.tipo === 'PALLET' && EMB_CFG.TIPOS_PALLET[e.detalle]) { activos[e.id] = e.detalle; orden.push(e.id); }
    else if (e.tipo === 'DESHACER') {
      if (e.ref && activos[e.ref]) delete activos[e.ref];
      else if (e.detalle) {
        for (var i = orden.length - 1; i >= 0; i--) {
          if (activos[orden[i]] === e.detalle) { delete activos[orden[i]]; break; }
        }
      }
    } else if (e.tipo === 'PAUSA') {
      if (!abierta) abierta = { ini: e.ts, motivo: e.detalle || 'OTRO' };
    } else if (e.tipo === 'REANUDAR') {
      if (abierta) { pausas.push({ ini: abierta.ini, fin: e.ts, motivo: abierta.motivo, abierta: false }); abierta = null; }
    }
  });

  var estado = String(c.Estado || (cierre ? 'CERRADA' : 'CARGANDO'));
  var fin = (estado === 'CERRADA' && cierre) ? cierre : now;
  if (abierta) pausas.push({ ini: abierta.ini, fin: fin, motivo: abierta.motivo, abierta: estado !== 'CERRADA' });

  var conteo = { COOLER: 0, NARROW: 0, SEGREGACION: 0 }, ids = { COOLER: [], NARROW: [], SEGREGACION: [] };
  orden.forEach(function (id) { var t = activos[id]; if (t) { conteo[t]++; ids[t].push(id); } });
  var pallets = conteo.COOLER + conteo.NARROW + conteo.SEGREGACION;

  var minPausa = 0, minPausaCerradas = 0;
  pausas.forEach(function (p) {
    p.ini = Math.max(p.ini, ini || p.ini);
    p.fin = Math.min(p.fin, fin);
    p.min = Math.max(0, (p.fin - p.ini) / EMB_MIN_MS);
    minPausa += p.min;
    if (!p.abierta) minPausaCerradas += p.min;
  });
  var minBrutos = ini ? Math.max(0, (fin - ini) / EMB_MIN_MS) : 0;
  var minCarga = Math.max(0, minBrutos - minPausa);

  var personas = [];
  for (var n = 1; n <= 3; n++) {
    if (c['Rol_' + n] || c['Persona_' + n]) personas.push({ rol: String(c['Rol_' + n] || ''), persona: String(c['Persona_' + n] || '').trim() });
  }
  var nPersonas = Number(c.N_Personas) || personas.filter(function (p) { return p.persona; }).length || personas.length || 3;
  var mh = nPersonas * minCarga;

  var horaProg = embMs_(c.Hora_Programada);
  var desfase = (horaProg && estado === 'CERRADA' && cierre) ? (cierre - horaProg) / EMB_MIN_MS : null;
  var turno = ini ? embTurnoDe_(ini) : null;

  // Tramos en que la unidad estuvo cargando (sin pausas), para "unidades cargando a la vez".
  var tramos = [];
  if (ini) {
    var cursor = ini;
    pausas.slice().sort(function (a, b) { return a.ini - b.ini; }).forEach(function (p) {
      if (p.ini > cursor) tramos.push({ a: cursor, b: p.ini });
      cursor = Math.max(cursor, p.fin);
    });
    if (fin > cursor) tramos.push({ a: cursor, b: fin });
  }

  return {
    id: String(c.ID_Carga), unidad: String(c.Unidad || ''), destino: String(c.Destino || ''),
    rampa: String(c.Rampa || ''), esquema: String(c.Esquema || ''), lider: String(c.Lider || ''),
    estado: estado, ini: ini, cierre: (estado === 'CERRADA') ? cierre : null, fin: fin,
    turno: turno ? turno.nombre : '', fechaTurno: turno ? turno.fecha : '',
    turnoIni: turno ? turno.ini : null, turnoFin: turno ? turno.fin : null,
    conteo: conteo, ids: ids, pallets: pallets,
    pausas: pausas, minPausa: minPausa, minPausaCerradas: minPausaCerradas,
    pausaAbierta: (abierta && estado !== 'CERRADA') ? { motivo: abierta.motivo, desde: abierta.ini } : null,
    minBrutos: minBrutos, minCarga: minCarga, personas: personas, nPersonas: nPersonas, mh: mh,
    pph: (minCarga > 0) ? pallets / (minCarga / 60) : null,
    mhPallet: pallets > 0 ? mh / pallets : null,
    horaProg: horaProg, desfase: desfase,
    aTiempo: desfase == null ? null : desfase <= EMB_CFG.TOLERANCIA_SALIDA_MIN,
    tramos: tramos
  };
}

/** Regresión lineal sin intercepto: MH = a·coolers + b·narrow + c·segregación. */
function embEstandares_(lista) {
  var datos = lista.filter(function (k) { return k.pallets > 0 && k.minCarga > 0; });
  var n = datos.length, min = EMB_CFG.MIN_UNIDADES_ESTANDAR;
  if (n < min) return { ok: false, n: n, motivo: 'Datos insuficientes: hay ' + n + ' unidades cerradas y se necesitan ' + min + '.' };
  var A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], y = [0, 0, 0], yy = 0, ySum = 0;
  datos.forEach(function (k) {
    var x = [k.conteo.COOLER, k.conteo.NARROW, k.conteo.SEGREGACION];
    for (var i = 0; i < 3; i++) {
      y[i] += x[i] * k.mh;
      for (var j = 0; j < 3; j++) A[i][j] += x[i] * x[j];
    }
    yy += k.mh * k.mh; ySum += k.mh;
  });
  var b = embResolver3_(A, y);
  if (!b) return { ok: false, n: n, motivo: 'Datos insuficientes: algún tipo de pallet casi no aparece en las unidades cerradas.' };
  if (b[0] < 0 || b[1] < 0 || b[2] < 0) {
    return { ok: false, n: n, motivo: 'Datos insuficientes: algún tiempo estándar salió negativo.', coef: b };
  }
  var sse = 0, ape = 0, nApe = 0, media = ySum / n, sst = 0;
  datos.forEach(function (k) {
    var p = b[0] * k.conteo.COOLER + b[1] * k.conteo.NARROW + b[2] * k.conteo.SEGREGACION;
    sse += (k.mh - p) * (k.mh - p);
    sst += (k.mh - media) * (k.mh - media);
    if (k.mh > 0) { ape += Math.abs(k.mh - p) / k.mh; nApe++; }
  });
  return {
    ok: true, n: n, cooler: b[0], narrow: b[1], segregacion: b[2],
    r2: sst > 0 ? 1 - sse / sst : null, errorMedioPct: nApe ? ape / nApe * 100 : null,
    dias: EMB_CFG.DIAS_ESTANDAR
  };
}

function embResolver3_(A, y) {
  var M = A.map(function (f, i) { return f.concat([y[i]]); });
  var escala = Math.max(1, Math.abs(M[0][0]), Math.abs(M[1][1]), Math.abs(M[2][2]));
  for (var col = 0; col < 3; col++) {
    var piv = col;
    for (var r = col + 1; r < 3; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-9 * escala) return null;
    var tmp = M[col]; M[col] = M[piv]; M[piv] = tmp;
    for (var r2 = 0; r2 < 3; r2++) {
      if (r2 === col) continue;
      var f = M[r2][col] / M[col][col];
      for (var c2 = col; c2 < 4; c2++) M[r2][c2] -= f * M[col][c2];
    }
  }
  return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
}

function embResumen_(cerradas, incl, musPorCarga) {
  var pallets = 0, palletsCerradas = 0, min = 0, mh = 0, conHora = 0, aTiempo = 0;
  incl.forEach(function (k) { pallets += k.pallets; });
  cerradas.forEach(function (k) {
    palletsCerradas += k.pallets; min += k.minCarga; mh += k.mh;
    if (k.aTiempo !== null) { conHora++; if (k.aTiempo) aTiempo++; }
  });
  var esp = embContarMuestras_(incl, musPorCarga);
  return {
    unidadesCerradas: cerradas.length,
    unidadesEnCurso: incl.length - cerradas.length,
    pallets: pallets,
    palletsCerradas: palletsCerradas,
    horasCarga: min / 60,
    pph: min > 0 ? palletsCerradas / (min / 60) : null,
    mhPallet: palletsCerradas > 0 ? mh / palletsCerradas : null,
    esperaPct: esp.total ? esp.ESPERANDO / esp.total * 100 : null,
    fueraPct: esp.total ? esp.FUERA / esp.total * 100 : null,
    muestras: esp.total,
    aTiempoPct: conHora ? aTiempo / conHora * 100 : null,
    unidadesConHora: conHora
  };
}

function embContarMuestras_(cargas, musPorCarga) {
  var r = { total: 0, TRABAJANDO: 0, ESPERANDO: 0, FUERA: 0 };
  cargas.forEach(function (k) {
    (musPorCarga[k.id] || []).forEach(function (m) {
      if (r[m.estado] != null) { r[m.estado]++; r.total++; }
    });
  });
  return r;
}

function embAgruparResumen_(cerradas, incl, musPorCarga, claveFn) {
  var g = {};
  incl.forEach(function (k) {
    var key = claveFn(k);
    if (!g[key]) g[key] = { clave: key, cerradas: [], incl: [] };
    g[key].incl.push(k);
    if (k.estado === 'CERRADA') g[key].cerradas.push(k);
  });
  return Object.keys(g).sort(embCompararNatural_).map(function (key) {
    var r = embResumen_(g[key].cerradas, g[key].incl, musPorCarga);
    r.clave = key;
    return r;
  });
}

function embComparaEsquemas_(cerradas, musPorCarga, std) {
  return Object.keys(EMB_CFG.ESQUEMAS).map(function (cod) {
    var lista = cerradas.filter(function (k) { return k.esquema === cod; });
    var r = embResumen_(lista, lista, musPorCarga);
    var cool = 0, nar = 0, seg = 0, mhStd = 0, mhReal = 0;
    lista.forEach(function (k) {
      cool += k.conteo.COOLER; nar += k.conteo.NARROW; seg += k.conteo.SEGREGACION;
      if (std.ok) {
        mhStd += k.conteo.COOLER * std.cooler + k.conteo.NARROW * std.narrow + k.conteo.SEGREGACION * std.segregacion;
        mhReal += k.mh;
      }
    });
    var tot = cool + nar + seg;
    r.esquema = cod;
    r.nombre = EMB_CFG.ESQUEMAS[cod].nombre;
    r.detalle = EMB_CFG.ESQUEMAS[cod].detalle;
    r.mezcla = tot ? { cooler: cool / tot * 100, narrow: nar / tot * 100, segregacion: seg / tot * 100 } : null;
    r.indiceEstandar = (std.ok && mhReal > 0) ? mhStd / mhReal * 100 : null;
    return r;
  });
}

function embEsperaPorRol_(muestras) {
  var g = {};
  muestras.forEach(function (m) {
    if (!g[m.rol]) g[m.rol] = { rol: m.rol, nombre: EMB_CFG.ROLES[m.rol] || m.rol, total: 0, TRABAJANDO: 0, ESPERANDO: 0, FUERA: 0 };
    if (g[m.rol][m.estado] != null) { g[m.rol][m.estado]++; g[m.rol].total++; }
  });
  var orden = Object.keys(EMB_CFG.ROLES);
  return Object.keys(g).sort(function (a, b) { return orden.indexOf(a) - orden.indexOf(b); }).map(function (k) {
    var r = g[k];
    r.trabajandoPct = r.total ? r.TRABAJANDO / r.total * 100 : null;
    r.esperandoPct = r.total ? r.ESPERANDO / r.total * 100 : null;
    r.fueraPct = r.total ? r.FUERA / r.total * 100 : null;
    return r;
  });
}

/** Minutos perdidos por motivo. Cuenta las pausas completas de las unidades incluidas en el periodo. */
function embPareto_(cargas) {
  var g = {}, total = 0;
  cargas.forEach(function (k) {
    k.pausas.forEach(function (p) {
      var min = p.min;
      if (!(min > 0)) return;
      var m = p.motivo || 'OTRO';
      if (!g[m]) g[m] = { motivo: m, nombre: EMB_CFG.MOTIVOS_PAUSA[m] || m, minutos: 0, veces: 0 };
      g[m].minutos += min; g[m].veces++; total += min;
    });
  });
  var acum = 0;
  return Object.keys(g).map(function (k) { return g[k]; })
    .sort(function (a, b) { return b.minutos - a.minutos; })
    .map(function (r) {
      acum += r.minutos;
      r.pct = total ? r.minutos / total * 100 : 0;
      r.acumPct = total ? acum / total * 100 : 0;
      return r;
    });
}

/** Promedio y máximo de unidades cargando a la vez, por hora del día (hora de Lima). */
function embSimultaneas_(cargas, t0, t1, dias) {
  var puntos = [];
  cargas.forEach(function (k) {
    k.tramos.forEach(function (s) {
      var a = Math.max(s.a, t0), b = Math.min(s.b, t1);
      if (b > a) { puntos.push([a, 1]); puntos.push([b, -1]); }
    });
  });
  puntos.sort(function (x, y) { return x[0] - y[0] || x[1] - y[1]; });
  var suma = embCeros_(24), max = embCeros_(24), cur = 0, prev = null;
  function repartir(a, b, n) {
    while (a < b) {
      var finHora = (Math.floor(a / EMB_HORA_MS) + 1) * EMB_HORA_MS;
      var e = Math.min(b, finHora), h = embHoraLima_(a);
      suma[h] += n * (e - a) / EMB_MIN_MS;
      if (n > max[h]) max[h] = n;
      a = e;
    }
  }
  puntos.forEach(function (p) {
    if (prev !== null && p[0] > prev && cur > 0) repartir(prev, p[0], cur);
    cur += p[1];
    prev = p[0];
  });
  return suma.map(function (s, h) { return { hora: h, promedio: s / (60 * dias), maximo: max[h] }; });
}

function embCapacidad_(cargas, std, filtro) {
  var g = {};
  cargas.forEach(function (k) {
    var key = k.fechaTurno + ' · ' + k.turno;
    if (!g[key]) g[key] = { clave: key, fecha: k.fechaTurno, turno: k.turno, horas: (k.turnoFin - k.turnoIni) / EMB_HORA_MS, personas: {}, cargas: [] };
    g[key].cargas.push(k);
    k.personas.forEach(function (p) { if (p.persona) g[key].personas[p.persona] = true; });
  });
  var override = Number(filtro && filtro.personasPresentes) || 0;
  return Object.keys(g).sort(embCompararNatural_).map(function (key) {
    var x = g[key];
    var distintas = Object.keys(x.personas).length;
    var personas = override > 0 ? override : distintas;
    var c = 0, p = 0, n = 0, s = 0;
    x.cargas.forEach(function (k) { c += k.conteo.COOLER; n += k.conteo.NARROW; s += k.conteo.SEGREGACION; p += k.pallets; });
    var cargaMin = std.ok ? c * std.cooler + n * std.narrow + s * std.segregacion : null;
    var capMin = personas * x.horas * 60 * EMB_CFG.FACTOR_CAPACIDAD;
    return {
      clave: key, fecha: x.fecha, turno: x.turno, unidades: x.cargas.length, pallets: p,
      personas: personas, fuentePersonas: override > 0 ? 'ingresado' : 'en cuadrillas',
      horasTurno: x.horas, cargaHH: cargaMin == null ? null : cargaMin / 60,
      capacidadHH: capMin / 60, ocupacionPct: (cargaMin != null && capMin > 0) ? cargaMin / capMin * 100 : null
    };
  });
}

function embColaboradores_(cerradas, musPorCarga) {
  var g = {};
  cerradas.forEach(function (k) {
    k.personas.forEach(function (p) {
      if (!p.persona) return;
      var x = g[p.persona] || (g[p.persona] = { persona: p.persona, roles: {}, unidades: 0, minutos: 0, pallets: 0, palletsProp: 0 });
      x.roles[EMB_CFG.ROLES[p.rol] || p.rol] = true;
      x.unidades++; x.minutos += k.minCarga; x.pallets += k.pallets;
      x.palletsProp += k.nPersonas ? k.pallets / k.nPersonas : 0;
    });
  });
  var esp = {};
  cerradas.forEach(function (k) {
    (musPorCarga[k.id] || []).forEach(function (m) {
      if (!m.persona) return;
      var e = esp[m.persona] || (esp[m.persona] = { total: 0, ESPERANDO: 0 });
      e.total++; if (m.estado === 'ESPERANDO') e.ESPERANDO++;
    });
  });
  return Object.keys(g).map(function (k) {
    var x = g[k], e = esp[k];
    return {
      persona: x.persona, roles: Object.keys(x.roles).join(', '), unidades: x.unidades,
      horas: x.minutos / 60, pallets: x.pallets, palletsProp: x.palletsProp,
      pph: x.minutos > 0 ? x.pallets / (x.minutos / 60) : null,
      pphPersona: x.minutos > 0 ? x.palletsProp / (x.minutos / 60) : null,
      esperaPct: e && e.total ? e.ESPERANDO / e.total * 100 : null
    };
  }).sort(function (a, b) { return (b.pphPersona || 0) - (a.pphPersona || 0); });
}

function embFilaUnidad_(k, muestras) {
  var t = 0, e = 0;
  (muestras || []).forEach(function (m) { t++; if (m.estado === 'ESPERANDO') e++; });
  return {
    id: k.id, fechaTurno: k.fechaTurno, turno: k.turno, unidad: k.unidad, destino: k.destino, rampa: k.rampa,
    esquema: k.esquema, lider: k.lider, personas: k.personas.map(function (p) { return p.persona; }).filter(String).join(' / '),
    nPersonas: k.nPersonas, inicio: k.ini, cierre: k.cierre, horaProg: k.horaProg, estado: k.estado,
    cooler: k.conteo.COOLER, narrow: k.conteo.NARROW, segregacion: k.conteo.SEGREGACION, pallets: k.pallets,
    minPausa: k.minPausa, minCarga: k.minCarga, pph: k.pph, mhPallet: k.mhPallet,
    desfase: k.desfase, aTiempo: k.aTiempo, esperaPct: t ? e / t * 100 : null,
    pausaAbierta: k.pausaAbierta ? (EMB_CFG.MOTIVOS_PAUSA[k.pausaAbierta.motivo] || k.pausaAbierta.motivo) : ''
  };
}

function embAvisos_(incl, cerradas, std) {
  var a = [];
  var sinHora = cerradas.filter(function (k) { return !k.horaProg; }).length;
  if (sinHora) a.push(sinHora + ' unidad(es) cerrada(s) sin hora programada: no cuentan en % de salida a tiempo.');
  var sinPallets = cerradas.filter(function (k) { return k.pallets === 0; }).length;
  if (sinPallets) a.push(sinPallets + ' unidad(es) cerrada(s) sin pallets registrados.');
  var largas = incl.filter(function (k) { return k.estado !== 'CERRADA' && k.minBrutos > 8 * 60; }).length;
  if (largas) a.push(largas + ' unidad(es) abiertas hace más de 8 horas: revisa si faltó cerrarlas.');
  if (!std.ok) a.push('Tiempo estándar: ' + std.motivo);
  return a;
}

function embIncluir_(k, rango, filtro, now) {
  if (filtro.turno && k.turno !== filtro.turno) return false;
  if (filtro.esquema && k.esquema !== filtro.esquema) return false;
  if (filtro.rampa && String(k.rampa) !== String(filtro.rampa)) return false;
  if (k.estado === 'CERRADA') return k.cierre >= rango.t0 && k.cierre < rango.t1;
  return rango.t1 >= now - EMB_MIN_MS && k.ini < rango.t1;  // en curso: solo si el periodo incluye "ahora"
}

function embRango_(filtro, now) {
  var hoy = embDiaLima_(now), modo = filtro.modo || 'hoy';
  if (modo === 'vivo') {
    var t = embTurnoDe_(now);
    return { modo: modo, t0: t.ini, t1: now + EMB_MIN_MS, etiqueta: 'En vivo · turno ' + t.nombre + ' ' + t.fecha };
  }
  if (modo === 'ayer') {
    var ay = embSumarDias_(hoy, -1);
    return { modo: modo, t0: embInicioDia_(ay), t1: embInicioDia_(hoy), etiqueta: 'Ayer ' + ay };
  }
  if (modo === '7d') {
    var d7 = embSumarDias_(hoy, -6);
    return { modo: modo, t0: embInicioDia_(d7), t1: embInicioDia_(hoy) + EMB_DIA_MS, etiqueta: '7 días · ' + d7 + ' a ' + hoy };
  }
  if (modo === 'rango') {
    var re = /^\d{4}-\d{2}-\d{2}$/;
    var de = re.test(filtro.desde || '') ? filtro.desde : hoy;
    var ha = re.test(filtro.hasta || '') ? filtro.hasta : de;
    if (ha < de) { var x = de; de = ha; ha = x; }
    var t0 = embInicioDia_(de), t1 = embInicioDia_(ha) + EMB_DIA_MS;
    if (t1 - t0 > 92 * EMB_DIA_MS) t0 = t1 - 92 * EMB_DIA_MS;
    return { modo: modo, t0: t0, t1: t1, etiqueta: 'Del ' + embDiaLima_(t0) + ' al ' + ha };
  }
  return { modo: 'hoy', t0: embInicioDia_(hoy), t1: embInicioDia_(hoy) + EMB_DIA_MS, etiqueta: 'Hoy ' + hoy };
}

// ---------------------------------------------------------------------------
// CARGAS: CREACIÓN, EVENTOS Y FOTO PARA EL EQUIPO
// ---------------------------------------------------------------------------

function embNuevaCarga_(ev, ts, now) {
  var d = ev.datos || {};
  var t = embTurnoDe_(ts);
  var c = {
    ID_Carga: ev.carga, Fecha_Turno: t.fecha, Turno: t.nombre, Unidad: String(d.unidad || '').toUpperCase().trim(),
    Destino: d.destino || '', Rampa: d.rampa || '', Hora_Programada: '', Estado: 'CARGANDO',
    Inicio: new Date(ts), Cierre: '', Dispositivo: ev.dispositivo || '', Creado: new Date(now), Actualizado: new Date(now)
  };
  var hp = embResolverHoraProg_(d, ts);
  if (hp) c.Hora_Programada = new Date(hp);
  embAplicarCuadrilla_(c, d);
  return c;
}

function embAplicarEvento_(c, ev, ts) {
  switch (ev.tipo) {
    case 'CUADRILLA': embAplicarCuadrilla_(c, ev.datos || {}); break;
    case 'PAUSA': if (c.Estado === 'CARGANDO') c.Estado = 'PAUSADA'; break;
    case 'REANUDAR': if (c.Estado === 'PAUSADA') c.Estado = 'CARGANDO'; break;
    case 'CIERRE': c.Estado = 'CERRADA'; c.Cierre = new Date(ts); break;
    case 'ANULAR': c.Estado = 'ANULADA'; break;
    default: break;
  }
}

function embAplicarCuadrilla_(c, d) {
  if (d.esquema && EMB_CFG.ESQUEMAS[d.esquema]) c.Esquema = d.esquema;
  if (d.lider != null && d.lider !== '') c.Lider = d.lider;
  if (d.rampa) c.Rampa = d.rampa;
  if (Array.isArray(d.cuadrilla)) {
    for (var n = 1; n <= 3; n++) {
      var p = d.cuadrilla[n - 1] || {};
      c['Rol_' + n] = p.rol || '';
      c['Persona_' + n] = String(p.persona || '').trim();
    }
    c.N_Personas = d.cuadrilla.filter(function (p) { return p && String(p.persona || '').trim(); }).length || d.cuadrilla.length;
  }
}

function embEscribirDerivados_(c, k) {
  c.Coolers = k.conteo.COOLER; c.Narrow = k.conteo.NARROW; c.Segregacion = k.conteo.SEGREGACION;
  c.Pallets = k.pallets; c.Min_Pausa = embRedondear_(k.minPausa, 1); c.Min_Carga = embRedondear_(k.minCarga, 1);
  c.Pallets_Hora = k.pph == null ? '' : embRedondear_(k.pph, 2);
  c.MH_Pallet = k.mhPallet == null ? '' : embRedondear_(k.mhPallet, 2);
  c.Desfase_Salida_Min = k.desfase == null ? '' : embRedondear_(k.desfase, 0);
  c.A_Tiempo = k.aTiempo == null ? '' : (k.aTiempo ? 'Sí' : 'No');
}

function embCargasActivas_() {
  var shC = embHoja_(EMB_CFG.HOJAS.CARGAS, EMB_COLS.CARGAS);
  var cargas = embLeerTabla_(shC).rows.filter(function (c) { return c.Estado === 'CARGANDO' || c.Estado === 'PAUSADA'; });
  if (!cargas.length) return [];
  var abiertas = {};
  cargas.forEach(function (c) { abiertas[c.ID_Carga] = true; });
  var shE = embHoja_(EMB_CFG.HOJAS.EVENTOS, EMB_COLS.EVENTOS);
  var evs = embLeerTabla_(shE, shE.getLastRow() - EMB_CFG.FILAS_SYNC).rows
    .filter(function (r) { return abiertas[r.ID_Carga]; }).map(embNormEvento_);
  var shM = embHoja_(EMB_CFG.HOJAS.MUESTREO, EMB_COLS.MUESTREO);
  var rondas = {}, ultimaMuestra = {};
  embLeerTabla_(shM, shM.getLastRow() - EMB_CFG.FILAS_SYNC).rows.forEach(function (r) {
    if (!abiertas[r.ID_Carga]) return;
    rondas[r.ID_Carga] = Math.max(rondas[r.ID_Carga] || 0, Number(r.Ronda) || 0);
    ultimaMuestra[r.ID_Carga] = Math.max(ultimaMuestra[r.ID_Carga] || 0, embMs_(r.Fecha_Hora) || 0);
  });
  var porCarga = embAgruparPor_(evs, 'carga'), now = Date.now();
  return cargas.map(function (c) {
    var k = embCalcCarga_(c, porCarga[c.ID_Carga] || [], now);
    return {
      id: k.id, unidad: k.unidad, destino: k.destino, rampa: k.rampa, esquema: k.esquema, lider: k.lider,
      horaProg: k.horaProg, estado: k.estado, inicio: k.ini, cuadrilla: k.personas,
      conteo: k.conteo, ids: k.ids, minPausa: k.minPausaCerradas, pausaAbierta: k.pausaAbierta,
      ultimaRonda: rondas[k.id] || 0, ultimaMuestra: ultimaMuestra[k.id] || null
    };
  });
}

function embResolverHoraProg_(d, iniMs) {
  if (d.horaMs && isFinite(Number(d.horaMs))) return Number(d.horaMs);
  var m = /^(\d{1,2}):(\d{2})/.exec(String(d.hora || ''));
  if (!m) return null;
  var t = embInicioDia_(embDiaLima_(iniMs)) + (Number(m[1]) * 60 + Number(m[2])) * EMB_MIN_MS;
  while (t < iniMs - 12 * EMB_HORA_MS) t += EMB_DIA_MS;
  while (t > iniMs + 12 * EMB_HORA_MS) t -= EMB_DIA_MS;
  return t;
}

// ---------------------------------------------------------------------------
// FUENTES EXISTENTES: SALIDAS Y PERSONAL
// ---------------------------------------------------------------------------

function embObtenerSalidas_() {
  var cfg = EMB_CFG.SALIDAS, filas;
  try {
    var fn = cfg.FUNCION ? globalThis[cfg.FUNCION] : null;
    if (typeof fn === 'function') {
      filas = embTablaAObjetos_(fn());
    } else {
      var ss = cfg.SPREADSHEET_ID ? SpreadsheetApp.openById(cfg.SPREADSHEET_ID) : embSs_();
      var sh = ss.getSheetByName(cfg.HOJA);
      if (!sh) return { salidas: [], error: 'No encuentro la hoja "' + cfg.HOJA + '" de salidas. Revisa EMB_CFG.SALIDAS.' };
      var v = sh.getDataRange().getValues().slice(Math.max(0, cfg.FILA_ENCABEZADO - 1));
      filas = embTablaAObjetos_(v);
    }
  } catch (err) {
    return { salidas: [], error: 'No pude leer las salidas: ' + (err && err.message || err) };
  }
  var excluir = cfg.ESTADOS_EXCLUIR.map(embNorm_), tzHoja = embTzHoja_();
  var salidas = [];
  filas.forEach(function (o) {
    var idx = embIndiceCampos_(o);
    var unidad = String(embCampo_(o, idx, cfg.CAMPOS.unidad) || '').trim();
    if (!unidad) return;
    var estado = String(embCampo_(o, idx, cfg.CAMPOS.estado) || '').trim();
    if (excluir.indexOf(embNorm_(estado)) >= 0) return;
    var h = embHora_(embCampo_(o, idx, cfg.CAMPOS.hora), tzHoja);
    salidas.push({
      unidad: unidad.toUpperCase(), destino: String(embCampo_(o, idx, cfg.CAMPOS.destino) || ''),
      rampa: embRampa_(embCampo_(o, idx, cfg.CAMPOS.rampa)), hora: h.hora, horaMs: h.ms,
      estado: estado, productos: String(embCampo_(o, idx, cfg.CAMPOS.productos) || ''),
      flete: String(embCampo_(o, idx, cfg.CAMPOS.flete) || '')
    });
  });
  salidas.sort(function (a, b) { return (a.hora || '99').localeCompare(b.hora || '99') || a.unidad.localeCompare(b.unidad); });
  return { salidas: salidas.slice(0, 400) };
}

function embObtenerPersonal_() {
  var cfg = EMB_CFG.PERSONAL, nombres = {};
  try {
    var fn = cfg.FUNCION ? globalThis[cfg.FUNCION] : null;
    var filas;
    if (typeof fn === 'function') {
      var r = fn();
      if (Array.isArray(r) && r.length && typeof r[0] === 'string') r.forEach(function (n) { nombres[String(n).trim()] = 1; });
      else filas = embTablaAObjetos_(r);
    } else {
      var ss = cfg.SPREADSHEET_ID ? SpreadsheetApp.openById(cfg.SPREADSHEET_ID) : embSs_();
      var sh = ss.getSheetByName(cfg.HOJA);
      if (sh) {
        var v = sh.getDataRange().getValues();
        var alias = cfg.CAMPOS.map(embNorm_), filaEnc = -1, col = -1;
        for (var i = 0; i < Math.min(10, v.length) && filaEnc < 0; i++) {
          for (var j = 0; j < v[i].length; j++) if (alias.indexOf(embNorm_(v[i][j])) >= 0) { filaEnc = i; col = j; break; }
        }
        if (filaEnc >= 0) for (var f = filaEnc + 1; f < v.length; f++) { var n = String(v[f][col] || '').trim(); if (n) nombres[n] = 1; }
      }
    }
    if (filas) filas.forEach(function (o) { var n = String(embCampo_(o, embIndiceCampos_(o), cfg.CAMPOS) || '').trim(); if (n) nombres[n] = 1; });
  } catch (err) { /* sin lista: el líder escribe el nombre */ }
  return Object.keys(nombres).sort(function (a, b) { return a.localeCompare(b, 'es'); });
}

function embTablaAObjetos_(r) {
  if (!r) return [];
  if (typeof r === 'string') { try { r = JSON.parse(r); } catch (e) { return []; } }
  if (!Array.isArray(r)) {
    var k = ['salidas', 'data', 'datos', 'rows', 'filas', 'items'];
    for (var i = 0; i < k.length; i++) if (r[k[i]]) return embTablaAObjetos_(r[k[i]]);
    return [];
  }
  if (r.length && Array.isArray(r[0])) {
    var enc = r[0].map(String);
    return r.slice(1).map(function (f) { var o = {}; enc.forEach(function (h, j) { if (h) o[h] = f[j]; }); return o; });
  }
  return r.filter(function (o) { return o && typeof o === 'object'; });
}

function embIndiceCampos_(o) {
  var idx = {};
  Object.keys(o).forEach(function (k) { idx[embNorm_(k)] = k; });
  return idx;
}

function embCampo_(o, idx, alias) {
  for (var i = 0; i < alias.length; i++) {
    var k = idx[embNorm_(alias[i])];
    if (k !== undefined && o[k] !== '' && o[k] != null) return o[k];
  }
  return '';
}

function embHora_(v, tzHoja) {
  if (v instanceof Date) {
    if (v.getFullYear() > 1900) return { hora: embFmt_(v.getTime(), 'HH:mm'), ms: v.getTime() };
    return { hora: Utilities.formatDate(v, tzHoja, 'HH:mm'), ms: null };
  }
  if (typeof v === 'number' && v >= 0 && v < 1) {
    var min = Math.round(v * 1440);
    return { hora: embPad_(Math.floor(min / 60) % 24) + ':' + embPad_(min % 60), ms: null };
  }
  var m = /(\d{1,2}):(\d{2})/.exec(String(v || ''));
  if (m) {
    var h = Number(m[1]);
    if (/p\.?\s*m/i.test(String(v)) && h < 12) h += 12;
    if (/a\.?\s*m/i.test(String(v)) && h === 12) h = 0;
    return { hora: embPad_(h) + ':' + m[2], ms: null };
  }
  return { hora: '', ms: null };
}

function embRampa_(v) {
  var m = /(\d+)/.exec(String(v == null ? '' : v));
  return m ? String(Number(m[1])) : '';
}

function embConfigCliente_() {
  return {
    titulo: EMB_CFG.TITULO, rampas: EMB_CFG.RAMPAS, esquemas: EMB_CFG.ESQUEMAS, roles: EMB_CFG.ROLES,
    tiposPallet: EMB_CFG.TIPOS_PALLET, motivosPausa: EMB_CFG.MOTIVOS_PAUSA, estadosMuestreo: EMB_CFG.ESTADOS_MUESTREO,
    muestreoMin: EMB_CFG.MUESTREO_MIN, toleranciaMin: EMB_CFG.TOLERANCIA_SALIDA_MIN,
    factorCapacidad: EMB_CFG.FACTOR_CAPACIDAD, turnos: EMB_CFG.TURNOS.map(function (t) { return t.nombre; }),
    personasEquipo: EMB_CFG.PERSONAS_EQUIPO, minUnidadesEstandar: EMB_CFG.MIN_UNIDADES_ESTANDAR
  };
}

// ---------------------------------------------------------------------------
// LECTURA / ESCRITURA DE HOJAS
// ---------------------------------------------------------------------------

function embSs_() {
  return EMB_CFG.SPREADSHEET_ID ? SpreadsheetApp.openById(EMB_CFG.SPREADSHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
}

function embHoja_(nombre, cols) {
  var ss = embSs_(), sh = ss.getSheetByName(nombre);
  if (!sh) {
    sh = ss.insertSheet(nombre);
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
    return sh;
  }
  var lastCol = sh.getLastColumn();
  var enc = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
  var faltan = cols.filter(function (c) { return enc.indexOf(c) < 0; });
  if (faltan.length) sh.getRange(1, enc.length + 1, 1, faltan.length).setValues([faltan]).setFontWeight('bold');
  return sh;
}

var embSetupHecho_ = false;
function embSetupSilencioso_() {
  if (embSetupHecho_) return;
  embHoja_(EMB_CFG.HOJAS.CARGAS, EMB_COLS.CARGAS);
  embHoja_(EMB_CFG.HOJAS.EVENTOS, EMB_COLS.EVENTOS);
  embHoja_(EMB_CFG.HOJAS.MUESTREO, EMB_COLS.MUESTREO);
  embSetupHecho_ = true;
}

function embLeerTabla_(sh, desdeFila) {
  var last = sh.getLastRow(), lastCol = sh.getLastColumn();
  var headers = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
  var ini = Math.max(2, desdeFila || 2), rows = [];
  if (last >= ini && lastCol) {
    sh.getRange(ini, 1, last - ini + 1, lastCol).getValues().forEach(function (v, i) {
      var o = { _fila: ini + i };
      headers.forEach(function (h, j) { o[h] = v[j]; });
      rows.push(o);
    });
  }
  return { headers: headers, rows: rows };
}

function embIdsRecientes_(sh) {
  var last = sh.getLastRow(), ids = {};
  if (last < 2) return ids;
  var ini = Math.max(2, last - EMB_CFG.FILAS_SYNC);
  sh.getRange(ini, 1, last - ini + 1, 1).getValues().forEach(function (v) { if (v[0]) ids[v[0]] = true; });
  return ids;
}

function embAppend_(sh, headers, objs) {
  if (!objs.length) return;
  var filas = objs.map(function (o) { return embFilaDesdeObj_(o, headers); });
  var ini = sh.getLastRow() + 1;
  sh.getRange(ini, 1, filas.length, headers.length).setValues(filas);
  objs.forEach(function (o, i) { o._fila = ini + i; });
}

function embFilaDesdeObj_(o, headers) {
  return headers.map(function (h) { return o[h] === undefined || o[h] === null ? '' : o[h]; });
}

function embLeerTodo_() {
  var cargas = embLeerTabla_(embHoja_(EMB_CFG.HOJAS.CARGAS, EMB_COLS.CARGAS)).rows;
  var eventos = embLeerTabla_(embHoja_(EMB_CFG.HOJAS.EVENTOS, EMB_COLS.EVENTOS)).rows.map(embNormEvento_);
  var muestras = embLeerTabla_(embHoja_(EMB_CFG.HOJAS.MUESTREO, EMB_COLS.MUESTREO)).rows.map(embNormMuestra_);
  return { cargas: cargas, evPorCarga: embAgruparPor_(eventos, 'carga'), muPorCarga: embAgruparPor_(muestras, 'carga') };
}

function embNormEvento_(r) {
  return {
    id: String(r.ID_Evento || ''), carga: String(r.ID_Carga || ''), ts: embMs_(r.Fecha_Hora) || 0,
    tipo: String(r.Tipo || ''), detalle: String(r.Detalle || ''), ref: String(r.Ref_Evento || '')
  };
}

function embNormMuestra_(r) {
  return {
    id: String(r.ID_Muestra || ''), carga: String(r.ID_Carga || ''), ts: embMs_(r.Fecha_Hora) || 0,
    ronda: Number(r.Ronda) || 0, rol: String(r.Rol || ''), persona: String(r.Persona || '').trim(), estado: String(r.Estado || '')
  };
}

// ---------------------------------------------------------------------------
// UTILIDADES
// ---------------------------------------------------------------------------

function embAuth_(token) {
  var c = CacheService.getScriptCache(), k = 'emb_t_' + token;
  if (!token || !c.get(k)) throw new Error('AUTH: la sesión venció, ingresa el PIN otra vez');
  c.put(k, '1', EMB_CFG.SESION_SEG);
}

function embTs_(ts, now) {
  var n = Number(ts);
  if (!isFinite(n) || n <= 0) return now;
  if (n > now + 5 * EMB_MIN_MS) return now;   // reloj del equipo adelantado
  return n;
}

function embMs_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v.getTime();
  if (typeof v === 'number' && v > 1e11) return v;
  if (typeof v === 'string' && v) { var t = Date.parse(v); return isNaN(t) ? null : t; }
  return null;
}

function embFmt_(ms, f) { return Utilities.formatDate(new Date(ms), EMB_CFG.TZ, f); }
function embDiaLima_(ms) { return embFmt_(ms, 'yyyy-MM-dd'); }
function embInicioDia_(ymd) { return new Date(ymd + 'T00:00:00-05:00').getTime(); }
function embSumarDias_(ymd, n) { return embDiaLima_(embInicioDia_(ymd) + n * EMB_DIA_MS + 12 * EMB_HORA_MS); }
function embMinutoLima_(ms) { return Math.floor((((ms + EMB_OFFSET_LIMA_MS) % EMB_DIA_MS) + EMB_DIA_MS) % EMB_DIA_MS / EMB_MIN_MS); }
function embHoraLima_(ms) { return Math.floor(embMinutoLima_(ms) / 60); }
function embMinDia_(hhmm) { var p = String(hhmm).split(':'); return Number(p[0]) * 60 + (Number(p[1]) || 0); }

function embTurnoDe_(ms) {
  var ymd = embDiaLima_(ms), m = embMinutoLima_(ms), dia = embInicioDia_(ymd);
  for (var i = 0; i < EMB_CFG.TURNOS.length; i++) {
    var t = EMB_CFG.TURNOS[i], a = embMinDia_(t.inicio), b = embMinDia_(t.fin);
    if (a < b) {
      if (m >= a && m < b) return { nombre: t.nombre, fecha: ymd, ini: dia + a * EMB_MIN_MS, fin: dia + b * EMB_MIN_MS };
    } else {
      if (m >= a) return { nombre: t.nombre, fecha: ymd, ini: dia + a * EMB_MIN_MS, fin: dia + EMB_DIA_MS + b * EMB_MIN_MS };
      if (m < b) {
        var ayer = embSumarDias_(ymd, -1);
        return { nombre: t.nombre, fecha: ayer, ini: dia - EMB_DIA_MS + a * EMB_MIN_MS, fin: dia + b * EMB_MIN_MS };
      }
    }
  }
  return { nombre: 'Sin turno', fecha: ymd, ini: dia, fin: dia + EMB_DIA_MS };
}

function embTzHoja_() {
  try { return embSs_().getSpreadsheetTimeZone() || EMB_CFG.TZ; } catch (e) { return EMB_CFG.TZ; }
}

function embAgruparPor_(lista, campo) {
  var g = {};
  lista.forEach(function (x) { var k = x[campo]; if (!k) return; (g[k] || (g[k] = [])).push(x); });
  return g;
}

function embNorm_(s) {
  return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[_\s]+/g, ' ').trim();
}

function embCompararNatural_(a, b) { return String(a).localeCompare(String(b), 'es', { numeric: true }); }
function embCeros_(n) { var a = []; for (var i = 0; i < n; i++) a.push(0); return a; }
function embPad_(n) { return (n < 10 ? '0' : '') + n; }
function embRedondear_(x, d) { var f = Math.pow(10, d); return Math.round(x * f) / f; }
