/* importar.js — Lectura de JSON de sesión, análisis de duplicados y exportación combinada. */
(function () {
  'use strict';

  var L = window.RTLogica;
  var sesiones = [];   // { nombreArchivo, datos, valida, errores }
  var excluidas = {};  // índice -> true (exclusión manual, solo en esta página)

  var entrada = document.getElementById('entrada-json');
  var estado = document.getElementById('estado-importacion');
  var zona = document.getElementById('zona-analisis');
  var tabla = document.getElementById('tabla-sesiones');
  var avisos = document.getElementById('avisos-analisis');
  var botonEnsayos = document.getElementById('boton-csv-ensayos');
  var botonResumen = document.getElementById('boton-csv-resumen');

  function texto(el, t) { el.textContent = t; }

  function leerArchivo(archivo) {
    return new Promise(function (resolver) {
      var lector = new FileReader();
      lector.onload = function () {
        try {
          var datos = JSON.parse(lector.result);
          var v = L.validarSesion(datos);
          resolver({ nombreArchivo: archivo.name, datos: datos, valida: v.ok, errores: v.errores });
        } catch (e) {
          resolver({ nombreArchivo: archivo.name, datos: null, valida: false, errores: ['JSON no válido: ' + e.message] });
        }
      };
      lector.onerror = function () {
        resolver({ nombreArchivo: archivo.name, datos: null, valida: false, errores: ['no se pudo leer el archivo'] });
      };
      lector.readAsText(archivo, 'UTF-8');
    });
  }

  function sesionesIncluidas() {
    return sesiones.filter(function (s, i) { return s.valida && !excluidas[i]; }).map(function (s) { return s.datos; });
  }

  function renderizar() {
    var validas = sesiones.filter(function (s) { return s.valida; }).map(function (s) { return s.datos; });
    var analisis = L.analizarSesiones(validas);
    var indiceValida = -1;

    tabla.innerHTML = '';
    sesiones.forEach(function (s, i) {
      var tr = document.createElement('tr');
      var tdEx = document.createElement('td');
      var check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = !!excluidas[i];
      check.disabled = !s.valida;
      check.addEventListener('change', function () {
        excluidas[i] = check.checked;
        renderizar();
      });
      tdEx.appendChild(check);

      var tdArchivo = document.createElement('td'); texto(tdArchivo, s.nombreArchivo);
      var tdId = document.createElement('td'); texto(tdId, s.valida ? s.datos.id_sesion : '');
      var tdPart = document.createElement('td'); texto(tdPart, s.valida ? s.datos.codigo_participante : '');
      var tdEstado = document.createElement('td');
      var tdNotas = document.createElement('td');

      if (!s.valida) {
        texto(tdEstado, 'No válido');
        texto(tdNotas, s.errores.join('; '));
      } else {
        indiceValida++;
        var info = analisis.informe[indiceValida];
        texto(tdEstado, excluidas[i] ? 'Excluida (solo en esta página)' : (s.datos.estado || ''));
        texto(tdNotas, info.notas.join('; '));
      }
      tr.appendChild(tdEx); tr.appendChild(tdArchivo); tr.appendChild(tdId);
      tr.appendChild(tdPart); tr.appendChild(tdEstado); tr.appendChild(tdNotas);
      tabla.appendChild(tr);
    });

    avisos.innerHTML = '';
    var mensajes = [];
    if (analisis.hayDuplicados) mensajes.push('Se han detectado posibles duplicados. No se eliminan: revísalos y excluye manualmente los que correspondan.');
    if (analisis.hayConfiguracionesDistintas) mensajes.push('Hay sesiones con configuraciones distintas. Compara la columna configuracion_json del CSV resumen antes de agrupar los datos.');
    mensajes.push('Cada sesión es una unidad de resumen. Un mismo participante con varias sesiones no equivale a varias personas independientes.');
    mensajes.forEach(function (m) {
      var p = document.createElement('p');
      p.className = 'aviso';
      texto(p, m);
      avisos.appendChild(p);
    });

    var hayIncluidas = sesionesIncluidas().length > 0;
    botonEnsayos.disabled = !hayIncluidas;
    botonResumen.disabled = !hayIncluidas;
  }

  entrada.addEventListener('change', function () {
    var archivos = Array.prototype.slice.call(entrada.files || []);
    if (archivos.length === 0) return;
    texto(estado, 'Leyendo ' + archivos.length + ' archivo(s)…');
    estado.classList.remove('oculta');
    Promise.all(archivos.map(leerArchivo)).then(function (resultados) {
      // Se acumulan con las ya cargadas, sin reemplazar en silencio
      sesiones = sesiones.concat(resultados);
      var noValidos = resultados.filter(function (r) { return !r.valida; }).length;
      texto(estado, 'Archivos leídos: ' + resultados.length + '. No válidos: ' + noValidos + '. Total cargado: ' + sesiones.length + '.');
      zona.classList.remove('oculta');
      renderizar();
    });
  });

  function descargar(nombre, contenido) {
    var blob = new Blob([contenido], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1000);
  }

  function sello() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }

  botonEnsayos.addEventListener('click', function () {
    var filas = [];
    sesionesIncluidas().forEach(function (s) { filas = filas.concat(L.filasEnsayos(s)); });
    descargar('ensayos_combinados_' + sello() + '.csv', L.generarCsv(L.COLUMNAS_ENSAYOS, filas));
    botonEnsayos.blur();
  });

  botonResumen.addEventListener('click', function () {
    var filas = sesionesIncluidas().map(L.filaResumen);
    descargar('resumen_sesiones_' + sello() + '.csv', L.generarCsv(L.COLUMNAS_RESUMEN, filas));
    botonResumen.blur();
  });
})();
