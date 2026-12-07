/* =========================================================
   app.js – Genera el índice y las fichas a partir del catálogo

   Qué hace, en orden:
   1. Consigue el catálogo de canciones y la clave de Drive:
      - en la web publicada, descifrando datos.cifrados.json con la
        contraseña de la tuna (ver "Contraseña y catálogo cifrado");
      - probando en local, leyendo canciones.json y clave-web.json.
   2. Con cada canción fabrica su enlace del índice y su ficha (HTML).
   3. Mete ese HTML en la página.

   La navegación sigue siendo la del CSS (:target): este archivo solo
   escribe las mismas etiquetas y clases que antes estaban a mano en
   index.html, así que el aspecto y las URLs no cambian.
   ========================================================= */


/* ---------- Miniaturas ---------- */
/* Cada cuadrado de material enseña una imagen pequeña del archivo, que hace
   Drive: la primera página de un PDF, la foto reducida o un fotograma del vídeo.
   Los audios llevan en su lugar el dibujo de una onda de sonido. Arnau las dio
   por buenas el 07/12/2026 (ver registro de decisiones).
   Para quitarlas basta con poner false: los cuadrados vuelven a ser solo texto.
   Su CSS está junto en estilos.css, sección "8 bis. Miniaturas". */
const MOSTRAR_MINIATURAS = true;

/* Ancho en píxeles que se pide a Drive. Un cuadrado mide unos 100 px de CSS en el
   móvil y el móvil usa 2 o 3 píxeles reales por cada uno: con 320 se ve nítida y
   cada miniatura pesa poco (unos 10-30 KB). */
const ANCHO_MINIATURA = 320;


/* ---------- Tipos de material ---------- */
/* Los únicos tipos permitidos en canciones.json, en el orden en que salen
   las filas de la ficha. Para cada uno: el título de su fila (en singular si
   hay uno solo, en plural si hay varios) y cómo se escribe en el resumen
   ("1 letra · 6 audios"). */
const TIPOS = {
  letra:     { titulo: 'Letra',     tituloPlural: 'Letras',     singular: 'letra',     plural: 'letras' },
  tablatura: { titulo: 'Tablatura', tituloPlural: 'Tablaturas', singular: 'tablatura', plural: 'tablaturas' },
  partitura: { titulo: 'Partitura', tituloPlural: 'Partituras', singular: 'partitura', plural: 'partituras' },
  audio:     { titulo: 'Audio',     tituloPlural: 'Audios',     singular: 'audio',     plural: 'audios' },
  video:     { titulo: 'Vídeo',     tituloPlural: 'Vídeos',     singular: 'vídeo',     plural: 'vídeos' },
};


/* ---------- Acceso a Drive ---------- */
/* Clave de API de la web (proyecto "cancionero" de Google Cloud, cuenta de la tuna).
   El navegador de cada visitante la necesita para pedir los archivos. Está limitada
   en Google Cloud: solo sirve para la API de Drive, solo lee archivos que ya son
   públicos y solo funciona desde las direcciones de nuestra web.
   Ya no está escrita aquí: en la web publicada llega cifrada junto al catálogo, y
   probando en local se lee de clave-web.json (que nunca se copia a la web pública).
   Se rellena al arrancar, antes de pintar ninguna ficha.
   No es la clave del script de la Fase 3, que sí va escondida en un secret. */
let claveApi = '';

/* Dirección que entrega el archivo tal cual (los bytes del mp3, de la foto…),
   en vez de la página de Drive que se veía con el iframe. */
function urlArchivo(idDrive) {
  return `https://www.googleapis.com/drive/v3/files/${idDrive}?alt=media&key=${claveApi}`;
}

/* Dirección que devuelve solo cuándo se cambió el archivo por última vez
   (modifiedTime), para saber si la copia guardada en el móvil sigue al día */
function urlDatosArchivo(idDrive) {
  return `https://www.googleapis.com/drive/v3/files/${idDrive}?fields=modifiedTime&key=${claveApi}`;
}

/* Página del archivo en Drive, para el enlace de repuesto si algo no carga */
function urlEnDrive(idDrive) {
  return `https://drive.google.com/file/d/${idDrive}/view`;
}

/* Velocidades del reproductor: 1 = normal. Al ir más lento, el navegador
   mantiene el tono (no suena más grave). */
const VELOCIDADES = [0.5, 0.75, 1];


/* ---------- Pedir archivos a Drive gastando pocas descargas ---------- */
/* Google corta las descargas desde una misma conexión cuando ve unas decenas
   seguidas (ver registro de decisiones, 03/12/2026). Para no llegar a eso:
   1. Cada audio, foto o PDF se descarga entero, de una vez, y luego se reproduce
      o se dibuja desde la memoria del móvil. Antes, el reproductor pedía el audio
      a trozos (al empezar, al saltar, al reanudar tras una pausa): una descarga
      por trozo.
   2. Lo descargado se guarda en un almacén del navegador (Cache API): volver a
      abrirlo no gasta ninguna descarga. Antes de usar la copia se pregunta a Drive
      la fecha del archivo (una consulta pequeña a la que no afecta el bloqueo):
      si lo han cambiado, se descarga otra vez.
   3. Si Google bloquea, se recuerda durante una hora y mientras tanto se va
      directamente al visor de Drive, sin insistir.
   Los vídeos no entran: pesan demasiado para bajarlos enteros (ver htmlReproductor). */

const NOMBRE_ALMACEN = 'cancionero-archivos-v1';
const CLAVE_BLOQUEO = 'cancionero-drive-bloqueado-hasta';
const DURACION_BLOQUEO = 60 * 60 * 1000;   // una hora, en milisegundos

/* Devuelve el archivo entero (un Blob: sus bytes y su tipo, como "audio/mp4"),
   del almacén si hay copia al día, o de Drive si no. */
async function obtenerArchivo(idDrive) {
  const almacen = await abrirAlmacen();
  // El almacén guarda cada archivo con una dirección; esta es inventada, solo sirve de nombre
  const nombreCopia = urlCompleta(`drive/${idDrive}`);
  const copia = almacen ? await almacen.match(nombreCopia) : undefined;

  let modificado;
  try {
    modificado = await pedirFechaArchivo(idDrive);
  } catch (error) {
    if (copia) return copia.blob();   // sin poder preguntar, mejor la copia que nada
    throw error;
  }
  if (copia && copia.headers.get('X-Modificado') === modificado) {
    return copia.blob();
  }

  const archivo = await descargarArchivo(idDrive);
  if (almacen) {
    // Se guarda junto con su fecha, para compararla la próxima vez.
    // Sin await: no hace falta esperar a que se guarde para enseñarlo.
    const nuevaCopia = new Response(archivo, {
      headers: { 'Content-Type': archivo.type, 'X-Modificado': modificado },
    });
    almacen.put(nombreCopia, nuevaCopia)
      .catch(error => console.warn('No se pudo guardar el archivo en el móvil:', error));
  }
  return archivo;
}

