# PDF.js (copia local)

Librería de Mozilla que dibuja los PDFs dentro de la web (la misma que usa Firefox). No la hemos escrito nosotros: **no editar estos archivos**.

- **Versión:** 6.5.438, del paquete `pdfjs-dist` de npm (https://github.com/mozilla/pdf.js), copiada el 02/12/2026.
- **Licencia:** Apache 2.0 (`LICENSE`); las piezas de `wasm/` y `standard_fonts/` llevan la suya al lado.

Solo se copió lo necesario del paquete:

| Archivo o carpeta | Para qué sirve |
|---|---|
| `pdf.min.mjs` | La parte que usa la web: abre el PDF y dibuja cada página. |
| `pdf.worker.min.mjs` | El trabajo pesado de leer el PDF, en segundo plano para que la página no se congele. |
| `wasm/` | Descodificadores de imágenes escaneadas (JBIG2 y JPEG 2000) y de color, habituales en tablaturas y partituras escaneadas. |
| `standard_fonts/` | Fuentes de repuesto para PDFs que no llevan sus letras dentro. |

La usa `mostrarPdf()` en `app.js`: la carga con `import()` la primera vez que se abre un PDF y le indica dónde están `pdf.worker.min.mjs`, `wasm/` (opción `wasmUrl`) y `standard_fonts/` (opción `standardFontDataUrl`). No se copiaron `cmaps/` (PDFs en chino, japonés o coreano) ni `iccs/` (perfiles de color CMYK): si algún PDF los necesitara, habría que añadirlos y pasar `cMapUrl` o `iccUrl`.

Para actualizarla, se baja una versión nueva de `pdfjs-dist` y se sustituyen los mismos archivos.
