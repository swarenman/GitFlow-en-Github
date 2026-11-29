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

/**
 * Busca fechas de vencimiento en texto leído por OCR de un envase.
 * Admite formatos comunes: 31/12/2026, 12/2026, 12-26, 2026-12, DIC 2026, EXP 12 2026, etc.
 * Si solo hay mes y año, se usa el último día del mes (así se interpreta en farmacia).
 * Devuelve candidatos ordenados por probabilidad (fechas junto a "VENC/EXP/CAD" primero).
 */
export function findExpiryDates(rawText) {
  if (!rawText) return [];
  const text = rawText
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[|\\]/g, '/')
    .replace(/(\d)[oO](\d)/g, '$10$2');

  const found = new Map();
  const add = (y, m, d, index, monthOnly) => {
    y = normYear(y);
    m = Number(m);
    d = monthOnly ? lastDayOfMonth(y, m) : Number(d);
    if (!valid(y, m, d)) return;
    const iso = `${y}-${pad(m)}-${pad(d)}`;
    const before = text.slice(Math.max(0, index - 25), index);
    const keyword = /(venc|vto|v\.|exp|cad|caduc|use before|valid|best before)/.test(before);
    const lot = /(fab|elab|mfg|manuf|lote|lot)\W*$/.test(before);
    let score = (keyword ? 10 : 0) - (lot ? 8 : 0) + (monthOnly ? 1 : 0);
    if (daysUntil(iso) < -365 * 3) score -= 5;
    const prev = found.get(iso);
    if (!prev || prev.score < score) found.set(iso, { iso, score });
  };

  let m;
  // dd/mm/yyyy o dd-mm-yy
  const reDMY = /\b(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{4}|\d{2})\b/g;
  while ((m = reDMY.exec(text))) add(m[3], m[2], m[1], m.index, false);
  // yyyy-mm-dd
  const reYMD = /\b(20\d{2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\b/g;
  while ((m = reYMD.exec(text))) add(m[1], m[2], m[3], m.index, false);
  // mm/yyyy o mm/yy (sin día)
  const reMY = /(?<![\d\/.\-])(\d{1,2})\s*[\/.\-]\s*(20\d{2}|\d{2})(?![\d\/.\-])/g;
  while ((m = reMY.exec(text))) add(m[2], m[1], 1, m.index, true);
  // yyyy/mm
  const reYM = /(?<![\d\/.\-])(20\d{2})\s*[\/.\-]\s*(\d{1,2})(?![\d\/.\-])/g;
  while ((m = reYM.exec(text))) add(m[1], m[2], 1, m.index, true);
  // "dic 2026", "diciembre/26", "15 dic 2026"
  const reWord = /\b(?:(\d{1,2})\s*[\/.\-\s]\s*)?([a-z]{3,10})\.?\s*[\/.\-\s]\s*(20\d{2}|\d{2})\b/g;
  while ((m = reWord.exec(text))) {
    const month = MONTH_WORDS[m[2]];
    if (month) add(m[3], month, m[1] || 1, m.index, !m[1]);
  }
  // "exp 12 2026"
  const reSpace = /(?:venc\w*|vto|exp\w*|cad\w*)\W{0,3}(\d{1,2})\s+(20\d{2})\b/g;
  while ((m = reSpace.exec(text))) add(m[2], m[1], 1, m.index + m[0].length - m[1].length - m[2].length, true);

  return [...found.values()].sort((a, b) => b.score - a.score || (a.iso < b.iso ? 1 : -1)).map((x) => x.iso);
}
