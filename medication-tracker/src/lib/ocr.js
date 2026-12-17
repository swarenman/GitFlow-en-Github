import { findExpiryDates } from './dates.js';
import { cropRotateScale, loadImage, makeVariants } from './preprocess.js';

/* El motor OCR y los idiomas se sirven desde la propia app (public/ocr),
   así funciona sin conexión y las fotos nunca salen del teléfono. */
const base = new URL(`${import.meta.env.BASE_URL}ocr/`, window.location.href).href;

let workerPromise = null;
let idleTimer = null;
let queue = Promise.resolve();
let progressCb = null;

function getWorker() {
  clearTimeout(idleTimer);
  if (!workerPromise) {
    workerPromise = import('tesseract.js').then(({ createWorker }) =>
      createWorker(['spa', 'eng'], 1, {
        workerPath: `${base}worker.min.js`,
        corePath: `${base}core`,
        langPath: `${base}lang`,
        gzip: true,
        logger: (m) => {
          if (m.status === 'recognizing text' && progressCb) progressCb(m.progress);
        },
      })
    );
    workerPromise.catch(() => (workerPromise = null));
  }
  return workerPromise;
}

/* Libera la memoria del OCR tras un minuto sin uso. */
function scheduleIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    const w = workerPromise;
    workerPromise = null;
    if (w) (await w).terminate();
  }, 60000);
}

/* Tesseract procesa un trabajo a la vez: encolamos. */
function runJob(fn) {
  const job = queue.then(fn, fn);
  queue = job.catch(() => {});
  return job.finally(scheduleIdle);
}

const DATE_WHITELIST = '0123456789/.-: ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * Lee la fecha de vencimiento de una zona de la foto.
 * Prueba varias versiones procesadas de la imagen y modos de lectura, y vota.
 * @returns {{dates: string[], text: string}}
 */
export async function scanExpiryDate(image, { rect, rotation = 0, onProgress, exhaustive = false } = {}) {
  const img = await loadImage(image);
  const crop = cropRotateScale(img, rect, rotation, 1000);
  const variants = makeVariants(crop);
  // Primero una pasada por variante; luego, modo "texto disperso" con caracteres restringidos
  // (solo para las variantes que el OCR pudo leer con cierta confianza).
  const passes = variants.map((v) => ({ v, psm: '6', wl: '' }));

  return runJob(async () => {
    const worker = await getWorker();
    const votes = new Map();
    const texts = [];
    const started = performance.now();
    for (let i = 0; i < passes.length; i++) {
      const { v, psm, wl } = passes[i];
      // Límite de tiempo: si ya hay alguna fecha, no hacemos esperar más.
      if (performance.now() - started > 9000 && votes.size) break;
      if (performance.now() - started > 20000) break;
      progressCb = (p) => onProgress && onProgress((i + p) / passes.length);
      await worker.setParameters({ tessedit_pageseg_mode: psm, tessedit_char_whitelist: wl });
      const { data } = await worker.recognize(v.canvas);
      texts.push(data.text);
      if (psm === '6' && data.confidence >= 30) passes.push({ v, psm: '11', wl: DATE_WHITELIST });
      findExpiryDates(data.text, { scored: true }).forEach(({ iso, score }) => {
        const prev = votes.get(iso) || { iso, score: 0, hits: 0 };
        prev.hits++;
        prev.score = Math.max(prev.score, score);
        votes.set(iso, prev);
      });
      // Paramos cuando dos lecturas distintas coinciden en la misma fecha.
      const ranked = [...votes.values()].sort((a, b) => b.hits - a.hits || b.score - a.score);
      if (!exhaustive && ranked[0] && ranked[0].hits >= 2 && (!ranked[1] || ranked[1].hits < ranked[0].hits)) break;
    }
    progressCb = null;
    onProgress && onProgress(1);
    const dates = [...votes.values()]
      .sort((a, b) => b.hits * 6 + b.score - (a.hits * 6 + a.score))
      .map((x) => x.iso);
    return { dates, text: texts.join('\n---\n') };
  });
}

/**
 * Lee todo el texto del envase con la posición/tamaño de cada palabra
 * (para adivinar el nombre: suele ser el texto más grande).
 */
export async function readPackageText(image, { onProgress, psm = '11', gray = true, width = 1600, rotation = 0 } = {}) {
  const img = await loadImage(image);
  let canvas = cropRotateScale(img, undefined, rotation, width);
  if (gray) {
    const g = document.createElement('canvas');
    g.width = canvas.width;
    g.height = canvas.height;
    const gx = g.getContext('2d');
    gx.filter = 'grayscale(1) contrast(1.6)';
    gx.drawImage(canvas, 0, 0);
    canvas = g;
  }
  return runJob(async () => {
    const worker = await getWorker();
    progressCb = onProgress;
    await worker.setParameters({ tessedit_pageseg_mode: psm, tessedit_char_whitelist: '' });
    const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
    progressCb = null;
    const words = [];
    for (const b of data.blocks || [])
      for (const p of b.paragraphs)
        for (const l of p.lines)
          for (const w of l.words)
            words.push({ text: w.text, confidence: w.confidence, height: w.bbox.y1 - w.bbox.y0 });
    return { text: data.text, words };
  });
}