/* El almacén solo existe en páginas con https o en localhost: probando en el
   móvil por la wifi (http://192.168…) no hay, y todo funciona igual sin guardar. */
async function abrirAlmacen() {
  if (!('caches' in window)) return null;
  try {
    return await caches.open(NOMBRE_ALMACEN);
  } catch {
    return null;
  }
}

async function pedirFechaArchivo(idDrive) {
  const respuesta = await fetch(urlDatosArchivo(idDrive));
  if (!respuesta.ok) throw new Error('Drive respondió ' + respuesta.status);
  return (await respuesta.json()).modifiedTime;
}

/* Descarga el archivo entero de Drive. Si ve el bloqueo, lo recuerda. */
async function descargarArchivo(idDrive) {
  if (driveBloqueado()) throw new Error('Google bloqueó las descargas hace menos de una hora');

  let respuesta;
  try {
    respuesta = await fetch(urlArchivo(idDrive));
  } catch (error) {
    // Sin respuesta que se pueda leer: o no hay conexión, o es la página de bloqueo
    // de Google, que puede que no deje leerse desde otra web
    if (navigator.onLine) recordarBloqueo();
    throw error;
  }

  if (!respuesta.ok) {
    if (esPaginaDeBloqueo(respuesta)) recordarBloqueo();
    throw new Error('Drive respondió ' + respuesta.status);
  }
  return respuesta.blob();
}

/* La página de bloqueo es un 403 en HTML (o un 429, "demasiadas peticiones");
   los demás errores de Drive (clave mal puesta, archivo no público…) vienen en
   JSON y no son un bloqueo */
function esPaginaDeBloqueo(respuesta) {
  const tipo = respuesta.headers.get('Content-Type') || '';
  return respuesta.status === 429 || (respuesta.status === 403 && !tipo.includes('json'));
}

/* Cuando un vídeo falla, el navegador no dice por qué: puede ser el bloqueo, pero
   también un formato que el móvil no sabe reproducir. Para no confundirlos, se
   pide a Drive el primer byte del archivo (una descarga mínima, solo cuando hay
   un fallo) y se mira la respuesta. Si es el bloqueo, se recuerda, y el resto del
   material irá directo al visor de Drive. */
async function comprobarBloqueo(idDrive) {
  if (driveBloqueado() || !navigator.onLine) return;
  try {
    const respuesta = await fetch(urlArchivo(idDrive), { headers: { Range: 'bytes=0-0' } });
    if (esPaginaDeBloqueo(respuesta)) recordarBloqueo();
  } catch {
    recordarBloqueo();   // sin respuesta legible estando conectado: la página de bloqueo
  }
}

/* El bloqueo se recuerda en localStorage, un cajón de datos del navegador que
   no se borra al cerrar la página. Solo se guarda una hora, nada de la persona.
   try: algunos navegadores en modo privado no dejan usarlo. */
function driveBloqueado() {
  try {
    return Date.now() < Number(localStorage.getItem(CLAVE_BLOQUEO));
  } catch {
    return false;
  }
}

function recordarBloqueo() {
  console.warn('Google bloquea las descargas desde esta conexión: se usará el visor de Drive durante una hora.');
  try {
    localStorage.setItem(CLAVE_BLOQUEO, Date.now() + DURACION_BLOQUEO);
  } catch {
    // Sin localStorage no se recuerda: cada archivo lo intentará y saltará al visor de Drive
  }
}


/* ---------- Iconos ---------- */
/* Dibujos SVG: líneas trazadas sobre una cuadrícula de 24 × 24 (viewBox).
   "M x y" mueve el lápiz sin pintar y "L x y" pinta una línea hasta ese punto.
   El color, el grosor y el tamaño los pone el CSS (.icono), así que los dos iconos
   son iguales en todos los móviles, al revés que los caracteres ← y ✕.
   aria-hidden: los lectores de pantalla se lo saltan, porque el texto de al lado ya
   dice lo que hace el enlace. */
const ICONO_VOLVER = '<svg class="icono" viewBox="0 0 24 24" aria-hidden="true">' +
                     '<path d="M19 12 L5 12 M11 6 L5 12 L11 18"/></svg>';
const ICONO_CERRAR = '<svg class="icono" viewBox="0 0 24 24" aria-hidden="true">' +
                     '<path d="M6 6 L18 18 M18 6 L6 18"/></svg>';
// Atril: cuatro esquinas hacia fuera (agrandar); salir: hacia dentro (encoger)
const ICONO_ATRIL = '<svg class="icono" viewBox="0 0 24 24" aria-hidden="true">' +
                    '<path d="M4 9 L4 4 L9 4 M15 4 L20 4 L20 9 M20 15 L20 20 L15 20 M9 20 L4 20 L4 15"/></svg>';
const ICONO_SALIR_ATRIL = '<svg class="icono" viewBox="0 0 24 24" aria-hidden="true">' +
                          '<path d="M9 4 L9 9 L4 9 M20 9 L15 9 L15 4 M15 20 L15 15 L20 15 M4 15 L9 15 L9 20"/></svg>';


/* ---------- Contraseña y catálogo cifrado (web publicada) ---------- */
/* La web publicada está en un repositorio público, a la vista de cualquiera. Para
   que sin ser de la tuna no se vea qué canciones hay ni los códigos de los
   archivos de Drive, el catálogo y la clave de Drive van cifrados en
   datos.cifrados.json con una contraseña común de la tuna (ver registro de
   decisiones, 05/12/2026). Lo prepara scripts/publicar.mjs, con el mismo formato.

   La contraseña se reparte dentro del enlace ("enlace mágico"):
     https://…/#clave=<contraseña>
   Lo que va detrás de # (el hash) nunca sale del móvil: el navegador no se lo
   manda a GitHub. Al abrirlo, la web guarda la contraseña en el móvil
   (localStorage) y la borra de la dirección al momento.

   Cómo se descifra (Web Crypto, lo que trae el navegador; nada de fuera):
   1. PBKDF2 convierte la contraseña en una llave de 256 bits. Repite la cuenta
      cientos de miles de veces a propósito: al móvil le cuesta una fracción de
      segundo, pero a quien quiera adivinarla probando millones de contraseñas
      se le hace eterno. La "sal" (bytes al azar guardados en el archivo) hace
      que la misma contraseña dé otra llave cada vez que se cifra.
   2. AES-GCM descifra los datos con esa llave. Además comprueba que nada se ha
      cambiado: con otra contraseña no da datos raros, sino un error. Así se
      sabe que la contraseña es incorrecta. El "iv" es otro valor al azar que
      necesita AES-GCM, también guardado en el archivo. */

const CLAVE_CONTRASENA = 'cancionero-contrasena';   // nombre del cajón en localStorage
const PREFIJO_ENLACE = '#clave=';

/* Si la dirección trae #clave=…, lee la contraseña y quita el hash sin recargar.
   history.replaceState cambia la dirección de la barra y del historial (el botón
   atrás) sin moverse de la página, así #clave= no se ve y no se cuela al compartir
   el enlace de una canción. Devuelve la contraseña o null. No la guarda: eso se
   hace cuando se comprueba que vale, para no pisar una buena con un enlace mal copiado. */
