# Mi Botiquín 💊

Aplicación móvil (PWA instalable en Android y iPhone) para llevar el registro de tus medicamentos:
foto del envase, fecha de vencimiento (manual o leída con la cámara) e información importante
(para qué sirve, dosis, contraindicaciones, efectos secundarios y notas).

## Funcionalidades

- **Botiquín**: lista de medicamentos con foto, concentración, presentación y etiqueta de estado
  (Vigente / Por vencer ≤ 90 días / Vencido), siempre con icono + texto (no solo color).
- **Buscador**: busca al escribir, sin importar tildes, por nombre, principio activo, categoría, uso o ubicación.
- **Filtros rápidos** con contadores (Todos, Por vencer, Vencidos, Vigentes) y orden (vencen antes, A–Z, recientes).
- **Agregar en 3 pasos** con barra de progreso:
  1. Foto (cámara o galería) + nombre, principio activo, concentración y presentación.
  2. Vencimiento: **escanear la fecha con la cámara (OCR)** o elegir mes / año / día.
     Si el envase solo dice `12/2026`, se toma el último día del mes.
  3. Información: descripción, categoría, dónde lo guardas, para qué sirve, dosis,
     contraindicaciones, efectos secundarios y notas.
- **Ficha del medicamento** con foto ampliable, cuenta regresiva de vencimiento, secciones
  desplegables (contraindicaciones resaltadas), compartir, editar y eliminar con **Deshacer**.
- **Vencimientos**: agrupados en Vencidos / Este mes / Próximos 3 meses / Más adelante / Sin fecha.
- **Ajustes**: tema claro / oscuro / sistema, exportar e importar respaldo (incluye fotos).
- **Privado y sin conexión**: los datos y fotos se guardan solo en el teléfono (IndexedDB).
  El OCR (Tesseract, español + inglés) corre dentro del teléfono; ninguna foto se envía a servidores.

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
  screens/              Botiquín, Detalle, Formulario, Vencimientos, Ajustes
  components/ui.jsx     tarjetas, badges, acordeón, bottom sheet, snackbar
  lib/db.js             almacenamiento local (IndexedDB) + respaldo
  lib/dates.js          estados de vencimiento y detección de fechas en texto OCR
  lib/ocr.js            lectura de la fecha desde una foto (Tesseract.js)
  lib/image.js          compresión de fotos
public/                 manifest, íconos y service worker (offline)
scripts/copy-ocr.mjs    copia el motor OCR e idiomas a public/ocr al compilar
```

> Aviso: la información que registras es de referencia personal y no reemplaza el prospecto
> ni la indicación de un profesional de la salud.
