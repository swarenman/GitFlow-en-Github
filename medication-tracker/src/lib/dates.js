export const SOON_DAYS = 90;

const MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTH_WORDS = {
  ene: 1, jan: 1, enero: 1, january: 1,
  feb: 2, febrero: 2, february: 2,
  mar: 3, marzo: 3, march: 3,
  abr: 4, apr: 4, abril: 4, april: 4,
  may: 5, mayo: 5,
  jun: 6, junio: 6, june: 6,
  jul: 7, julio: 7, july: 7,
  ago: 8, aug: 8, agosto: 8, august: 8,
  sep: 9, sept: 9, set: 9, septiembre: 9, setiembre: 9, september: 9,
  oct: 10, octubre: 10, october: 10,
  nov: 11, noviembre: 11, november: 11,
  dic: 12, dec: 12, diciembre: 12, december: 12,
};

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export function parseISODate(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function daysUntil(iso) {
  const d = parseISODate(iso);
  if (!d) return null;
  return Math.round((d - startOfToday()) / 86400000);
}

/** expired | soon | ok | none */
export function expiryStatus(iso) {
  const days = daysUntil(iso);
  if (days === null) return 'none';
  if (days < 0) return 'expired';
  if (days <= SOON_DAYS) return 'soon';
  return 'ok';
}

export function formatDate(iso) {
  const d = parseISODate(iso);
  if (!d) return 'Sin fecha';
  return `${d.getDate()} ${MONTHS_ES[d.getMonth()]} ${d.getFullYear()}`;
}

export function relativeExpiry(iso) {
  const days = daysUntil(iso);
  if (days === null) return 'Sin fecha de vencimiento';
  if (days < 0) {
    const a = -days;
    return a === 1 ? 'Venció ayer' : a < 60 ? `Venció hace ${a} días` : `Venció hace ${Math.round(a / 30)} meses`;
  }
  if (days === 0) return 'Vence hoy';
  if (days === 1) return 'Vence mañana';
  if (days < 60) return `Vence en ${days} días`;
  if (days < 730) return `Vence en ${Math.round(days / 30)} meses`;
  return `Vence en ${(days / 365).toFixed(1).replace('.0', '')} años`;
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function lastDayOfMonth(y, m) {
  return new Date(y, m, 0).getDate();
}

function normYear(y) {
  y = Number(y);
  return y < 100 ? 2000 + y : y;
}

function valid(y, m, d) {
  return y >= 2000 && y <= 2099 && m >= 1 && m <= 12 && d >= 1 && d <= lastDayOfMonth(y, m);
}

const CONFUSABLE = { o: '0', d: '0', q: '0', i: '1', l: '1', '|': '1', '!': '1', s: '5', b: '8', z: '2', g: '6', t: '7' };

/** Corrige confusiones típicas del OCR en "palabras" que son mayormente números (ej: "O8/2O27" → "08/2027"). */
function fixDigits(text) {
  return text.replace(/[0-9a-z|!]+/g, (tok) => {
    const digits = (tok.match(/\d/g) || []).length;
    if (!digits || digits < tok.length / 2) return tok;
    return tok.replace(/[odqil|!sbzgt]/g, (c) => CONFUSABLE[c]);
  });
}

/**
 * Busca fechas de vencimiento en texto leído por OCR de un envase.
 * Admite formatos comunes: 31/12/2026, 12/2026, 12-26, 2026-12, DIC 2026, EXP 12 2026, EXP 122026, etc.
 * Si solo hay mes y año, se usa el último día del mes (así se interpreta en farmacia).
 * Devuelve candidatos ordenados por probabilidad (fechas junto a "VENC/EXP/CAD" primero).
 */
export function findExpiryDates(rawText, { scored = false } = {}) {
  if (!rawText) return [];
  const text = fixDigits(
    rawText
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[\\]/g, '/')
  )
    .replace(/(\d)\s*[,:]\s*(?=\d)/g, '$1/')
    // Los años son 20xx: "2827" o "2627" (0 leído como 8/6) → "2027".
    .replace(/(^|[\/.\-\s])2[5689](\d{2})(?!\d)/g, '$120$2');

  const found = new Map();
  const add = (y, m, d, index, monthOnly, bonus = 0) => {
    y = normYear(y);
    // En impresión de puntos el 0 inicial suele leerse como 6, 8 o 9 ("68/2027" → "08/2027").
    if (String(m).length === 2 && Number(m) > 12 && /^[689]/.test(String(m))) {
      m = Number(String(m)[1]);
      bonus -= 2;
      if (!m) return;
    }
    m = Number(m);
    d = monthOnly ? lastDayOfMonth(y, m) : Number(d);
    if (!valid(y, m, d)) return;
    const iso = `${y}-${pad(m)}-${pad(d)}`;
    const before = text.slice(Math.max(0, index - 25), index);
    const keyword = /(venc|ven\b|vto|vence|v\.|exp|cad|caduc|use before|valid|best before|bb)/.test(before);
    const lot = /(fab|elab|mfg|manuf|mfd|lote|lot|f\.)\W*$/.test(before);
    const days = daysUntil(iso);
    let score = (keyword ? 10 : 0) - (lot ? 8 : 0) + (monthOnly ? 1 : 0) + bonus;
    if (days < -365 * 3) score -= 5;
    if (days > 365 * 8) score -= 4;
    const prev = found.get(iso);
    if (!prev || prev.score < score) found.set(iso, { iso, score });
  };

  let m;
  // dd/mm/yyyy o dd-mm-yy
  const reDMY = /(?<!\d)(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{4}|\d{2})(?!\d)/g;
  while ((m = reDMY.exec(text))) add(m[3], m[2], m[1], m.index, false);
  // yyyy-mm-dd
  const reYMD = /(?<!\d)(20\d{2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{1,2})(?!\d)/g;
  while ((m = reYMD.exec(text))) add(m[1], m[2], m[3], m.index, false);
  // mm/yyyy o mm/yy (sin día)
  const reMY = /(?<![\d\/.\-])(\d{1,2})\s*[\/.\-]\s*(20\d{2}|\d{2})(?![\d\/.\-])/g;
  while ((m = reMY.exec(text))) add(m[2], m[1], 1, m.index, true);
  // yyyy/mm
  const reYM = /(?<![\d\/.\-])(20\d{2})\s*[\/.\-]\s*(\d{1,2})(?![\d\/.\-])/g;
  while ((m = reYM.exec(text))) add(m[1], m[2], 1, m.index, true);
  // "dic 2026", "diciembre/26", "15 dic 2026", "dic.26"
  const reWord = /(?:(\d{1,2})\s*[\/.\-\s]\s*)?\b([a-z]{3,10})\.?\s*[\/.\-\s]?\s*(20\d{2}|\d{2})(?!\d)/g;
  while ((m = reWord.exec(text))) {
    const month = MONTH_WORDS[m[2]];
    if (month) add(m[3], month, m[1] || 1, m.index, !m[1]);
  }
  // "08 2027" (mes y año separados por espacio)
  const reSpace = /(?<![\d\/.\-])(0?[1-9]|1[0-2])\s+(20\d{2})(?!\d)/g;
  while ((m = reSpace.exec(text))) add(m[2], m[1], 1, m.index, true, -1);
  // "exp 082027", "vto 0827", "exp 20270831" (sin separadores, solo junto a la palabra clave)
  const reCompact = /(?:venc\w*|ven|vto|vence|exp\w*|cad\w*)\W{0,3}(\d{4,8})(?!\d)/g;
  while ((m = reCompact.exec(text))) {
    const n = m[1];
    const at = m.index + m[0].length - n.length;
    if (n.length === 8 && n.startsWith('20')) add(n.slice(0, 4), n.slice(4, 6), n.slice(6), at, false);
    else if (n.length === 8) add(n.slice(4), n.slice(2, 4), n.slice(0, 2), at, false);
    else if (n.length === 6 && n.startsWith('20')) add(n.slice(0, 4), n.slice(4), 1, at, true);
    else if (n.length === 6) add(n.slice(2), n.slice(0, 2), 1, at, true);
    else if (n.length === 4) add(n.slice(2), n.slice(0, 2), 1, at, true);
  }

  const list = [...found.values()].sort((a, b) => b.score - a.score || (a.iso < b.iso ? 1 : -1));
  return scored ? list : list.map((x) => x.iso);
}