function leerContrasenaDelEnlace() {
  if (!location.hash.startsWith(PREFIJO_ENLACE)) return null;
  const escrita = location.hash.slice(PREFIJO_ENLACE.length);
  history.replaceState(null, '', location.pathname + location.search);

  let contrasena;
  try {
    // En un enlace, los espacios y algunos símbolos van "codificados" (un espacio es %20)
    contrasena = limpiarContrasena(decodeURIComponent(escrita));
  } catch {
    contrasena = limpiarContrasena(escrita);   // un % suelto: se usa tal cual
  }
  return contrasena || null;
}

/* Misma limpieza aquí y en el script: sin espacios a los lados, y las letras con
   tilde escritas siempre igual (normalize), venga de un móvil o de otro */
function limpiarContrasena(texto) {
  return texto.normalize('NFC').trim();
}

/* localStorage, con try: algunos navegadores en modo privado no dejan usarlo.
   Entonces no se recuerda y se pide la contraseña cada vez. */
function leerContrasenaGuardada() {
  try {
    return localStorage.getItem(CLAVE_CONTRASENA);
  } catch {
    return null;
  }
}

function guardarContrasena(contrasena) {
  try {
    localStorage.setItem(CLAVE_CONTRASENA, contrasena);
  } catch {
    // Sin localStorage: vale para esta visita, pero la próxima la volverá a pedir
  }
}

function olvidarContrasena() {
  try {
    localStorage.removeItem(CLAVE_CONTRASENA);
  } catch {
    // Nada que borrar
  }
}

/* Pide datos.cifrados.json. Si no existe (404), es que estamos probando en local:
   devuelve null. cache: 'no-cache' pregunta siempre al servidor si hay versión
   nueva: si se cambia la contraseña, el móvil no se queda con el archivo viejo. */
async function pedirCatalogoCifrado() {
  const respuesta = await fetch('datos.cifrados.json', { cache: 'no-cache' });
  if (respuesta.status === 404) return null;
  if (!respuesta.ok) throw new Error('El servidor respondió ' + respuesta.status + ' al pedir datos.cifrados.json');
  return respuesta.json();
}

/* Web publicada: prueba con la contraseña guardada y, si no hay o ya no vale, la pide */
async function abrirCatalogoCifrado(cifrado) {
  // Web Crypto solo existe en páginas con https (o en localhost)
  if (!window.crypto || !crypto.subtle) {
    throw new Error('Este navegador no tiene Web Crypto (¿página sin https?)');
  }

  // La del enlace, si se acaba de abrir; si no, la que se guardó otra vez.
  // Se usa la del enlace directamente (no desde localStorage) para que funcione
  // aunque el navegador no deje guardar nada.
  const contrasena = contrasenaDelEnlace || leerContrasenaGuardada();
  if (!contrasena) {
    pedirContrasena(cifrado);
    return;
  }

  const datos = await descifrarCatalogo(cifrado, contrasena);
  if (datos) {
    guardarContrasena(contrasena);
    abrirCancionero(datos);
    return;
  }
  // No vale: o el enlace estaba mal copiado, o la tuna ha cambiado la contraseña
  if (contrasenaDelEnlace) {
    pedirContrasena(cifrado, 'La contraseña del enlace no es correcta. Pide el enlace otra vez.');
  } else {
    olvidarContrasena();
    pedirContrasena(cifrado, 'La contraseña ha cambiado: pide el enlace nuevo.');
  }
}

/* Enseña la pantalla de contraseña (en index.html, oculta hasta ahora) en lugar del cancionero */
function pedirContrasena(cifrado, aviso = '') {
  const formulario = document.querySelector('.acceso');
  const campo = formulario.querySelector('input');
  const boton = formulario.querySelector('button');
  const textoAviso = formulario.querySelector('.aviso-acceso');

  const avisar = (texto) => {
    textoAviso.textContent = texto;
    textoAviso.hidden = !texto;
  };

  mostrarPantalla('.acceso');
  avisar(aviso);
  campo.focus();

  // 'submit' salta al tocar "Entrar" y también al pulsar Intro en el campo
  formulario.addEventListener('submit', async (evento) => {
    evento.preventDefault();   // que no recargue la página, que es lo que hace un formulario
    const contrasena = limpiarContrasena(campo.value);
    if (!contrasena) {
      avisar('Escribe la contraseña.');
      campo.focus();
      return;
    }

    // Descifrar tarda una fracción de segundo: mientras, el botón dice que está en ello
    boton.disabled = true;
    boton.textContent = 'Comprobando…';
    try {
      const datos = await descifrarCatalogo(cifrado, contrasena);
      if (!datos) {
        avisar('Contraseña incorrecta.');
        campo.select();   // seleccionada, para escribirla otra vez encima
        campo.focus();
        return;
      }
      guardarContrasena(contrasena);
      abrirCancionero(datos);
    } catch (error) {
      console.error('No se pudo abrir el cancionero:', error);
      mostrarErrorCarga();
    } finally {
      boton.disabled = false;
      boton.textContent = 'Entrar';
    }
  });
}

/* Descifra datos.cifrados.json. Devuelve { clave, canciones } o null si
   la contraseña no es la buena. Si el archivo es de un formato que no conoce,
   lanza un error (eso no es culpa de la contraseña). */
