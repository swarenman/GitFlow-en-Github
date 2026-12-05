/**
 * Mi Botiquín – servidor de precios (Cloudflare Worker).
 *
 * GET /?q=amoxicilina 500mg
 *   → { query, pharmacies: [{ id, name, searchUrl, ok, items: [{ name, price, listPrice, url, image, match }] }] }
 *
 * Consulta las búsquedas públicas de cada farmacia y devuelve los primeros productos con su precio.
 * Las farmacias sin lector de precios devuelven solo el enlace de búsqueda.
 * Las respuestas se guardan en caché 1 hora para no repetir consultas.
 */

// Orígenes que pueden usar este servidor (tu app). Agrega el tuyo si publicas la app en otro sitio.
const ALLOWED_ORIGINS = ['https://swarenman.github.io', 'http://localhost:5173', 'http://localhost:4173'];
const CACHE_SECONDS = 3600;
const MAX_ITEMS = 3;
const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Mobile Safari/537.36';

const enc = encodeURIComponent;

const PHARMACIES = [
  {
    id: 'cruzverde',
    name: 'Cruz Verde',
    searchUrl: (q) => `https://www.cruzverde.cl/search?query=${enc(q)}`,
  },
  {
    id: 'ahumada',
    name: 'Ahumada',
    searchUrl: (q) => `https://www.farmaciasahumada.cl/search?q=${enc(q)}`,
    fetchItems: ahumada,
  },
  {
    id: 'salcobrand',
    name: 'Salcobrand',
    searchUrl: (q) => `https://salcobrand.cl/search_result?query=${enc(q)}`,
  },
  {
    id: 'drsimi',
    name: 'Dr. Simi',
    searchUrl: (q) => `https://www.drsimi.cl/busca?ft=${enc(q)}`,
    fetchItems: drSimi,
  },
];

/* ---------- utilidades ---------- */

const norm = (s) =>
  (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/(\d)[\s,.]*(mg|g|ml|mcg|ui)\b/g, '$1$2');

const decode = (s) =>
  (s || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#039;/g, "'")
    .replace(/&aacute;/g, 'á').replace(/&eacute;/g, 'é').replace(/&iacute;/g, 'í')
    .replace(/&oacute;/g, 'ó').replace(/&uacute;/g, 'ú').replace(/&ntilde;/g, 'ñ')
    .replace(/\s+/g, ' ')
    .trim();

const money = (s) => {
  const n = Number(String(s || '').replace(/[^\d]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Ordena por relevancia. `match` = contiene todas las palabras del nombre (como palabra completa,
 * así "omeprazol" no coincide con "esomeprazol") y la dosis pedida exacta (500mg, no 500mg/5ml).
 */
function rank(items, query) {
  const words = norm(query).split(/\s+/).filter((w) => w.length > 2);
  const doses = words.filter((w) => /^\d/.test(w));
  const names = words.filter((w) => !/^\d/.test(w));
  const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hasWord = (n, w) => new RegExp(`(^|[^a-z])${esc(w)}`).test(n);
  const exactDose = (n, d) => new RegExp(`(^|[^\\d.,])${esc(d)}(?![\\d/])`).test(n);
  return items
    .filter((it) => it.price && it.name)
    .map((it) => {
      const n = norm(it.name);
      const nameHits = names.filter((w) => hasWord(n, w)).length;
      const doseExact = doses.filter((d) => exactDose(n, d)).length;
      const dosePartial = doses.filter((d) => n.includes(d)).length - doseExact;
      // Combinaciones (ej. "+ ácido clavulánico 125 mg") bajan un poco.
      const extraDoses = Math.max(0, (n.match(/\d(mg|g|ml|mcg|ui)\b/g) || []).length - doses.length);
      const match = nameHits === names.length && doseExact === doses.length && !/\+/.test(n) && (!doses.length || !extraDoses);
      const score = nameHits * 2 + doseExact * 3 + dosePartial - Math.min(2, extraDoses) - (/\+/.test(n) ? 1 : 0);
      return { ...it, match, nameHits, score };
    })
    .filter((it) => !names.length || it.nameHits > 0)
    .sort((a, b) => b.match - a.match || b.score - a.score || a.price - b.price)
    .slice(0, MAX_ITEMS)
    .map(({ score, nameHits, ...it }) => it);
}

/** Lo que se envía a la farmacia: sin la dosis (mejor cobertura); la dosis se usa para ordenar. */
const searchTerm = (q) => q.replace(/\b\d+([.,]\d+)?\s*(mg|g|ml|mcg|ui|%)\b/gi, '').replace(/\s+/g, ' ').trim() || q;

async function get(url, accept) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'es-CL,es;q=0.9' },
    cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true },
  });
  if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status}`);
  return res;
}

/* ---------- Dr. Simi (VTEX, búsqueda pública de catálogo) ---------- */

async function drSimi(q) {
  const url = `https://www.drsimi.cl/api/catalog_system/pub/products/search?ft=${enc(searchTerm(q))}&_from=0&_to=19`;
  const data = await (await get(url, 'application/json')).json();
  return (Array.isArray(data) ? data : []).map((p) => {
    const item = p.items?.[0];
    const offer = item?.sellers?.[0]?.commertialOffer || {};
    return {
      name: p.productName,
      price: offer.AvailableQuantity > 0 ? money(offer.Price) : null,
      listPrice: offer.ListPrice > offer.Price ? money(offer.ListPrice) : null,
      url: p.link || `https://www.drsimi.cl/${p.linkText}/p`,
      image: item?.images?.[0]?.imageUrl || null,
    };
  });
}

