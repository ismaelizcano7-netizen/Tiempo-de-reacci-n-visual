# Tiempo de reacción visual simple — instrucciones

## Archivos

```
index.html            Aplicación de medición (sesión de un participante)
importar.html         Página independiente: importar varios JSON y exportar CSV conjuntos
css/estilo.css        Estilos neutros (fondo gris claro, sin decoración)
js/logica.js          Protocolo: intervalos, variantes, clasificación, estadísticos, CSV, duplicados
js/experimento.js     Sesión con jsPsych 8.4.0 (ensayos, teclado, foco, guardado)
js/importar.js        Lógica de la página de importación
```

## Cómo funciona la recogida de datos

No hay servidor de datos. Cada ordenador guarda los registros en su propio navegador (localStorage) tras cada ensayo. El investigador debe **descargar los archivos** (JSON completo, CSV de ensayos y CSV resumen) al terminar la sesión; después, esos archivos se reúnen en `importar.html`, que trabaja solo en el navegador del investigador y tampoco envía nada a ningún servidor.

## Publicar por HTTPS y compartir por enlace

La aplicación es estática. Cualquier hosting con HTTPS sirve (GitHub Pages, Netlify, un servidor propio).

1. Copia la carpeta completa tal cual (las rutas son relativas).
2. Súbela a tu hosting HTTPS.
3. Comparte el enlace a `index.html`. La página de importación está en `importar.html`.

Para **precargar jsPsych sin depender de la red**, descarga `https://cdn.jsdelivr.net/npm/jspsych@8.4.0/dist/index.browser.min.js`, guárdalo como `js/jspsych.min.js` y cambia en `index.html` la URL del `<script>` de jsPsych por `js/jspsych.min.js`. Durante los ensayos la aplicación no hace peticiones de red.

## Configuración del protocolo

Está en `js/logica.js` (`CONFIGURACION_POR_DEFECTO`) y se guarda completa en cada sesión: umbral de anticipación (100 ms), tiempo límite (2.000 ms), espera aleatoria (1.000–5.000 ms, uniforme entera), 3 ensayos de práctica, 30 de prueba, variantes de cruz y grosor del trazo. Son parámetros del protocolo, no criterios universales. Cambiarlos produce sesiones con configuración distinta, que la página de importación señala.

## Limitaciones de temporización

- El tiempo se mide con `event.timeStamp` de la pulsación y, como inicio, con `performance.now()` en el momento de la cruz tras `requestAnimationFrame`. Eso aproxima el instante de presentación, pero no compensa la latencia de pantalla, del teclado ni del sistema operativo.
- Los resultados dependen del navegador, del sistema, de la frecuencia de refresco y de la carga del equipo. No se promete precisión idéntica entre ordenadores.
- Los navegadores pueden redondear `performance.now()` por seguridad; la resolución efectiva varía.
- Las pulsaciones en el intervalo entre `requestAnimationFrame` y el inicio del escucha (alrededor de 16 ms) pueden no registrarse.

## Qué guarda cada ensayo

Código de participante, identificador de sesión, fecha y hora, fase (práctica/prueba), número de ensayo, variante, intervalo de espera, tiempo de reacción (vacío si no hay tiempo válido), estado (válido, anticipación, omisión, incidencia técnica) y motivo. La sesión guarda además versión de la aplicación, configuración, navegador, plataforma, pantalla, versión de jsPsych y código del equipo si el investigador lo introduce.

## Reglas de respuesta

- Pulsar antes de la cruz: anticipación, sin tiempo; el ensayo termina.
- Respuesta de menos de 100 ms tras aparecer la cruz: se conserva el tiempo y se marca como anticipación.
- Sin respuesta en 2.000 ms: omisión, tiempo vacío.
- Entre 100 ms y menos de 2.000 ms: válido.
- Los ensayos fallidos no se sustituyen.
- La repetición automática de una tecla mantenida se ignora y hay que soltar la barra antes del siguiente ensayo.
- Si la ventana o la pestaña pierden el foco: se registra una incidencia, se invalida el ensayo afectado y la sesión queda en pausa hasta pulsar «Reanudar».

## Pruebas

En el entorno donde se generó el código no se pudo ejecutar nada: no hubo acceso a la terminal ni se pudo abrir la página en el navegador integrado. Todo el código está revisado solo por lectura. Antes de usar la aplicación con participantes, recorre al menos: una sesión completa, una anticipación, una omisión, una pérdida de foco, la descarga de los tres archivos y la importación de dos JSON en `importar.html`.