async function descifrarCatalogo(cifrado, contrasena) {
  if (cifrado.version !== 1) {
    throw new Error('Formato de datos.cifrados.json desconocido: versión ' + cifrado.version);
  }
  const material = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(contrasena), 'PBKDF2', false, ['deriveKey']);
  const llave = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: deBase64(cifrado.sal), iterations: cifrado.iteraciones },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']);

  let bytes;
  try {
    bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deBase64(cifrado.iv) }, llave, deBase64(cifrado.datos));
  } catch {
    return null;   // AES-GCM no cuadra: contraseña incorrecta
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

/* Base64 escribe bytes con letras y números, para poder meterlos en un JSON.
   atob lo devuelve a texto "byte a byte" y aquí se pasa a bytes de verdad. */
function deBase64(texto) {
  return Uint8Array.from(atob(texto), letra => letra.charCodeAt(0));
}


/* ---------- Arranque ---------- */
/* Lo primero, antes de pintar nada: si se ha abierto el enlace mágico, leer
   la contraseña y quitarla de la dirección. */
const contrasenaDelEnlace = leerContrasenaDelEnlace();
// Si llega un enlace mágico con la página ya abierta (solo cambia el hash), se
// recarga la página con él: así lo trata el arranque, igual que si se abriera de cero
window.addEventListener('hashchange', () => {
  if (location.hash.startsWith(PREFIJO_ENLACE)) location.reload();
});
cargarCancionero();

async function cargarCancionero() {
  try {
    // await = esperar a que llegue la respuesta antes de seguir
    const cifrado = await pedirCatalogoCifrado();
    if (cifrado) {
      await abrirCatalogoCifrado(cifrado);   // web publicada
    } else {
      await abrirCatalogoLocal();            // probando en local
    }
  } catch (error) {
    // Si algo falla (no hay servidor, JSON mal escrito...), se avisa en vez de dejar la página vacía
    console.error('No se pudo cargar el cancionero:', error);
    mostrarErrorCarga();
  }
}

/* Probando en local (este repositorio, sin datos.cifrados.json): el catálogo sin
   cifrar y la clave, cada uno en su archivo. Sin contraseña. */
async function abrirCatalogoLocal() {
  const [catalogo, clave] = await Promise.all([pedirJson('canciones.json'), pedirJson('clave-web.json')]);
  abrirCancionero({ clave: clave.clave, canciones: catalogo.canciones });
}

/* Con el catálogo ya en la mano (descifrado o leído en local): guarda la clave
   de Drive y pinta las canciones. */
function abrirCancionero(datos) {
  claveApi = datos.clave;
  mostrarPantalla('main');
  pintarCancionero(datos.canciones);
}

/* La página tiene tres "pantallas" y solo se ve una: "Cargando…" (la del
   principio, mientras llega y se descifra el catálogo), la de la contraseña
   y el cancionero (<main>). */
function mostrarPantalla(selector) {
  for (const pantalla of document.querySelectorAll('.carga-inicial, .acceso, main')) {
    pantalla.hidden = !pantalla.matches(selector);
  }
}

async function pedirJson(direccion) {
  const respuesta = await fetch(direccion);
  if (!respuesta.ok) {
    throw new Error(`El servidor respondió ${respuesta.status} al pedir ${direccion}`);
  }
  return respuesta.json();
}

function mostrarErrorCarga(texto = 'No se ha podido cargar el cancionero. Prueba a recargar la página.') {
  mostrarPantalla('main');
  const listaCanciones = document.querySelector('.lista ul');
  listaCanciones.innerHTML = `<li>${escaparHtml(texto)}</li>`;
}

function pintarCancionero(canciones) {
  const listaCanciones = document.querySelector('.lista ul');
  const principal = document.querySelector('main');

  for (const cancion of canciones) {
    listaCanciones.insertAdjacentHTML('beforeend', htmlEnlaceIndice(cancion));
    principal.insertAdjacentHTML('beforeend', htmlFicha(cancion));
  }

  prepararBuscador();
  prepararVisores();
  reaplicarHash();
  // Después de reaplicarHash: hasta entonces el navegador no sabe qué visor está abierto
  actualizarVisores();
}

/* ---------- Visores ---------- */
/* Un solo vigilante para toda la página (en vez de uno por botón): mira dónde
   se ha tocado y actúa si era un botón de los visores. Así sirve para todos,
   aunque se hayan creado después. */
function prepararVisores() {
  document.addEventListener('click', (evento) => {
    const botonVelocidad = evento.target.closest('.velocidad button');
    if (botonVelocidad) cambiarVelocidad(botonVelocidad);

    const botonAtril = evento.target.closest('.boton-atril');
    if (botonAtril) alternarAtril(botonAtril.closest('.visor'));
  });

  // Si un audio, un vídeo o una foto no carga, se avisa. 'error' no sube hasta el
  // documento por sí solo; el true final hace que el documento lo vea igualmente.
  document.addEventListener('error', (evento) => {
    // Miniatura de un cuadrado que no carga: se quita y ya (no hay visor que avisar)
    if (evento.target.matches('img.miniatura')) {
      quitarMiniatura(evento.target);
      return;
    }
    if (evento.target.matches('audio, video, img')) {
      const visor = evento.target.closest('.visor');
      // Los vídeos son lo único que se pide a Drive directamente desde la etiqueta
      if (evento.target.matches('video')) comprobarBloqueo(visor.dataset.idDrive);
      mostrarAvisoCarga(visor);
    }
  }, true);

  // Cada vez que cambia el hash (abrir otro material, Cerrar, botón atrás)
  window.addEventListener('hashchange', actualizarVisores);

  // Si se sale de la pantalla completa por fuera de la web (botón atrás del móvil,
  // tecla Esc), se quita también el modo atril
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) {
      for (const visor of document.querySelectorAll('.visor.en-atril')) salirAtril(visor);
    }
  });

  // Al volver a la pestaña, el móvil ha olvidado lo de "no apagar la pantalla": se pide otra vez
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && document.querySelector('.visor.en-atril')) {
      pedirPantallaEncendida();
    }
  });
}

/* Prepara el visor que se acaba de abrir y para o cierra los demás */
function actualizarVisores() {
  for (const visor of document.querySelectorAll('.visor')) {
    const reproductor = visor.querySelector('audio, video');
    if (visor.matches(':target')) {
      if (visor.classList.contains('audio')) prepararAudio(visor);
      if (visor.classList.contains('video')) prepararVideo(visor);
      if (visor.querySelector('.documento')) prepararDocumento(visor);
    } else {
      if (reproductor) reproductor.pause();
      if (visor.classList.contains('en-atril')) salirAtril(visor);
    }
  }
}

/* Red de seguridad: si el archivo no carga en nuestro visor (Drive lo bloquea, se
   cae la conexión, PDF dañado…), se quita nuestro visor y se pone en su lugar el
   de Drive (iframe), el que había antes de los visores propios, con el aviso y el
   enlace para abrirlo en Drive por si tampoco se ve. Se hace una sola vez por visor. */
function mostrarAvisoCarga(visor) {
  if (visor.dataset.repuesto) return;
  visor.dataset.repuesto = 'si';

  // Fuera lo nuestro: reproductor, botones de velocidad, "Cargando…" o documento
  for (const propio of visor.querySelectorAll('audio, video, .velocidad, .cargando, .documento')) {
    if (propio.pause) propio.pause();
    propio.remove();
  }

  const aviso = visor.querySelector('.aviso-carga');
  aviso.hidden = false;
  const tipo = [...visor.classList].find(clase => clase in TIPOS);
  // Permisos del visor de Drive: que pueda reproducir y, los vídeos, ponerse a pantalla completa
  const permisos = tipo === 'video' ? 'allow="autoplay; fullscreen" allowfullscreen'
                 : tipo === 'audio' ? 'allow="autoplay"' : '';
  aviso.insertAdjacentHTML('afterend', `
      <iframe class="repuesto" src="https://drive.google.com/file/d/${visor.dataset.idDrive}/preview"
              title="${escaparHtml(visor.querySelector('h3').textContent)}" ${permisos}></iframe>`);
}

/* Audio: se descarga entero (o se saca del almacén) y el reproductor lo toca
   desde la memoria del móvil, así que pausar o saltar ya no pide nada a Drive.
   URL.createObjectURL da una dirección (blob:…) que apunta a esos bytes.
   Se hace una vez por visor: la marca data-preparado lo recuerda. */