/* ---------- Ahumada (página de resultados) ---------- */

async function ahumada(q) {
  // Con la dosis el buscador de Ahumada acierta más; sin ella, cubre más productos. Se unen ambas.
  const withDose = q.replace(/(\d)\s*(mg|g|ml|mcg|ui)\b/gi, '$1 $2');
  const terms = [...new Set([withDose, searchTerm(q)])];
  const pages = await Promise.all(terms.map((t) => ahumadaPage(t).catch(() => [])));
  const seen = new Set();
  return pages.flat().filter((it) => it.url && !seen.has(it.url) && seen.add(it.url));
}

async function ahumadaPage(term) {
  const base = 'https://www.farmaciasahumada.cl';
  const html = await (await get(`${base}/search?q=${enc(term)}`, 'text/html')).text();
  const tiles = html.split('class="product product-tile-wrapper').slice(1);
  return tiles.map((t) => {
    const link = t.match(/class="pdp-link"[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    const img = t.match(/class="tile-image"[\s\S]*?src="([^"]+)"/);
    const sales = t.match(/class="sales[\s\S]*?\$\s*([\d.]+)/);
    const list = t.match(/strike-through list[\s\S]*?content="(\d+)"/);
    const unavailable = /data-is-unavailable="true"/.test(t);
    const price = unavailable ? null : money(sales?.[1]);
    const listPrice = money(list?.[1]);
    return {
      name: decode(link?.[2]),
      price,
      listPrice: listPrice && price && listPrice > price ? listPrice : null,
      url: link ? new URL(decode(link[1]), base).href : null,
      image: img ? decode(img[1]) : null,
    };
  });
}

/* ---------- servidor ---------- */

function cors(origin) {
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    Vary: 'Origin',
  };
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors(origin) });
    if (request.method !== 'GET') return new Response('Método no permitido', { status: 405, headers: cors(origin) });

    const url = new URL(request.url);
    const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
    if (!q) {
      return Response.json(
        { ok: true, message: 'Servidor de precios de Mi Botiquín. Usa ?q=nombre del medicamento' },
        { headers: cors(origin) }
      );
    }

    const cache = typeof caches !== 'undefined' ? caches.default : null;
    const cacheKey = new Request(`https://precios.cache/?q=${enc(norm(q))}`);
    if (cache) {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const res = new Response(hit.body, hit);
        for (const [k, v] of Object.entries(cors(origin))) res.headers.set(k, v);
        return res;
      }
    }

    const pharmacies = await Promise.all(
      PHARMACIES.map(async (p) => {
        const base = { id: p.id, name: p.name, searchUrl: p.searchUrl(q) };
        if (!p.fetchItems) return { ...base, ok: false, reason: 'sin-lector', items: [] };
        try {
          const items = rank(await p.fetchItems(q), q);
          return { ...base, ok: true, items };
        } catch (e) {
          return { ...base, ok: false, reason: String(e.message || e), items: [] };
        }
      })
    );

    const body = JSON.stringify({ query: q, updatedAt: new Date().toISOString(), pharmacies });
    const res = new Response(body, {
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=${CACHE_SECONDS}`, ...cors(origin) },
    });
    if (cache && pharmacies.some((p) => p.ok)) ctx?.waitUntil?.(cache.put(cacheKey, res.clone()));
    return res;
  },
};
