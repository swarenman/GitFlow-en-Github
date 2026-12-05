# Mi Botiquín 💊

Aplicación móvil (PWA instalable en Android y iPhone) para llevar el registro de tus medicamentos:
foto del envase, fecha de vencimiento (manual o leída con la cámara) e información importante
(para qué sirve, dosis, contraindicaciones, efectos secundarios y notas).

## Funcionalidades

- **Botiquín**: lista de medicamentos con foto, concentración, presentación y etiqueta de estado
  (Vigente / Por vencer ≤ 90 días / Vencido), siempre con icono + texto (no solo color).
- **Buscador**: busca al escribir, sin importar tildes, por nombre, principio activo, categoría, uso o ubicación.
- **Filtros rápidos** con contadores (Todos, Por vencer, Vencidos, Vigentes) y orden (vencen antes, A–Z, recientes).
- **Reconocimiento automático desde la foto**: al fotografiar el frente de la caja, el teléfono lee
  el texto (OCR), busca el medicamento en **CIMA** (base oficial de la AEMPS, gratuita y en español)
  y muestra las coincidencias con su foto. Al elegir una, se completan nombre, principio activo,
  concentración, presentación, categoría, descripción, para qué sirve, cómo tomarlo,
  contraindicaciones y efectos secundarios (resumen del prospecto oficial), y se ofrece la
  **imagen oficial del envase** en alta calidad. También se puede buscar escribiendo el nombre o principio activo.
- **Agregar en 3 pasos** con barra de progreso:
  1. Foto (cámara o galería) + nombre, principio activo, concentración y presentación.
  2. Vencimiento: **escáner de fecha** con recuadro ajustable y botón para girar, o elegir mes / año / día.
     La imagen se procesa en varias versiones (contraste, umbral adaptativo, unión de puntos para
     impresión de matriz de puntos, corrección de iluminación) y se vota entre lecturas.
     Si el envase solo dice `12/2026`, se toma el último día del mes.
  3. Información: descripción, categoría, dónde lo guardas, para qué sirve, dosis,
     contraindicaciones, efectos secundarios y notas.
- **Ficha del medicamento** con foto ampliable, cuenta regresiva de vencimiento, secciones
  desplegables (contraindicaciones resaltadas), compartir, editar y eliminar con **Deshacer**.
- **Cantidad**: cuántas unidades trae el envase nuevo y cuántas quedan (se sugiere desde la foto,
  p. ej. "20 comprimidos", o desde los envases registrados en CIMA). En la ficha: "Tomé 1", "+1" y
  "Envase nuevo"; aviso "Quedan pocas" (≤ 20 %) y filtro en la lista.
- **Receta**: fotografía la receta médica (o escribe los nombres). Se leen los medicamentos, la dosis y
  las indicaciones, y se comparan con tu botiquín: *Lo tienes*, *Lo tienes, pero revisa* (otra
  concentración, vencido, por vencer o se acabó) o *No lo tienes*. Para lo que falta hay botones que abren
  la búsqueda en **Cruz Verde, Ahumada, Salcobrand y Dr. Simi** para ver precio y comprar, y un atajo
  para agregarlo al botiquín. Funciona mejor con recetas impresas o electrónicas.
  Con el **servidor de precios** (Cloudflare Worker gratuito, ver [`cloudflare/`](./cloudflare/README.md))
  se muestran precios de Dr. Simi y Ahumada dentro de la app, con el más barato destacado.
- **Vencimientos**: agrupados en Vencidos / Este mes / Próximos 3 meses / Más adelante / Sin fecha.
- **Ajustes**: tema claro / oscuro / sistema, exportar e importar respaldo (incluye fotos).
- **Privado**: los datos y fotos se guardan solo en el teléfono (IndexedDB). El OCR (Tesseract,
  español + inglés) corre dentro del teléfono y funciona sin conexión; ninguna foto se envía a
  servidores. Solo la búsqueda de información (el nombre leído) se consulta en CIMA y requiere internet.

> **Marcas de Chile:** con el servidor de farmacias configurado (ver [`cloudflare/`](./cloudflare/README.md)),
> la foto se busca primero entre los productos vendidos en Chile (Ahumada y Dr. Simi): marca, principio activo,
> concentración, registro ISP, foto del envase, para qué sirve, dosis y precauciones. Lo que falte
> (contraindicaciones, efectos secundarios) se completa por principio activo desde CIMA (España).
> Sin el servidor se usa solo CIMA; si tu marca no aparece, busca por el principio activo.

## Diseño (UX/UI)

Basado en una investigación de apps similares (Medisafe, MyTherapy, Apple Salud – Medicamentos,
MedBay, PillBox Keeper, Expirely) y en Material Design 3 / Apple HIG:

- Paleta teal "salud" `#00796B`, estados verde `#1B7F3B`, ámbar `#8A5300`, rojo `#B3261E`, con modo oscuro.
- Contraste de texto WCAG AA, áreas táctiles ≥ 48 px, tipografía en `rem` (respeta el tamaño de letra del sistema).
- Barra de navegación inferior, botón flotante "Agregar" que se compacta al hacer scroll,
  hojas inferiores (bottom sheets), snackbar con deshacer, estados vacíos con una sola acción.
- Respeta `prefers-reduced-motion` y `prefers-color-scheme`.

## Uso

```bash
npm install
npm run dev       # desarrollo: abre la URL "Network" desde el celular (misma red Wi-Fi)
npm run build     # genera la app en dist/
npm run preview   # sirve dist/ para probarla
```

### Publicación automática (GitHub Pages)

El flujo `.github/workflows/deploy-pages.yml` compila la app y la publica en la rama `gh-pages`
cada vez que cambia `medication-tracker/`. La app queda en:

**https://swarenman.github.io/GitFlow-en-Github/**

(La primera vez: *Settings → Pages → Source: Deploy from a branch → `gh-pages` / root*.)

Para instalarla en el celular, abre ese enlace (o cualquier hosting estático con HTTPS donde
publiques `dist/`) desde el teléfono:

- **Android (Chrome)**: menú ⋮ → *Instalar app*.
- **iPhone (Safari)**: Compartir → *Agregar a pantalla de inicio*.

> La cámara y la instalación requieren HTTPS (o `localhost`).

## Estructura

```
src/
  App.jsx               navegación (hash) y estado global
  screens/              Botiquín, Detalle, Formulario, Receta, Vencimientos, Ajustes
  components/ui.jsx     tarjetas, badges, acordeón, bottom sheet, snackbar
  lib/db.js             almacenamiento local (IndexedDB) + respaldo
  lib/dates.js          estados de vencimiento y detección de fechas en texto OCR
  lib/ocr.js            OCR (Tesseract.js): texto del envase y lectura de la fecha
  lib/preprocess.js     procesamiento de imagen para el OCR (recorte, giro, umbrales)
  lib/identify.js       detecta nombre probable, concentración y fechas en el texto leído
  lib/prescription.js   lectura de recetas, comparación con el botiquín y enlaces a farmacias
  lib/chile.js          productos vendidos en Chile (vía el servidor de farmacias)
  lib/cima.js           búsqueda en CIMA (AEMPS) y resumen del prospecto
  components/DateScanner.jsx  escáner de fecha con recuadro ajustable
  lib/image.js          compresión de fotos
cloudflare/             servidor de precios (Cloudflare Worker) y guía para publicarlo
public/                 manifest, íconos y service worker (offline)
scripts/copy-ocr.mjs    copia el motor OCR e idiomas a public/ocr al compilar
```

> Aviso: la información que registras es de referencia personal y no reemplaza el prospecto
> ni la indicación de un profesional de la salud.