async function prepararAudio(visor) {
  const audio = visor.querySelector('audio');
  // Ya preparado, o ya cambiado por el visor de Drive (entonces no hay <audio>)
  if (!audio || visor.dataset.preparado) return;
  visor.dataset.preparado = 'si';

  try {
    const archivo = await obtenerArchivo(visor.dataset.idDrive);
    audio.src = URL.createObjectURL(archivo);
    audio.preload = 'metadata';   // que lea ya la duración, para enseñarla
    visor.querySelector('.cargando').remove();
  } catch (error) {
    console.error('No se pudo cargar el audio:', error);
    mostrarAvisoCarga(visor);
  }
}

/* Vídeo: sigue pidiéndose a Drive a trozos (no se puede bajar entero: pesa
   cientos de MB). Con preload="none" no pide nada al abrirlo, solo al darle a
   reproducir: así, mirar un vídeo y cerrarlo no gasta descargas. A cambio, la
   duración no se ve hasta que empieza. Si hace poco que Google bloqueó, ni lo
   intenta y va directo al visor de Drive. */
function prepararVideo(visor) {
  if (visor.querySelector('video') && driveBloqueado()) {
    mostrarAvisoCarga(visor);
  }
}

function cambiarVelocidad(boton) {
  const visor = boton.closest('.visor');
  const reproductor = visor.querySelector('audio, video');
  const velocidad = Number(boton.dataset.velocidad);

  // playbackRate = velocidad actual; defaultPlaybackRate = la que conserva si se recarga
  reproductor.playbackRate = velocidad;
  reproductor.defaultPlaybackRate = velocidad;

  // Marca el botón elegido (aria-pressed también lo dice a los lectores de pantalla)
  for (const otro of visor.querySelectorAll('.velocidad button')) {
    otro.setAttribute('aria-pressed', otro === boton);
  }
}


/* ---------- Documentos: letras, tablaturas y partituras ---------- */
/* Pueden ser una foto o un PDF; canciones.json no lo dice, pero Drive entrega
   cada archivo con su tipo ("image/jpeg", "application/pdf"…), así que se sabe
   al recibirlo. Las fotos se ven con <img> y los PDFs se dibujan con PDF.js; los
   dos con zoom de dos dedos. Se hace una vez por visor: la marca data-preparado
   lo recuerda. */
async function prepararDocumento(visor) {
  const documento = visor.querySelector('.documento');
  // Ya preparado, o ya cambiado por el visor de Drive (entonces no hay .documento)
  if (!documento || documento.dataset.preparado) return;
  documento.dataset.preparado = 'si';

  try {
    const archivo = await obtenerArchivo(documento.dataset.idDrive);
    if (archivo.type.startsWith('image/')) {
      mostrarFoto(visor, documento, archivo);
    } else {
      await mostrarPdf(visor, documento, archivo);
    }
  } catch (error) {
    console.error('No se pudo preparar el documento:', error);
    documento.innerHTML = '';
    delete documento.dataset.preparado;   // así se reintenta si se vuelve a abrir
    mostrarAvisoCarga(visor);
  }
}

function mostrarFoto(visor, documento, archivo) {
  documento.innerHTML = `<img src="${URL.createObjectURL(archivo)}"
    alt="${escaparHtml(visor.querySelector('h3').textContent)}">`;
  documento.classList.add('con-zoom');
  prepararZoom(documento, documento.querySelector('img'));
}


/* ---------- PDFs con PDF.js ---------- */
/* PDF.js (carpeta pdfjs/, ver su LEEME.md) lee el PDF y dibuja cada página en un
   <canvas>, un "lienzo" de píxeles. Como un lienzo no se redibuja solo al
   ampliarlo (se vería borroso), cada página se dibuja con tantos píxeles como
   ocupa en la pantalla, y al terminar un zoom se vuelve a dibujar con más. */

/* Tope de tamaño de un lienzo: cada píxel ocupa 4 bytes de memoria y los móviles
   tienen poca. 16 777 216 px (unos 64 MB) es además el máximo que dibuja el iPhone. */
const ANCHO_MAXIMO_LIENZO = 4096;
const AREA_MAXIMA_LIENZO = 16777216;

/* PDF.js pesa casi 1 MB: se pide solo la primera vez que se abre un PDF.
   import() carga un módulo cuando se le llama (aunque app.js sea un script normal);
   la promesa se guarda para que el resto de PDFs reutilicen la misma carga. */
let cargaPdfjs = null;

function cargarPdfjs() {
  if (!cargaPdfjs) {
    cargaPdfjs = import('./pdfjs/pdf.min.mjs').then((pdfjs) => {
      // El "worker" lee el PDF en segundo plano, sin congelar la página
      pdfjs.GlobalWorkerOptions.workerSrc = urlCompleta('pdfjs/pdf.worker.min.mjs');
      return pdfjs;
    });
    // Si falla (p. ej. sin conexión), se olvida para volver a intentarlo la próxima vez
    cargaPdfjs.catch(() => { cargaPdfjs = null; });
  }
  return cargaPdfjs;
}

/* Dirección completa (http://…/pdfjs/…): el worker vive en la carpeta pdfjs/
   y entendería mal una ruta relativa a la página */
function urlCompleta(ruta) {
  return new URL(ruta, document.baseURI).href;
}

