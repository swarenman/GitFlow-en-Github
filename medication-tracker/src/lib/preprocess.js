/**
 * Procesamiento de imagen para mejorar la lectura (OCR) de fechas impresas en envases.
 * Las fechas suelen estar impresas con puntos (inkjet), grabadas en relieve, en letra
 * pequeña o con poco contraste. Generamos varias versiones de la imagen y probamos cada una.
 */

export async function loadImage(src) {
  if (src instanceof HTMLCanvasElement) return src;
  const url = src instanceof Blob ? URL.createObjectURL(src) : src;
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    if (src instanceof Blob) setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/**
 * Recorta (rect en proporciones 0..1), rota (0/90/180/270) y escala a un ancho cómodo para el OCR.
 */
export function cropRotateScale(img, rect = { x: 0, y: 0, w: 1, h: 1 }, rotation = 0, targetWidth = 1400) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const sx = Math.round(rect.x * iw);
  const sy = Math.round(rect.y * ih);
  const sw = Math.max(8, Math.round(rect.w * iw));
  const sh = Math.max(8, Math.round(rect.h * ih));
  const rotated = rotation % 180 !== 0;
  const outW0 = rotated ? sh : sw;
  const scale = Math.min(3, targetWidth / outW0);
  const cw = Math.round((rotated ? sh : sw) * scale);
  const ch = Math.round((rotated ? sw : sh) * scale);
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(cw / 2, ch / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.drawImage(img, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
  return c;
}

function getGray(canvas) {
  const { width, height } = canvas;
  const data = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  const g = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    g[j] = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
  }
  return { g, width, height };
}

function toCanvas({ g, width, height }) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(width, height);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) {
    img.data[i] = img.data[i + 1] = img.data[i + 2] = g[j];
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Estira el contraste usando los percentiles 1% y 99%. */
function stretch(src) {
  const { g } = src;
  const hist = new Uint32Array(256);
  for (const v of g) hist[v]++;
  const total = g.length;
  let lo = 0;
  let hi = 255;
  for (let acc = 0, i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc > total * 0.01) { lo = i; break; }
  }
  for (let acc = 0, i = 255; i >= 0; i--) {
    acc += hist[i];
    if (acc > total * 0.01) { hi = i; break; }
  }
  const range = Math.max(1, hi - lo);
  const out = new Uint8ClampedArray(g.length);
  for (let i = 0; i < g.length; i++) out[i] = ((g[i] - lo) * 255) / range;
  return { ...src, g: out };
}

/** Desenfoque de caja (une los puntos de las impresiones tipo matriz de puntos). */
function boxBlur(src, r) {
  const { g, width: w, height: h } = src;
  const tmp = new Float32Array(g.length);
  const out = new Uint8ClampedArray(g.length);
  const size = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let x = -r; x <= r; x++) sum += g[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = sum / size;
      sum += g[y * w + Math.min(w - 1, x + r + 1)] - g[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = -r; y <= r; y++) sum += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / size;
      sum += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return { ...src, g: out };
}

/**
 * Umbral adaptativo (media local): funciona con iluminación desigual, sombras y reflejos.
 */
function adaptiveThreshold(src, radius, offset = 12) {
  const blurred = boxBlur(src, radius);
  const out = new Uint8ClampedArray(src.g.length);
  for (let i = 0; i < out.length; i++) out[i] = src.g[i] < blurred.g[i] - offset ? 0 : 255;
  return { ...src, g: out };
}

/** Corrige iluminación desigual dividiendo por el fondo (muy desenfocado). */
function flatten(src, r) {
  const bg = boxBlur(src, r);
  const out = new Uint8ClampedArray(src.g.length);
  for (let i = 0; i < out.length; i++) out[i] = Math.min(255, (src.g[i] / Math.max(1, bg.g[i])) * 200);
  return { ...src, g: out };
}

/** Umbral global automático (Otsu). */
function otsu(src) {
  const hist = new Float64Array(256);
  for (const v of src.g) hist[v]++;
  const total = src.g.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, t = 127;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; t = i; }
  }
  const out = new Uint8ClampedArray(src.g.length);
  for (let i = 0; i < out.length; i++) out[i] = src.g[i] <= t ? 0 : 255;
  return { ...src, g: out };
}

/** Umbral según el ruido: es "tinta" solo lo claramente más oscuro que el fondo. */
function noiseThreshold(src, k = 3) {
  const hist = new Uint32Array(256);
  for (const v of src.g) hist[v]++;
  const half = src.g.length / 2;
  let med = 0;
  for (let acc = 0; med < 256; med++) { acc += hist[med]; if (acc >= half) break; }
  const dev = new Uint32Array(256);
  for (let i = 0; i < 256; i++) dev[Math.abs(i - med)] += hist[i];
  let mad = 0;
  for (let acc = 0; mad < 256; mad++) { acc += dev[mad]; if (acc >= half) break; }
  const t = med - Math.max(14, k * 1.4826 * mad);
  const out = new Uint8ClampedArray(src.g.length);
  for (let i = 0; i < out.length; i++) out[i] = src.g[i] < t ? 0 : 255;
  return { ...src, g: out };
}

/** Elimina puntitos aislados (ruido del sensor) de una imagen binaria. */
function despeckle(src, passes = 2) {
  const { width: w, height: h } = src;
  let g = src.g;
  for (let p = 0; p < passes; p++) {
    const out = new Uint8ClampedArray(g);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (g[i]) continue;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && !g[i + dy * w + dx]) n++;
        if (n < 2) out[i] = 255;
      }
    }
    g = out;
  }
  return { ...src, g };
}

function invert(src) {
  const out = new Uint8ClampedArray(src.g.length);
  for (let i = 0; i < out.length; i++) out[i] = 255 - src.g[i];
  return { ...src, g: out };
}

/** ¿El texto es claro sobre fondo oscuro? (fondo = valor mediano) */
function isDarkBackground(src) {
  const hist = new Uint32Array(256);
  for (const v of src.g) hist[v]++;
  let acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= src.g.length / 2) return i < 110;
  }
  return false;
}

/**
 * Devuelve variantes ordenadas de la más simple a la más agresiva.
 */
export function makeVariants(canvas) {
  let base = stretch(getGray(canvas));
  if (isDarkBackground(base)) base = invert(base);
  const r = Math.max(8, Math.round(base.width / 40));
  const den = boxBlur(base, 1);
  const dotBlur = Math.max(2, Math.round(base.width / 350));
  const binaries = [
    { name: 'normalizada', img: despeckle(noiseThreshold(boxBlur(flatten(base, r * 2), Math.max(1, dotBlur - 1)), 2.5), 3) },
    { name: 'limpia', img: despeckle(adaptiveThreshold(den, r, 14)) },
    { name: 'puntos', img: despeckle(adaptiveThreshold(boxBlur(base, dotBlur), r, 8)) },
  ];
  // Las versiones con mucho "ruido" (más de 30% de negro) son lentas e inútiles para el OCR.
  const usable = binaries.filter(({ img }) => darkRatio(img) < 0.3);
  return [
    ...usable.slice(0, 2).map(({ name, img }) => ({ name, canvas: toCanvas(img) })),
    { name: 'contraste', canvas: toCanvas(den) },
    ...usable.slice(2).map(({ name, img }) => ({ name, canvas: toCanvas(img) })),
  ];
}

function darkRatio(src) {
  let n = 0;
  for (let i = 0; i < src.g.length; i += 7) if (src.g[i] < 128) n++;
  return n / (src.g.length / 7);
}

