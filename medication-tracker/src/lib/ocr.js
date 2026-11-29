import { findExpiryDates } from './dates.js';

/* El motor OCR y los idiomas se sirven desde la propia app (public/ocr),
   así funciona sin conexión y las fotos nunca salen del teléfono. */
const base = new URL(`${import.meta.env.BASE_URL}ocr/`, window.location.href).href;

/**
 * Lee el texto de una foto del envase y devuelve las fechas de vencimiento detectadas.
 */
export async function readExpiryFromImage(image, onProgress) {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker(['spa', 'eng'], 1, {
    workerPath: `${base}worker.min.js`,
    corePath: `${base}core`,
    langPath: `${base}lang`,
    gzip: true,
    logger: (m) => {
      if (m.status === 'recognizing text' && onProgress) onProgress(m.progress);
    },
  });
  try {
    const { data } = await worker.recognize(image);
    return { text: data.text, dates: findExpiryDates(data.text) };
  } finally {
    await worker.terminate();
  }
}