async function mostrarPdf(visor, documento, archivo) {
  // PDF.js quiere los bytes sueltos (Uint8Array), no el Blob
  const [pdfjs, bytes] = await Promise.all([cargarPdfjs(), archivo.arrayBuffer()]);
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    wasmUrl: urlCompleta('pdfjs/wasm/'),                     // descodificadores de imágenes escaneadas
    standardFontDataUrl: urlCompleta('pdfjs/standard_fonts/'),  // fuentes de repuesto
  }).promise;

  const titulo = visor.querySelector('h3').textContent;
  const paginas = document.createElement('div');
  paginas.className = 'paginas';
  let zoom = 1;
  const hojas = [];   // una por página: { pagina, marco, lienzo, anchoPedido, tarea, cerca }

  /* Píxeles de ancho con que conviene dibujar una hoja: los que ocupa en la pantalla
     (ancho del visor × zoom × devicePixelRatio, que en los móviles es 2 o 3 píxeles
     reales por cada píxel de CSS), dentro de los topes. El zoom solo se aplica a las
     hojas que están a la vista ("cerca"): las demás se quedan con pocos píxeles
     para no gastar memoria. */
  const anchoDeseado = (hoja) => {
    // Si se cierra el visor mientras carga, mide 0: se dibuja como en un móvil estrecho
    const anchoVisor = Math.max(documento.clientWidth, 320);
    const anchoPantalla = anchoVisor * (hoja.cerca ? zoom : 1) * window.devicePixelRatio;
    const tamano = hoja.pagina.getViewport({ scale: 1 });
    const proporcion = tamano.height / tamano.width;
    return Math.round(Math.min(anchoPantalla, ANCHO_MAXIMO_LIENZO,
                               Math.sqrt(AREA_MAXIMA_LIENZO / proporcion)));
  };

  // Vuelve a dibujar una hoja si ahora le conviene otro número de píxeles
  const actualizarHoja = (hoja) => {
    if (!documento.clientWidth) return;   // visor cerrado (mide 0): nada que dibujar
    const ancho = anchoDeseado(hoja);
    if (ancho !== hoja.anchoPedido) {
      dibujarHoja(hoja, ancho, titulo).catch((error) => console.error('No se pudo redibujar la página:', error));
    }
  };

  try {
    // Páginas una a una, en orden: la primera sale enseguida y el resto va apareciendo
    for (let numero = 1; numero <= pdf.numPages; numero++) {
      const hoja = { pagina: await pdf.getPage(numero), marco: document.createElement('div') };
      hoja.marco.className = 'pagina';
      paginas.append(hoja.marco);
      hojas.push(hoja);
      await dibujarHoja(hoja, anchoDeseado(hoja), titulo);
      if (numero === 1) documento.replaceChildren(paginas);   // quita el "Cargando…"
    }
  } catch (error) {
    pdf.destroy();   // libera la memoria de PDF.js; prepararDocumento avisa del fallo
    throw error;
  }

  // Zoom, solo cuando ya están todas: si algo fallaba antes, se borraba todo
  documento.classList.add('con-zoom');
  prepararZoom(documento, paginas, (zoomFinal) => {
    zoom = zoomFinal;
    for (const hoja of hojas) actualizarHoja(hoja);
  });

  // Vigila qué hojas están a la vista (o a media pantalla de estarlo) al desplazarse
  const vigilaVista = new IntersectionObserver((cambios) => {
    for (const cambio of cambios) {
      const hoja = hojas.find(h => h.marco === cambio.target);
      hoja.cerca = cambio.isIntersecting;
      actualizarHoja(hoja);
    }
  }, { rootMargin: '50% 0px' });
  for (const hoja of hojas) vigilaVista.observe(hoja.marco);

  // Si el visor cambia de ancho (girar el móvil, modo atril en el ordenador), se redibuja
  let anchoAnterior = documento.clientWidth;
  new ResizeObserver(() => {
    const ancho = documento.clientWidth;
    if (!ancho || ancho === anchoAnterior) return;   // cerrado, o solo ha cambiado el alto
    anchoAnterior = ancho;
    for (const hoja of hojas) actualizarHoja(hoja);
  }).observe(documento);
}

/* Dibuja una página en un lienzo nuevo de "ancho" píxeles y, al acabar, lo cambia
   por el anterior: así no se ve un hueco en blanco mientras se dibuja. */
async function dibujarHoja(hoja, ancho, titulo) {
  hoja.anchoPedido = ancho;
  if (hoja.tarea) hoja.tarea.cancel();   // si aún dibujaba con otro tamaño, ya no hace falta

  const escala = ancho / hoja.pagina.getViewport({ scale: 1 }).width;
  const vista = hoja.pagina.getViewport({ scale: escala });
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.floor(vista.width);
  lienzo.height = Math.floor(vista.height);
  // Para los lectores de pantalla, que no ven lo dibujado
  lienzo.setAttribute('role', 'img');
  lienzo.setAttribute('aria-label', `${titulo}, página ${hoja.pagina.pageNumber}`);

  const tarea = hoja.pagina.render({ canvas: lienzo, viewport: vista });
  hoja.tarea = tarea;
  try {
    await tarea.promise;
  } catch (error) {
    if (error.name === 'RenderingCancelledException') return;   // la ha sustituido otra
    throw error;
  } finally {
    if (hoja.tarea === tarea) hoja.tarea = null;
  }

  if (hoja.lienzo) {
    hoja.lienzo.replaceWith(lienzo);
    // Lienzo a 0 × 0: el navegador suelta ya su memoria (el iPhone tarda si no)
    hoja.lienzo.width = 0;
    hoja.lienzo.height = 0;
  } else {
    hoja.marco.append(lienzo);
  }
  hoja.lienzo = lienzo;
}


/* ---------- Zoom con dos dedos ---------- */
/* El marco (.documento) solo deja al navegador desplazar con un dedo
   (touch-action en el CSS); el pellizco con dos dedos llega aquí.
   Para ampliar no se usa una lupa: la foto se hace más ancha de verdad
   (200 %, 300 %…). Así el desplazamiento es el normal del navegador:
   a los lados lo hace el marco y arriba y abajo, la página.
   alTerminarZoom (opcional) se llama con el zoom final cuando se deja de
   pellizcar: los PDFs lo usan para volver a dibujarse con más detalle. */
const ZOOM_MAXIMO = 5;

function prepararZoom(marco, contenido, alTerminarZoom = null) {
  let zoom = 1;
  const dedos = new Map();      // dedos apoyados ahora: identificador → última posición
  let alEmpezar = null;         // distancia entre los dedos y zoom al empezar el pellizco
  let esperaRueda = null;       // temporizador para saber cuándo para la rueda

  marco.addEventListener('pointerdown', (evento) => {
    dedos.set(evento.pointerId, evento);
    if (dedos.size === 2) {
      alEmpezar = { distancia: distanciaEntreDedos(dedos), zoom };
    }
  });

  marco.addEventListener('pointermove', (evento) => {
    if (!dedos.has(evento.pointerId)) return;
    dedos.set(evento.pointerId, evento);
    if (dedos.size === 2 && alEmpezar) {
      // Los dedos el doble de separados que al empezar → el doble de zoom
      const nuevo = alEmpezar.zoom * distanciaEntreDedos(dedos) / alEmpezar.distancia;
      zoom = aplicarZoom(marco, contenido, nuevo, puntoMedio(dedos));
    }
  });

  const soltarDedo = (evento) => {
    dedos.delete(evento.pointerId);
    if (dedos.size < 2 && alEmpezar) {
      alEmpezar = null;
      if (alTerminarZoom) alTerminarZoom(zoom);   // se acaba de soltar un pellizco
    }
  };
  marco.addEventListener('pointerup', soltarDedo);
  marco.addEventListener('pointercancel', soltarDedo);

  // En el ordenador: pellizco del touchpad o Ctrl + rueda del ratón (llegan como
  // "rueda con Ctrl"). preventDefault evita que el navegador amplíe la página entera.
  marco.addEventListener('wheel', (evento) => {
    if (!evento.ctrlKey) return;
    evento.preventDefault();
    const nuevo = zoom * Math.exp(-evento.deltaY / 100);
    zoom = aplicarZoom(marco, contenido, nuevo, { x: evento.clientX, y: evento.clientY });
    // La rueda no avisa de que ha parado: se da por terminado tras 1/4 s sin moverla
    if (alTerminarZoom) {
      clearTimeout(esperaRueda);
      esperaRueda = setTimeout(() => alTerminarZoom(zoom), 250);
    }
  }, { passive: false });
}

/* Cambia el ancho y recoloca para que el punto entre los dedos no se mueva.
   Devuelve el zoom aplicado (entre 1 y ZOOM_MAXIMO). */
