/*
 * logica.js — Funciones puras del protocolo (sin acceso al DOM ni a jsPsych).
 * Se usan tanto en la aplicación de medición (experimento.js) como en la
 * página de importación (importar.js), y pueden probarse en Node.js.
 *
 * Versión de la aplicación: ver APP_VERSION.
 */
(function (raiz) {
  'use strict';

  var APP_VERSION = '1.0.0';

  // Configuración del protocolo. Se guarda completa con cada sesión.
  // Estos umbrales son configuraciones del protocolo, no criterios universales.
  var CONFIGURACION_POR_DEFECTO = {
    umbral_anticipacion_ms: 100,      // respuestas < 100 ms tras aparecer la cruz = anticipación
    tiempo_limite_ms: 2000,           // sin respuesta en 2.000 ms = omisión
    espera_min_ms: 1000,              // intervalo aleatorio mínimo antes de la cruz
    espera_max_ms: 5000,              // intervalo aleatorio máximo antes de la cruz
    ensayos_practica: 3,
    ensayos_prueba: 30,
    grosor_trazo_px: 10,
    // Variantes de cruz: longitud total de los brazos horizontal (h) y vertical (v), en px.
    // Tamaño exterior aproximado constante (entre 116 y 124 px, ±3,3 %); mismo grosor y color.
    variantes: [
      { id: 'V1', h: 120, v: 120 },
      { id: 'V2', h: 124, v: 116 },
      { id: 'V3', h: 116, v: 124 },
      { id: 'V4', h: 122, v: 118 },
      { id: 'V5', h: 118, v: 122 }
    ]
  };

  // Estados posibles de un ensayo
  var ESTADO = {
    VALIDO: 'válido',
    ANTICIPACION: 'anticipación',
    OMISION: 'omisión',
    INCIDENCIA: 'incidencia técnica'
  };

  /**
   * Devuelve un número aleatorio entero en [min, max] (ambos incluidos).
   * rng: función que devuelve un número en [0, 1). Por defecto Math.random.
   */
  function intervaloAleatorio(min, max, rng) {
    var r = typeof rng === 'function' ? rng : Math.random;
    return Math.floor(min + r() * (max - min + 1));
  }

  /** Elige una variante de cruz independientemente en cada ensayo. */
  function elegirVariante(variantes, rng) {
    var r = typeof rng === 'function' ? rng : Math.random;
    var indice = Math.min(variantes.length - 1, Math.floor(r() * variantes.length));
    return variantes[indice];
  }

  /**
   * Clasifica una respuesta.
   * tiempoMs: milisegundos desde la aparición de la cruz hasta la pulsación,
   *           o null si no hubo pulsación tras la aparición.
   * Devuelve { estado, tiempo_reaccion_ms, motivo_invalidez }.
   */
  function clasificarRespuesta(tiempoMs, configuracion) {
    var cfg = configuracion || CONFIGURACION_POR_DEFECTO;
    if (tiempoMs === null || tiempoMs === undefined) {
      return { estado: ESTADO.OMISION, tiempo_reaccion_ms: null, motivo_invalidez: 'sin respuesta antes de ' + cfg.tiempo_limite_ms + ' ms' };
    }
    if (tiempoMs < cfg.umbral_anticipacion_ms) {
      // Se conserva el tiempo registrado, pero se marca como anticipación.
      return { estado: ESTADO.ANTICIPACION, tiempo_reaccion_ms: redondear(tiempoMs), motivo_invalidez: 'respuesta inferior a ' + cfg.umbral_anticipacion_ms + ' ms tras aparecer la cruz' };
    }
    if (tiempoMs >= cfg.tiempo_limite_ms) {
      return { estado: ESTADO.OMISION, tiempo_reaccion_ms: null, motivo_invalidez: 'sin respuesta antes de ' + cfg.tiempo_limite_ms + ' ms' };
    }
    return { estado: ESTADO.VALIDO, tiempo_reaccion_ms: redondear(tiempoMs), motivo_invalidez: '' };
  }

  function redondear(x) {
    return Math.round(x * 1000) / 1000;
  }

  /** Media, mediana y desviación típica muestral (n-1). Valores null si no aplican. */
  function estadisticos(valores) {
    var n = valores.length;
    if (n === 0) return { n: 0, media: null, mediana: null, desviacion_tipica: null };
    var suma = 0;
    for (var i = 0; i < n; i++) suma += valores[i];
    var media = suma / n;
    var orden = valores.slice().sort(function (a, b) { return a - b; });
    var mediana = n % 2 === 1 ? orden[(n - 1) / 2] : (orden[n / 2 - 1] + orden[n / 2]) / 2;
    var desv = null;
    if (n > 1) {
      var sc = 0;
      for (var j = 0; j < n; j++) sc += (valores[j] - media) * (valores[j] - media);
      desv = Math.sqrt(sc / (n - 1));
    }
    return {
      n: n,
      media: redondear(media),
      mediana: redondear(mediana),
      desviacion_tipica: desv === null ? null : redondear(desv)
    };
  }

  /**
   * Resumen de una sesión. Solo cuenta los ensayos de prueba (la práctica se excluye).
   * sesion.ensayos: array de ensayos con campos fase, estado, tiempo_reaccion_ms.
   */
  function resumenSesion(sesion) {
    var prueba = (sesion.ensayos || []).filter(function (e) { return e.fase === 'prueba'; });
    var validos = prueba.filter(function (e) { return e.estado === ESTADO.VALIDO; })
                        .map(function (e) { return e.tiempo_reaccion_ms; });
    var est = estadisticos(validos);
    return {
      n_ensayos_prueba: prueba.length,
      n_validos: validos.length,
      media_ms: est.media,
      mediana_ms: est.mediana,
      desviacion_tipica_ms: est.desviacion_tipica,
      n_anticipaciones: prueba.filter(function (e) { return e.estado === ESTADO.ANTICIPACION; }).length,
      n_omisiones: prueba.filter(function (e) { return e.estado === ESTADO.OMISION; }).length,
      n_incidencias: prueba.filter(function (e) { return e.estado === ESTADO.INCIDENCIA; }).length
    };
  }

  /** Serialización estable (claves ordenadas) para comparar configuraciones y detectar duplicados. */
  function jsonEstable(obj) {
    if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
    if (Array.isArray(obj)) return '[' + obj.map(jsonEstable).join(',') + ']';
    var claves = Object.keys(obj).sort();
    return '{' + claves.map(function (k) { return JSON.stringify(k) + ':' + jsonEstable(obj[k]); }).join(',') + '}';
  }

  /** Valor CSV con comillas cuando es necesario. null/undefined => celda vacía (nunca 0). */
  function celdaCsv(v) {
    if (v === null || v === undefined) return '';
    var s = String(v);
    if (/[",;\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  /** Genera CSV con BOM UTF-8 (para que Excel reconozca acentos). */
  function generarCsv(columnas, filas) {
    var lineas = [columnas.map(celdaCsv).join(',')];
    filas.forEach(function (f) {
      lineas.push(columnas.map(function (c) { return celdaCsv(f[c]); }).join(','));
    });
    return '﻿' + lineas.join('\r\n') + '\r\n';
  }

  var COLUMNAS_ENSAYOS = [
    'codigo_participante', 'id_sesion', 'fecha_hora', 'fase', 'numero_ensayo',
    'variante', 'intervalo_espera_ms', 'tiempo_reaccion_ms', 'estado', 'motivo_invalidez',
    'codigo_equipo', 'version_app', 'navegador'
  ];

  /** Filas (una por ensayo) de una sesión, con los metadatos de sesión repetidos. */
  function filasEnsayos(sesion) {
    var meta = sesion.metadatos || {};
    return (sesion.ensayos || []).map(function (e) {
      return {
        codigo_participante: sesion.codigo_participante,
        id_sesion: sesion.id_sesion,
        fecha_hora: e.fecha_hora,
        fase: e.fase,
        numero_ensayo: e.numero_ensayo,
        variante: e.variante,
        intervalo_espera_ms: e.intervalo_espera_ms,
        tiempo_reaccion_ms: e.tiempo_reaccion_ms,
        estado: e.estado,
        motivo_invalidez: e.motivo_invalidez,
        codigo_equipo: sesion.codigo_equipo,
        version_app: meta.version_app,
        navegador: meta.navegador
      };
    });
  }

  var COLUMNAS_RESUMEN = [
    'id_sesion', 'codigo_participante', 'codigo_equipo', 'fecha_inicio', 'estado_sesion',
    'n_ensayos_prueba', 'n_validos', 'media_ms', 'mediana_ms', 'desviacion_tipica_ms',
    'n_anticipaciones', 'n_omisiones', 'n_incidencias', 'version_app', 'navegador', 'configuracion_json'
  ];

  /** Fila resumen de una sesión (una fila por sesión). */
  function filaResumen(sesion) {
    var r = resumenSesion(sesion);
    var meta = sesion.metadatos || {};
    return {
      id_sesion: sesion.id_sesion,
      codigo_participante: sesion.codigo_participante,
      codigo_equipo: sesion.codigo_equipo,
      fecha_inicio: sesion.fecha_inicio,
      estado_sesion: sesion.estado,
      n_ensayos_prueba: r.n_ensayos_prueba,
      n_validos: r.n_validos,
      media_ms: r.media_ms,
      mediana_ms: r.mediana_ms,
      desviacion_tipica_ms: r.desviacion_tipica_ms,
      n_anticipaciones: r.n_anticipaciones,
      n_omisiones: r.n_omisiones,
      n_incidencias: r.n_incidencias,
      version_app: meta.version_app,
      navegador: meta.navegador,
      configuracion_json: jsonEstable(sesion.configuracion || {})
    };
  }

  /**
   * Valida la estructura de un JSON de sesión exportado por esta aplicación.
   * Devuelve { ok, errores[] }.
   */
  function validarSesion(obj) {
    var errores = [];
    if (!obj || typeof obj !== 'object') return { ok: false, errores: ['no es un objeto JSON'] };
    if (obj.formato !== 'rt-visual-simple') errores.push('formato no reconocido');
    if (typeof obj.id_sesion !== 'string' || !obj.id_sesion) errores.push('falta id_sesion');
    if (typeof obj.codigo_participante !== 'string') errores.push('falta codigo_participante');
    if (!Array.isArray(obj.ensayos)) errores.push('falta la lista de ensayos');
    if (!obj.configuracion || typeof obj.configuracion !== 'object') errores.push('falta la configuración');
    return { ok: errores.length === 0, errores: errores };
  }

  /**
   * Analiza un conjunto de sesiones importadas:
   *  - duplicados por id_sesion (mismo id en varios archivos)
   *  - duplicados por contenido idéntico (mismos ensayos y configuración con distinto id)
   *  - configuraciones distintas respecto a la configuración más frecuente
   *  - número de sesiones por código de participante
   * No elimina nada: solo informa.
   */
  function analizarSesiones(sesiones) {
    var porId = {}, porContenido = {}, configs = {}, porParticipante = {};
    sesiones.forEach(function (s, i) {
      var idKey = s.id_sesion;
      (porId[idKey] = porId[idKey] || []).push(i);
      var contenido = jsonEstable({ e: s.ensayos, c: s.configuracion, p: s.codigo_participante });
      (porContenido[contenido] = porContenido[contenido] || []).push(i);
      var cfg = jsonEstable(s.configuracion || {});
      (configs[cfg] = configs[cfg] || []).push(i);
      var p = s.codigo_participante;
      porParticipante[p] = (porParticipante[p] || 0) + 1;
    });

    // Configuración de referencia: la más frecuente
    var refCfg = null, refN = -1;
    Object.keys(configs).forEach(function (k) {
      if (configs[k].length > refN) { refN = configs[k].length; refCfg = k; }
    });

    var informe = sesiones.map(function (s, i) {
      var notas = [];
      if (porId[s.id_sesion].length > 1) notas.push('id_sesion duplicado (' + porId[s.id_sesion].length + ' archivos)');
      var contenido = jsonEstable({ e: s.ensayos, c: s.configuracion, p: s.codigo_participante });
      if (porContenido[contenido].length > 1) notas.push('contenido idéntico a otro archivo');
      var cfg = jsonEstable(s.configuracion || {});
      if (refCfg !== null && cfg !== refCfg) notas.push('configuración distinta de la mayoritaria');
      if (porParticipante[s.codigo_participante] > 1) notas.push('el código de participante aparece en ' + porParticipante[s.codigo_participante] + ' sesiones');
      return { indice: i, id_sesion: s.id_sesion, codigo_participante: s.codigo_participante, notas: notas };
    });

    return {
      informe: informe,
      hayDuplicados: Object.keys(porId).some(function (k) { return porId[k].length > 1; }) ||
                     Object.keys(porContenido).some(function (k) { return porContenido[k].length > 1; }),
      hayConfiguracionesDistintas: Object.keys(configs).length > 1
    };
  }

  var API = {
    APP_VERSION: APP_VERSION,
    CONFIGURACION_POR_DEFECTO: CONFIGURACION_POR_DEFECTO,
    ESTADO: ESTADO,
    COLUMNAS_ENSAYOS: COLUMNAS_ENSAYOS,
    COLUMNAS_RESUMEN: COLUMNAS_RESUMEN,
    intervaloAleatorio: intervaloAleatorio,
    elegirVariante: elegirVariante,
    clasificarRespuesta: clasificarRespuesta,
    estadisticos: estadisticos,
    resumenSesion: resumenSesion,
    jsonEstable: jsonEstable,
    celdaCsv: celdaCsv,
    generarCsv: generarCsv,
    filasEnsayos: filasEnsayos,
    filaResumen: filaResumen,
    validarSesion: validarSesion,
    analizarSesiones: analizarSesiones
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = API;
  } else {
    raiz.RTLogica = API;
  }
})(typeof window !== 'undefined' ? window : this);
