// Copia el motor OCR (Tesseract) y los idiomas español/inglés a public/ocr
// para que la lectura de fechas funcione sin conexión y sin servidores externos.
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const out = 'public/ocr';
mkdirSync(join(out, 'lang'), { recursive: true });

cpSync('node_modules/tesseract.js/dist/worker.min.js', join(out, 'worker.min.js'));
for (const f of readdirSync('node_modules/tesseract.js-core')) {
  if (/-lstm\.(js|wasm|wasm\.js)$/.test(f)) cpSync(join('node_modules/tesseract.js-core', f), join(out, 'core', f));
}
for (const lang of ['spa', 'eng']) {
  const src = `node_modules/@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`;
  if (!existsSync(src)) throw new Error(`Falta ${src}. Ejecuta npm install.`);
  cpSync(src, join(out, 'lang', `${lang}.traineddata.gz`));
}
console.log('OCR copiado a', out);