function aplicarZoom(marco, contenido, zoom, centro) {
  zoom = Math.min(Math.max(zoom, 1), ZOOM_MAXIMO);

  // Dónde está el centro dentro del contenido, en proporción (0 = borde izquierdo, 1 = derecho)
  const antes = contenido.getBoundingClientRect();
  const proporcionX = (centro.x - antes.left) / antes.width;
  const proporcionY = (centro.y - antes.top) / antes.height;

  contenido.style.width = `${zoom * 100}%`;

  // Ese mismo punto, tras ampliar, se ha ido a otro sitio: se desplaza lo que se ha ido
  const despues = contenido.getBoundingClientRect();
  marco.scrollLeft += despues.left + proporcionX * despues.width - centro.x;
  const desplazable = marco.closest('.en-atril') || window;   // en el atril se desplaza el visor
  desplazable.scrollBy(0, despues.top + proporcionY * despues.height - centro.y);

  return zoom;
}

function distanciaEntreDedos(dedos) {
  const [a, b] = dedos.values();
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

function puntoMedio(dedos) {
  const [a, b] = dedos.values();
  return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 };
}


/* ---------- Modo atril ---------- */
/* El visor ocupa toda la pantalla y el móvil no la apaga.
   - La clase en-atril estira el visor por CSS para tapar toda la página: funciona
     en todos los móviles, también en el iPhone, que no deja poner a pantalla
     completa nada que no sea un vídeo.
   - Donde se puede, además se pide la pantalla completa de verdad (sin barras).
   - "Pantalla encendida" (Wake Lock) solo existe en páginas con https o en
     localhost; si no se puede, el atril funciona igual pero la pantalla se apagará. */
let bloqueoPantalla = null;

function alternarAtril(visor) {
  if (visor.classList.contains('en-atril')) {
    salirAtril(visor);
  } else {
    entrarAtril(visor);
  }
}

function entrarAtril(visor) {
  visor.classList.add('en-atril');
  actualizarBotonAtril(visor, true);
  if (visor.requestFullscreen) {
    // catch: si el navegador no deja, se queda solo con el CSS
    visor.requestFullscreen().catch(() => {});
  }
  pedirPantallaEncendida();
}

function salirAtril(visor) {
  visor.classList.remove('en-atril');
  actualizarBotonAtril(visor, false);
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
  if (bloqueoPantalla) {
    bloqueoPantalla.release();
    bloqueoPantalla = null;
  }
}

function actualizarBotonAtril(visor, enAtril) {
  const boton = visor.querySelector('.boton-atril');
  boton.setAttribute('aria-pressed', enAtril);
  boton.innerHTML = enAtril ? `${ICONO_SALIR_ATRIL} Salir` : `${ICONO_ATRIL} Atril`;
}

async function pedirPantallaEncendida() {
  if (!('wakeLock' in navigator)) return;
  try {
    bloqueoPantalla = await navigator.wakeLock.request('screen');
  } catch (error) {
    console.warn('No se puede mantener la pantalla encendida:', error);
  }
}

/* ---------- Buscador ---------- */
/* Cada vez que se escribe en la caja, se ocultan las canciones cuyo título
   no contiene lo escrito. Solo filtra el índice: la canción abierta no cambia. */
function prepararBuscador() {
  const buscador = document.querySelector('.buscador');
  // 'input' salta con cada letra que se escribe o se borra
  buscador.addEventListener('input', () => filtrarCanciones(buscador.value));
}

function filtrarCanciones(texto) {
  const buscado = normalizar(texto);
  let visibles = 0;

  for (const elemento of document.querySelectorAll('.lista li')) {
    const coincide = normalizar(elemento.textContent).includes(buscado);
    elemento.hidden = !coincide;
    if (coincide) visibles++;
  }

  // Si no queda ninguna, se enseña "Ninguna canción coincide."
  document.querySelector('.sin-resultados').hidden = visibles > 0;
}

/* Quita tildes y mayúsculas para comparar: "MONTAÑA", "montana" y "Montaña" son lo mismo.
   normalize('NFD') separa cada letra de su tilde (á → a + ´) y luego se borran las tildes.
   Ojo: la ñ también pierde su "tilde" y queda n, así que "montana" encuentra "Montaña". */
