/*
 * experimento.js — Sesión de tiempo de reacción visual simple con jsPsych 8.4.0.
 * Pantallas de texto: controladas aquí (HTML directo), para que no dependan de la
 * secuencia interna de jsPsych. Ensayos: plugin propio dentro de jsPsych, un bloque
 * de práctica y otro de prueba, cada uno con su propio jsPsych.run().
 * Temporización: jsPsych.pluginAPI.setTimeout / clearAllTimeouts; marca de respuesta:
 * event.timeStamp (misma base que performance.now()); inicio de la cruz: requestAnimationFrame.
 * Resultados: cada cambio se escribe en la carpeta elegida (archivo JSON por sesión)
 * y además en el almacenamiento del navegador como copia de seguridad.
 */
(function () {
  'use strict';

  var L = window.RTLogica;
  var JSPSYCH_VERSION = '8.4.0';
  var PREFIJO = 'rtvs:';
  var ANTICIPACION = L.ESTADO.ANTICIPACION;
  var OMISION = L.ESTADO.OMISION;
  var INCIDENCIA = L.ESTADO.INCIDENCIA;

  var ESC = document.getElementById('escenario');
  var CAPA = document.getElementById('capa-pausa');
  var CFG = JSON.parse(JSON.stringify(L.CONFIGURACION_POR_DEFECTO));

  var sesion = null;
  var jsP = null;
  var carpeta = null;                 // carpeta de resultados (File System Access API)
  var colaEscritura = Promise.resolve();
  var contador = { practica: 0, prueba: 0 };
  var espacioAbajo = false;
  var escuchaTecla = null;     // fn(evento) activa durante espera o respuesta
  var escuchaSuelta = null;    // fn() para esperar a que se suelte la barra
  var ensayoActivo = null;     // { interrumpir(motivo) }
  var pausado = false;
  var alReanudar = null;

  function $(i) { return document.getElementById(i); }
  function ahoraIso() { return new Date().toISOString(); }

  function nuevoIdSesion() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'ses-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  // ---------- Guardado: carpeta del ordenador + copia en el navegador ----------
  function mostrarAvisoGuardado(texto) {
    var a = $('aviso-guardado');
    a.textContent = texto;
    a.hidden = false;
  }

  function dosDigitos(n) { return (n < 10 ? '0' : '') + n; }

  // "01/12/2026 10:32:05" (hora local)
  function fechaHoraLocal(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return dosDigitos(d.getDate()) + '/' + dosDigitos(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' +
      dosDigitos(d.getHours()) + ':' + dosDigitos(d.getMinutes()) + ':' + dosDigitos(d.getSeconds());
  }

  // "2026-12-01_10-32-05" para el nombre del archivo
  function marcaArchivo(iso) {
    var d = new Date(iso);
    return d.getFullYear() + '-' + dosDigitos(d.getMonth() + 1) + '-' + dosDigitos(d.getDate()) + '_' +
      dosDigitos(d.getHours()) + '-' + dosDigitos(d.getMinutes()) + '-' + dosDigitos(d.getSeconds());
  }

  // Números con coma decimal para que Excel en español los lea como números
  function numeroEs(x, decimales) {
    if (x === null || x === undefined) return '';
    return String(Number(x).toFixed(decimales)).replace('.', ',');
  }

  function celda(t) {
    t = String(t === null || t === undefined ? '' : t);
    return /[;"\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }

  // Un único CSV por sesión, pensado para abrirlo en Excel: ensayos y, al final, el resumen
  function csvSencillo(s) {
    var filas = [['Código participante', 'Fecha y hora', 'Fase', 'Intento', 'Tiempo de reacción (ms)', 'Estado', 'Observaciones']];
    s.ensayos.forEach(function (e) {
      filas.push([
        s.codigo_participante,
        fechaHoraLocal(e.fecha_hora),
        e.fase === 'práctica' ? 'Práctica' : 'Prueba',
        e.numero_ensayo,
        numeroEs(e.tiempo_reaccion_ms, 1),
        e.estado,
        e.motivo_invalidez
      ]);
    });
    var r = L.resumenSesion(s);
    filas.push([]);
    filas.push(['Código participante', s.codigo_participante]);
    filas.push(['Código del equipo', s.codigo_equipo]);
    filas.push(['Inicio de la sesión', fechaHoraLocal(s.fecha_inicio)]);
    filas.push(['Media de tiempos de reacción válidos (ms)', numeroEs(r.media_ms, 1)]);
    filas.push(['Número de intentos válidos', r.n_validos]);
    filas.push(['Número de anticipaciones', r.n_anticipaciones]);
    filas.push(['Número de omisiones', r.n_omisiones]);
    filas.push(['Incidencias (pérdidas de foco)', s.incidencias.length]);
    return '﻿' + filas.map(function (f) {
      return f.map(celda).join(';');
    }).join('\r\n') + '\r\n';
  }

  // Copia de seguridad: todos los datos quedan en el almacenamiento del navegador.
  // Además, después de cada cambio se reescribe UN solo archivo en la carpeta elegida
  // (todos_los_datos.csv) con todas las sesiones, para que nada se pierda.
  function guardar() {
    try {
      localStorage.setItem(PREFIJO + sesion.id_sesion, JSON.stringify(sesion));
    } catch (e) {
      mostrarAvisoGuardado('No se pudo guardar en este navegador. Avisa al investigador.');
    }
    escribirEnCarpeta();
  }

  function escribirEnCarpeta() {
    if (!carpeta) return;
    var contenido = csvTodos(todasLasSesiones());
    // Las escrituras se encadenan para no solaparse
    colaEscritura = colaEscritura.then(function () {
      return carpeta.getFileHandle('todos_los_datos.csv', { create: true })
        .then(function (fh) { return fh.createWritable(); })
        .then(function (w) { return w.write(contenido).then(function () { return w.close(); }); });
    }).catch(function () {
      mostrarAvisoGuardado('No se puede escribir en la carpeta. Si tienes abierto todos_los_datos.csv en Excel, ciérralo. Avisa al investigador.');
    });
  }

  // Todas las sesiones guardadas en este navegador, de la más antigua a la más reciente
  function todasLasSesiones() {
    var lista = [];
    for (var i = 0; i < localStorage.length; i++) {
      var clave = localStorage.key(i);
      if (clave.indexOf(PREFIJO) !== 0) continue;
      try { lista.push(JSON.parse(localStorage.getItem(clave))); } catch (e) { /* registro no legible */ }
    }
    lista = lista.filter(function (s) { return s && s.ensayos; });
    lista.sort(function (a, b) { return String(a.fecha_inicio).localeCompare(String(b.fecha_inicio)); });
    return lista;
  }

  // Un único CSV (Excel) con todas las sesiones: una fila por intento y, debajo, un resumen por sesión
  function csvTodos(sesiones) {
    var filas = [['Código participante', 'Código equipo', 'ID sesión', 'Fecha y hora', 'Fase', 'Intento',
                  'Tiempo de reacción (ms)', 'Estado', 'Observaciones']];
    sesiones.forEach(function (s) {
      s.ensayos.forEach(function (e) {
        filas.push([s.codigo_participante, s.codigo_equipo, s.id_sesion, fechaHoraLocal(e.fecha_hora),
          e.fase === 'práctica' ? 'Práctica' : 'Prueba', e.numero_ensayo,
          numeroEs(e.tiempo_reaccion_ms, 1), e.estado, e.motivo_invalidez]);
      });
    });
    filas.push([]);
    filas.push(['RESUMEN POR SESIÓN']);
    filas.push(['Código participante', 'Código equipo', 'ID sesión', 'Inicio de la sesión', 'Estado',
                'Media válidos (ms)', 'Intentos válidos', 'Anticipaciones', 'Omisiones', 'Incidencias (pérdidas de foco)']);
    sesiones.forEach(function (s) {
      var r = L.resumenSesion(s);
      filas.push([s.codigo_participante, s.codigo_equipo, s.id_sesion, fechaHoraLocal(s.fecha_inicio),
        s.estado === 'completada' ? 'Completada' : 'Incompleta',
        numeroEs(r.media_ms, 1), r.n_validos, r.n_anticipaciones, r.n_omisiones, s.incidencias.length]);
    });
    return '﻿' + filas.map(function (f) {
      return f.map(celda).join(';');
    }).join('\r\n') + '\r\n';
  }

  function exportarTodos() {
    var sesiones = todasLasSesiones();
    if (sesiones.length === 0) {
      mostrarErrorInicio('Todavía no hay datos guardados en este navegador.');
      return;
    }
    var blob = new Blob([csvTodos(sesiones)], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'todos_los_datos_' + marcaArchivo(new Date().toISOString()) + '.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1000);
  }

  // ---------- Teclado: solo barra espaciadora ----------
  function esEspacio(e) { return e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar'; }
  function enCampoDeTexto(e) {
    var t = e.target;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  }

  document.addEventListener('keydown', function (e) {
    if (!esEspacio(e) || enCampoDeTexto(e)) return;
    e.preventDefault();                 // evita que espacio desplace la página o active botones
    if (e.repeat) return;               // repetición automática de tecla mantenida: ignorada
    espacioAbajo = true;
    if (escuchaTecla) escuchaTecla(e);
  });

  document.addEventListener('keyup', function (e) {
    if (!esEspacio(e) || enCampoDeTexto(e)) return;
    e.preventDefault();
    espacioAbajo = false;
    if (escuchaSuelta) {
      var f = escuchaSuelta;
      escuchaSuelta = null;
      f();
    }
  });

  // ---------- Foco y pestaña: incidencia + pausa hasta reanudación explícita ----------
  function alPerderFoco(motivo) {
    if (!sesion || sesion.estado !== 'en_curso' || pausado) return;
    pausado = true;
    espacioAbajo = false;
    if (ensayoActivo) {
      ensayoActivo.interrumpir('incidencia técnica: ' + motivo);
    } else {
      sesion.incidencias.push({ fecha_hora: ahoraIso(), ensayo: null, detalle: motivo });
      guardar();
    }
    CAPA.hidden = false;
  }

  window.addEventListener('blur', function () { alPerderFoco('la ventana ha perdido el foco'); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) alPerderFoco('la pestaña ha dejado de estar visible');
  });

  function esperarReanudacion(cb) {
    alReanudar = cb;
  }

  $('boton-reanudar').addEventListener('click', function () {
    pausado = false;
    CAPA.hidden = true;
    var f = alReanudar;
    alReanudar = null;
    if (f) f();
  });

  window.addEventListener('beforeunload', function (e) {
    if (sesion && sesion.estado === 'en_curso') {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // ---------- Dibujo de la cruz ----------
  function htmlCruz(v) {
    var W = 160, T = CFG.grosor_trazo_px;
    var x1 = (W - v.h) / 2, y1 = (W - T) / 2;
    var x2 = (W - T) / 2, y2 = (W - v.v) / 2;
    return '<div id="cruz"><svg width="' + W + '" height="' + W + '" viewBox="0 0 ' + W + ' ' + W +
      '" aria-hidden="true" focusable="false">' +
      '<rect x="' + x1 + '" y="' + y1 + '" width="' + v.h + '" height="' + T + '" fill="#1e1e1e"/>' +
      '<rect x="' + x2 + '" y="' + y2 + '" width="' + T + '" height="' + v.v + '" fill="#1e1e1e"/>' +
      '</svg></div>';
  }

  function mostrarMensaje(texto) {
    ESC.innerHTML = '';
    var d = document.createElement('div');
    d.className = 'mensaje-discreto';
    d.textContent = texto;
    ESC.appendChild(d);
  }

  // ---------- Plugin de ensayo (jsPsych custom plugin) ----------
  function crearPluginEnsayo(fase) {
    return class PluginEnsayo {
      static info = { name: 'reaccion-visual-' + fase, parameters: {} };

      constructor(jsPsychInstancia) {
        this.jsPsych = jsPsychInstancia;
      }

      trial(display) {
        var jsPs = this.jsPsych;
        contador[fase] += 1;
        var numero = contador[fase];
        // Variante e intervalo se eligen independientemente en cada ensayo
        var variante = L.elegirVariante(CFG.variantes);
        var intervalo = L.intervaloAleatorio(CFG.espera_min_ms, CFG.espera_max_ms);
        var fechaHora = ahoraIso();
        var terminado = false;
        var onset = null;

        function finalizar(estado, rt, motivo) {
          if (terminado) return;
          terminado = true;
          escuchaTecla = null;
          jsPs.pluginAPI.clearAllTimeouts();
          ensayoActivo = null;
          sesion.ensayos.push({
            fecha_hora: fechaHora,
            fase: fase === 'practica' ? 'práctica' : 'prueba',
            numero_ensayo: numero,
            variante: variante.id,
            intervalo_espera_ms: intervalo,
            tiempo_reaccion_ms: rt,
            estado: estado,
            motivo_invalidez: motivo || ''
          });
          guardar();
          if (estado === ANTICIPACION && rt === null) {
            mostrarMensaje('Has pulsado antes de tiempo. Espera a que aparezca la cruz.');
            window.setTimeout(function () { jsPs.finishTrial({}); }, 1500);
          } else {
            ESC.innerHTML = '';
            // Se cierra fuera de la pila del evento para no solaparse con el siguiente ensayo
            window.setTimeout(function () { jsPs.finishTrial({}); }, 0);
          }
        }

        // Permite a la pausa por pérdida de foco invalidar este ensayo
        ensayoActivo = {
          interrumpir: function (motivo) {
            if (terminado) return;
            sesion.incidencias.push({ fecha_hora: ahoraIso(), ensayo: numero, detalle: motivo });
            finalizar(INCIDENCIA, null, motivo);
          }
        };

        function mostrarCruz() {
          if (terminado) return;
          escuchaTecla = null;
          ESC.innerHTML = htmlCruz(variante);
          requestAnimationFrame(function () {
            if (terminado) return;
            onset = performance.now();   // aproximación al instante de presentación
            escuchaTecla = function (e) {
              var rt = Math.max(0, e.timeStamp - onset);
              var c = L.clasificarRespuesta(rt, CFG);
              finalizar(c.estado, c.tiempo_reaccion_ms, c.motivo_invalidez);
            };
            jsPs.pluginAPI.setTimeout(function () {
              finalizar(OMISION, null, 'sin respuesta antes de ' + CFG.tiempo_limite_ms + ' ms');
            }, CFG.tiempo_limite_ms);
          });
        }

        function comenzarEspera() {
          if (terminado) return;
          if (pausado) { esperarReanudacion(comenzarEspera); return; }
          if (espacioAbajo) {
            // Tecla mantenida desde el ensayo anterior: exigir liberarla antes de continuar
            mostrarMensaje('Suelta la barra espaciadora para continuar.');
            escuchaSuelta = comenzarEspera;
            return;
          }
          ESC.innerHTML = '';   // pantalla vacía durante la espera
          escuchaTecla = function () {
            finalizar(ANTICIPACION, null, 'respuesta antes de la aparición de la cruz');
          };
          jsPs.pluginAPI.setTimeout(mostrarCruz, intervalo);
        }

        comenzarEspera();
      }
    };
  }

  // ---------- Pantallas de texto (HTML directo, fuera de jsPsych) ----------
  function mostrarPantalla(html, alPulsar) {
    ESC.innerHTML = '<div class="pantalla">' + html + '</div>';
    ESC.hidden = false;
    var boton = ESC.querySelector('#boton-continuar');
    if (boton && alPulsar) {
      boton.addEventListener('click', function () {
        boton.blur();
        escuchaTecla = null;
        alPulsar();
      });
    }
  }

  var htmlInstrucciones =
    '<h1>Tiempo de reacción visual simple</h1>' +
    '<blockquote class="aviso">“Cuando aparezca una cruz en el centro de la pantalla, pulsa la barra espaciadora lo más rápido posible. No pulses antes de verla”.</blockquote>' +
    '<p>Se realizarán 3 ensayos de práctica y después la prueba. Solo se usa la barra espaciadora.</p>' +
    '<p>Entre ensayos, suelta la barra si la tienes pulsada.</p>' +
    '<button id="boton-continuar" type="button">Comenzar la práctica</button>';

  var htmlTransicion =
    '<h1>Práctica terminada</h1>' +
    '<p>Has realizado las ' + CFG.ensayos_practica + ' pruebas de práctica.</p>' +
    '<p>A partir de este momento empieza la prueba real.</p>' +
    '<button id="boton-continuar" type="button">Continuar</button>';

  function mostrarFinal() {
    sesion.estado = 'completada';
    sesion.fecha_fin = ahoraIso();
    guardar();
    mostrarPantalla('<h1>Prueba completada</h1>' +
      '<button id="boton-continuar" type="button">Volver al inicio</button>', volverAlInicio);
  }

  // Vuelve a la pantalla de inicio para una nueva persona, sin recargar la página.
  // Cada persona obtiene su propia sesión y su propio archivo; no se reutiliza nada de la anterior.
  function volverAlInicio() {
    sesion = null;
    contador = { practica: 0, prueba: 0 };
    espacioAbajo = false;
    escuchaTecla = null;
    escuchaSuelta = null;
    ensayoActivo = null;
    pausado = false;
    alReanudar = null;
    CAPA.hidden = true;
    ESC.innerHTML = '';
    ESC.hidden = true;
    $('codigo-participante').value = '';
    mostrarErrorInicio('');
    $('pantalla-inicio').hidden = false;
    $('codigo-participante').focus();
  }

  // ---------- Bloques de ensayos (un jsPsych.run por bloque) ----------
  function correrBloque(fase) {
    var Clase = crearPluginEnsayo(fase);
    var n = fase === 'practica' ? CFG.ensayos_practica : CFG.ensayos_prueba;
    var lista = [];
    for (var i = 0; i < n; i++) lista.push({ type: Clase });

    ESC.innerHTML = '';
    ESC.hidden = false;
    jsP = initJsPsych({
      display_element: ESC,
      on_finish: function () {
        // Se muestra fuera del ciclo de jsPsych para no depender de su limpieza de pantalla
        window.setTimeout(function () {
          if (fase === 'practica') {
            mostrarPantalla(htmlTransicion, function () { correrBloque('prueba'); });
          } else {
            mostrarFinal();
          }
        }, 0);
      }
    });
    jsP.run(lista);
  }

  // ---------- Inicio de sesión ----------
  function mostrarErrorInicio(t) {
    $('error-inicio').textContent = t;
  }

  function iniciarSesion(codigo, equipo) {
    sesion = {
      formato: 'rt-visual-simple',
      formato_version: 1,
      id_sesion: nuevoIdSesion(),
      codigo_participante: codigo,
      codigo_equipo: equipo || '',
      fecha_inicio: ahoraIso(),
      fecha_fin: null,
      estado: 'en_curso',
      metadatos: {
        version_app: L.APP_VERSION,
        jspsych_version: JSPSYCH_VERSION,
        navegador: navigator.userAgent,
        plataforma: navigator.platform || '',
        idioma: navigator.language || '',
        pantalla: { ancho: screen.width, alto: screen.height, dpr: window.devicePixelRatio || 1 },
        zona_horaria: Intl.DateTimeFormat().resolvedOptions().timeZone || ''
      },
      configuracion: JSON.parse(JSON.stringify(CFG)),
      ensayos: [],
      incidencias: []
    };
    contador = { practica: 0, prueba: 0 };
    guardar();

    $('pantalla-inicio').hidden = true;
    mostrarPantalla(htmlInstrucciones, function () { correrBloque('practica'); });
  }

  // ---------- Pantalla de inicio ----------
  $('boton-exportar').addEventListener('click', exportarTodos);

  if (!window.showDirectoryPicker) {
    $('boton-carpeta').hidden = true;
    mostrarErrorInicio('Esta prueba necesita Chrome o Microsoft Edge en el ordenador.');
    $('boton-iniciar').disabled = true;
  }

  $('boton-carpeta').addEventListener('click', function () {
    window.showDirectoryPicker({ mode: 'readwrite' }).then(function (dir) {
      carpeta = dir;
      $('boton-carpeta').textContent = 'Carpeta de resultados: elegida';
      mostrarErrorInicio('');
    }).catch(function () { /* cancelado por el usuario */ });
  });

  $('boton-iniciar').addEventListener('click', function () {
    var codigo = $('codigo-participante').value.trim();
    var equipo = $('codigo-equipo').value.trim();
    if (!carpeta) {
      mostrarErrorInicio('Antes de empezar, elige la carpeta de resultados.');
      return;
    }
    if (!/^[A-Za-z0-9_-]{1,30}$/.test(codigo)) {
      mostrarErrorInicio('El código debe tener de 1 a 30 caracteres: letras sin acentos, números, guion o guion bajo.');
      return;
    }
    if (equipo && !/^[A-Za-z0-9_ -]{1,30}$/.test(equipo)) {
      mostrarErrorInicio('El código del equipo admite de 1 a 30 letras sin acentos, números, espacios, guion o guion bajo.');
      return;
    }
    mostrarErrorInicio('');
    iniciarSesion(codigo, equipo);
  });
})();
