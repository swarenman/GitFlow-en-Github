/* Precios en farmacias a través del servidor propio (Cloudflare Worker, ver cloudflare/). */

const KEY = 'botiquin-precios-url';
const memo = new Map();

export function getPriceApi() {
  try {
    return localStorage.getItem(KEY) || '';
  } catch {
    return '';
  }
}

export function setPriceApi(url) {
  try {
    if (url) localStorage.setItem(KEY, url);
    else localStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento */
  }
  memo.clear();
}

/** Acepta "mi-servidor.workers.dev" o la URL completa. */
export function cleanApiUrl(input) {
  let s = (input || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

export async function fetchPrices(query, api = getPriceApi()) {
  if (!api) throw new Error('sin-servidor');
  const key = `${api}|${query.toLowerCase()}`;
  if (memo.has(key)) return memo.get(key);
  const p = (async () => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 20000);
    try {
      const res = await fetch(`${api}/?q=${encodeURIComponent(query)}`, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!Array.isArray(data.pharmacies)) throw new Error('respuesta-invalida');
      return data;
    } finally {
      clearTimeout(t);
    }
  })();
  memo.set(key, p);
  p.catch(() => memo.delete(key));
  return p;
}

export const clp = (n) => `$${Number(n).toLocaleString('es-CL')}`;