function normalizar(texto) {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

/* Si la página se abrió ya con un hash (#nombre-cancion), el navegador lo buscó
   antes de que existiera la ficha y no la marcó como :target. Volver a ir al
   mismo hash hace que la encuentre. replace() no añade un paso al botón atrás. */
function reaplicarHash() {
  if (location.hash) {
    location.replace(location.hash);
  }
}


/* ---------- Plantillas: devuelven texto HTML ---------- */
/* Usan `comillas invertidas`, que dejan meter valores con ${...} */

function htmlEnlaceIndice(cancion) {
  return `<li><a href="#${cancion.id}">${escaparHtml(cancion.titulo)}</a></li>`;
}

function htmlFicha(cancion) {
  const titulo = escaparHtml(cancion.titulo);

  // Sin material: la canción se muestra igual, con un aviso (ver registro de decisiones)
  if (cancion.materiales.length === 0) {
    return `
      <article id="${cancion.id}">
        <a class="volver" href="#">${ICONO_VOLVER} Todas las canciones</a>
        <h2>${titulo}</h2>
        <p class="resumen">Todavía no hay material de esta canción.</p>
      </article>`;
  }

  return `
    <article id="${cancion.id}">
      <a class="volver" href="#">${ICONO_VOLVER} Todas las canciones</a>
      <h2>${titulo}</h2>
      <p class="resumen">${textoResumen(cancion.materiales)}</p>

      <nav class="materiales" aria-label="Material de ${titulo}">
        ${htmlFilas(cancion)}
      </nav>

      ${cancion.materiales.map(material => htmlVisor(cancion, material)).join('')}
    </article>`;
}

/* Una fila (.fila) por tipo, en el orden de TIPOS; los tipos sin material no salen.
   Encima de cada fila, su título ("Audios"): así el tipo se dice una vez por fila
   y no en cada recuadro. */
function htmlFilas(cancion) {
  let html = '';
  for (const tipo in TIPOS) {
    const deEsteTipo = cancion.materiales.filter(material => material.tipo === tipo);
    if (deEsteTipo.length > 0) {
      const tituloFila = deEsteTipo.length === 1 ? TIPOS[tipo].titulo : TIPOS[tipo].tituloPlural;
      html += `<h3 class="tipo-fila">${tituloFila}</h3>`;
      html += `<div class="fila">${deEsteTipo.map(material => htmlRecuadro(cancion, material)).join('')}</div>`;
    }
  }
  return html;
}

function htmlRecuadro(cancion, material) {
  const direccion = `#${cancion.id}-${material.id}`;
  const nombre = escaparHtml(material.nombre);
  if (llevaDibujoAudio(material)) {
    /* Audio: en el hueco de la imagen, el dibujo de una onda de sonido. Es el
       mismo en todos los audios y no pide nada a Drive. */
    return `<a class="material con-miniatura" href="${direccion}">` +
             `<span class="dibujo-audio">${DIBUJO_AUDIO}</span>` +
             `<span class="nombre-material">${nombre}</span>` +
           `</a>`;
  }
  if (!llevaMiniatura(material)) {
    return `<a class="material" href="${direccion}">${nombre}</a>`;
  }
  /* Con miniatura: la imagen encima y el nombre debajo, en su propia franja.
     - alt="": la imagen es adorno; el nombre ya está escrito al lado.
     - loading="lazy": el navegador no la pide hasta que el cuadrado va a verse
       (las fichas ocultas no gastan nada).
     - Si no carga, quitarMiniatura() la borra y el cuadrado queda solo con texto. */
  return `<a class="material con-miniatura" href="${direccion}">` +
           `<img class="miniatura" src="${urlMiniatura(material.idDrive)}" alt="" loading="lazy" decoding="async">` +
           `<span class="nombre-material">${nombre}</span>` +
         `</a>`;
}

/* Tipos que son un documento para leer (foto o PDF): llevan modo atril */
const TIPOS_DOCUMENTO = ['letra', 'tablatura', 'partitura'];

/* Los audios no tienen imagen propia: llevan el dibujo de una onda (decidido por
   Arnau el 07/12/2026, al dar por buenas las miniaturas). Va con las miniaturas:
   si se quitan, los audios vuelven a ser solo texto. */
function llevaDibujoAudio(material) {
  return MOSTRAR_MINIATURAS && material.tipo === 'audio';
}

/* Dibujo de una onda de sonido: barras verticales de distintas alturas,
   centradas en la línea del medio (y = 12). Toma el color del CSS (lila). */
const DIBUJO_AUDIO = '<svg viewBox="0 0 48 24" aria-hidden="true">' +
                     '<path d="M4 10 L4 14 M10 7 L10 17 M16 3 L16 21 M22 8 L22 16 ' +
                     'M28 2 L28 22 M34 6 L34 18 M40 9 L40 15 M46 11 L46 13"/></svg>';

/* Miniatura solo para lo que tiene imagen: documentos (foto o PDF) y vídeos.
   Si Google ha bloqueado hace poco, tampoco: mejor no pedirle nada más. */
function llevaMiniatura(material) {
  return MOSTRAR_MINIATURAS
      && (TIPOS_DOCUMENTO.includes(material.tipo) || material.tipo === 'video')
      && !driveBloqueado();
}

/* Dirección de la miniatura que hace Drive. No es de la API oficial (no lleva la
   clave): es la que usa el propio Drive para sus listas. Si un día deja de
   funcionar, las imágenes fallan y los cuadrados quedan solo con texto. */
function urlMiniatura(idDrive) {
  return `https://drive.google.com/thumbnail?id=${idDrive}&sz=w${ANCHO_MINIATURA}`;
}

/* Si la miniatura no carga, fuera la imagen: el cuadrado vuelve a ser como sin
   miniaturas (sin icono de imagen rota) */
function quitarMiniatura(imagen) {
  imagen.closest('.material').classList.remove('con-miniatura');
  imagen.remove();
}

function htmlVisor(cancion, material) {
  const nombre = escaparHtml(material.nombre);
  const esDocumento = TIPOS_DOCUMENTO.includes(material.tipo);
  const botonAtril = esDocumento
    ? `<button type="button" class="boton-atril" aria-pressed="false">${ICONO_ATRIL} Atril</button>`
    : '';
  return `
    <section class="visor ${material.tipo}" id="${cancion.id}-${material.id}" data-id-drive="${material.idDrive}">
      <div class="visor-cabecera">
        <h3>${nombre}</h3>
        <div class="acciones">
          ${botonAtril}
          <a class="cerrar" href="#${cancion.id}">${ICONO_CERRAR} Cerrar</a>
        </div>
      </div>
      ${htmlContenidoVisor(material)}
    </section>`;
}

/* Lo de dentro del visor: el reproductor propio para los audios y los vídeos, y un
   hueco que se rellena al abrirlo para los documentos. El visor de Drive (iframe)
   solo aparece de repuesto, si algo no carga (mostrarAvisoCarga). */
function htmlContenidoVisor(material) {
  if (TIPOS_DOCUMENTO.includes(material.tipo)) {
    return `
      <div class="documento" data-id-drive="${material.idDrive}">
        <p class="cargando">Cargando…</p>
      </div>
      ${htmlAvisoCarga(material)}`;
  }
  return htmlReproductor(material);
}

/* Reproductor del navegador (<audio> o <video>).
   Los dos se manejan igual (play, saltar, velocidad), así que comparten plantilla.
   - Audio: sin archivo todavía; al abrir el visor, prepararAudio() lo descarga
     entero y se lo da. Mientras, "Cargando…".
   - Vídeo: con la dirección de Drive. Como pesa mucho, el navegador no lo baja
     entero: pide solo el trozo que va a reproducir (o al que se salta), por eso
     empieza enseguida. preload="none": no pide nada hasta que se le da a
     reproducir (ver prepararVideo).
   - playsinline: en el iPhone, el vídeo se ve dentro de la página y no salta solo
     a pantalla completa al darle a reproducir. */
function htmlReproductor(material) {
  const reproductor = material.tipo === 'video'
    ? `<video controls preload="none" playsinline src="${urlArchivo(material.idDrive)}"></video>`
    : `<p class="cargando">Cargando…</p>
      <audio controls preload="none"></audio>`;
  const botones = VELOCIDADES.map(velocidad => `
        <button type="button" data-velocidad="${velocidad}" aria-pressed="${velocidad === 1}">
          ${String(velocidad).replace('.', ',')}×
        </button>`).join('');

  return `
      ${reproductor}
      <div class="velocidad" role="group" aria-label="Velocidad">
        <span>Velocidad</span>${botones}
      </div>
      ${htmlAvisoCarga(material)}`;
}

/* Mensaje oculto que sale si el archivo no carga; debajo se pone el visor de Drive */
function htmlAvisoCarga(material) {
  return `
      <p class="aviso-carga" hidden>
        No se ha podido cargar aquí; se muestra con el visor de Drive.
        Si tampoco se ve, <a href="${urlEnDrive(material.idDrive)}" target="_blank" rel="noopener">ábrelo en Drive</a>.
      </p>`;
}


/* ---------- Utilidades ---------- */

/* "1 letra · 2 tablaturas · 1 vídeo": cuenta cuántos hay de cada tipo */
function textoResumen(materiales) {
  const partes = [];
  for (const tipo in TIPOS) {
    const cuantos = materiales.filter(material => material.tipo === tipo).length;
    if (cuantos > 0) {
      const palabra = cuantos === 1 ? TIPOS[tipo].singular : TIPOS[tipo].plural;
      partes.push(`${cuantos} ${palabra}`);
    }
  }
  return partes.join(' · ');
}

/* Cambia los caracteres especiales del HTML (< > & ") por su versión segura,
   para que un título como "Voz 1 & 2" se vea tal cual y no rompa la página. */
function escaparHtml(texto) {
  return texto
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
