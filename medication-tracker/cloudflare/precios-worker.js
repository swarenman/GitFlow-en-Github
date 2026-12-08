/**
 * Mi Botiquín – servidor de precios y productos de Chile (Cloudflare Worker).
 *
 * GET /?q=amoxicilina 500mg            precios por farmacia
 *   → { query, pharmacies: [{ id, name, searchUrl, ok, items: [{ name, price, listPrice, url, image, match }] }] }
 * GET /productos?q=kitadol&dosis=500mg  productos vendidos en Chile (marcas chilenas) para identificar la caja
 *   → { items: [{ id, source, name, brand, lab, image, url, price, active, dosage, form, packSize, registro, uses, posology, precautions }] }
 * GET /detalle?url=<ficha de Ahumada>   datos de la ficha: principio activo, registro ISP, marca, laboratorio…
 * GET /imagen?url=<foto del producto>   devuelve la foto (para guardarla en la app)
 *
 * Catálogo compartido (opcional, con una base Cloudflare D1 conectada con el nombre DB):
 * GET  /catalogo?tipo=producto&clave=F-22321   información ya guardada de un medicamento → { hit, data }
 * POST /catalogo  { tipo, clave, data }         guarda lo que la app encontró (solo completa campos vacíos)
 * GET  /catalogo/estado                         ¿hay base conectada? cuántos medicamentos tiene
 * Sin base conectada todo funciona igual (la app busca en internet cada vez).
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
    // "busca?ft=" ignora la búsqueda en la web de Dr. Simi; este formato sí funciona.
    searchUrl: (q) => {
      // Su buscador no entiende "+" ni dosis dobles: "A + B 875/125mg" → "a b 875".
      const t = enc(q.replace(/\+/g, ' ').replace(/(\d+(?:[.,]\d+)?)\s*\/\s*\d+(?:[.,]\d+)?\s*(?:mg|mcg|g)?/gi, '$1').replace(/\s+/g, ' ').trim().toLowerCase());
      return `https://www.drsimi.cl/${t}?_q=${t}&map=ft`;
    },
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
    const spec = (k) => (Array.isArray(p[k]) ? decode(p[k][0]) : '');
    return {
      name: p.productName,
      price: offer.AvailableQuantity > 0 ? money(offer.Price) : null,
      listPrice: offer.ListPrice > offer.Price ? money(offer.ListPrice) : null,
      url: p.link || `https://www.drsimi.cl/${p.linkText}/p`,
      image: item?.images?.[0]?.imageUrl || null,
      lab: p.brand || '',
      active: spec('Principio Activo'),
      registro: spec('Registro Sanitario'),
      form: spec('Forma farmacéutica'),
      packSize: Number(spec('Cantidad por envase')) || null,
      uses: spec('Para qué se usa el medicamento'),
      posology: spec('Dosis y consejos de administración'),
      precautions: spec('Precauciones de uso'),
      requiresPrescription: /receta/i.test(spec('Condición de Venta')),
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
    const lab = t.match(/class="product-tile-brand"[\s\S]*?>([^<]+)<\/span>/);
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
      lab: lab ? decode(lab[1]) : '',
    };
  });
}

/** Ficha de producto de Ahumada: tabla de atributos + texto de la ficha técnica. */
async function ahumadaDetail(url) {
  const html = await (await get(url, 'text/html')).text();
  const attrs = {};
  for (const m of html.matchAll(/<th[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/g)) {
    const k = norm(decode(m[1].replace(/<[^>]+>/g, '')));
    if (!(k in attrs)) attrs[k] = decode(m[2].replace(/<[^>]+>/g, ''));
  }
  let ld = {};
  const ldm = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  try {
    ld = JSON.parse(ldm?.[1] || '{}');
  } catch {
    /* sin datos estructurados */
  }
  // Texto de la ficha técnica: líneas entre "Ficha Técnica" y el aviso del ISP.
  const lines = html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]+>/g, '\n')
    .split('\n')
    .map((l) => decode(l))
    .filter(Boolean);
  const start = lines.findIndex((l) => /^ficha t[eé]cnica$/i.test(l));
  const info = [];
  if (start >= 0) {
    for (const l of lines.slice(start + 1, start + 40)) {
      if (/^para informaci[oó]n acerca|^mostrar m[aá]s|^principio activo$/i.test(l)) break;
      info.push(l);
    }
  }
  const image = Array.isArray(ld.image) ? ld.image[0] : ld.image;
  return {
    name: ld.name || '',
    brand: attrs.marca || ld.brand?.name || '',
    lab: attrs.laboratorio || '',
    active: attrs['principio activo'] || '',
    registro: attrs['registro sanitario'] || '',
    dosage: attrs.concentracion || '',
    form: attrs['forma farmaceutica'] || '',
    info: info.join(' ').slice(0, 1500),
    image: image || null,
    price: money(ld.offers?.price),
  };
}

/* ---------- Productos de Chile (identificar la caja) ---------- */

const doseOf = (name) => {
  const m = (name || '').match(/(\d+(?:[.,]\d+)?)\s*(mg|g|mcg|ui|%)(\s*\/\s*\d*\s*ml)?/i);
  return m ? `${m[1].replace(',', '.')} ${m[2].toLowerCase()}${m[3] ? m[3].replace(/\s/g, '').toLowerCase() : ''}` : '';
};
const bigImage = (url) => (url ? url.replace(/\?sw=\d+&(amp;)?sh=\d+/, '?sw=800&sh=800') : url);

async function chileProducts(q, dose) {
  const query = [q, dose].filter(Boolean).join(' ');
  const [ahu, simi] = await Promise.all([ahumada(query).catch(() => []), drSimi(q).catch(() => [])]);
  const items = [
    ...ahu.map((it) => ({ ...it, source: 'ahumada' })),
    ...simi.map((it) => ({ ...it, source: 'drsimi' })),
  ]
    .filter((it) => it.name && it.url)
    .map((it) => ({
      id: `${it.source}:${it.url}`,
      source: it.source,
      name: it.name,
      lab: it.lab || '',
      image: bigImage(it.image),
      url: it.url,
      price: it.price,
      active: it.active || '',
      dosage: doseOf(it.name),
      form: it.form || '',
      packSize: it.packSize || null,
      registro: it.registro || '',
      uses: it.uses || '',
      posology: it.posology || '',
      precautions: it.precautions || '',
      requiresPrescription: it.requiresPrescription || false,
    }));
  const words = norm(q).split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const d = norm(dose || '').replace(/\s/g, '');
  const score = (it) => {
    const n = norm(it.name);
    let sc = 0;
    words.forEach((w, i) => {
      if (new RegExp(`(^|[^a-z])${w}`).test(n)) sc += i === 0 ? 6 : 2;
    });
    if (n.startsWith(words[0] || '~')) sc += 3;
    if (d && n.replace(/\s/g, '').includes(d)) sc += 4;
    if (it.price) sc += 1;
    return sc;
  };
  return items
    .map((it) => ({ it, sc: score(it) }))
    .filter((x) => x.sc >= 2)
    .sort((a, b) => b.sc - a.sc)
    .slice(0, 12)
    .map((x) => x.it);
}

const IMAGE_HOSTS = /(^|\.)(farmaciasahumada\.cl|vteximg\.com\.br|vtexassets\.com|drsimi\.cl)$/;

/* ---------- servidor ---------- */

/* ---------- Catálogo compartido (Cloudflare D1, opcional) ---------- */
// Guarda la información de cada medicamento la primera vez que alguien la busca; las siguientes
// consultas (de cualquier persona) la leen al instante. No guarda precios ni datos de los usuarios.
const CATALOG_FIELDS = {
  producto: [
    'activeIngredient', 'form', 'category', 'description', 'uses', 'posology', 'contraindications', 'sideEffects',
    'imageUrl', 'requiresPrescription', 'packSize', 'packUnit', 'sourceName', 'registro', 'lab', 'url', 'searched',
  ],
  // searched = ya se buscó en todas las fuentes (lo que falta no existe en ellas: no se vuelve a buscar)
  activo: ['description', 'category', 'uses', 'posology', 'contraindications', 'sideEffects', 'searched'],
  nombre: ['activeIngredient'],
};
const CATALOG_DAYS = 90; // pasado este tiempo la información se vuelve a buscar (y se actualiza)
const MAX_BODY = 40000;
let catalogTable = null;

/** La base D1 lista para usar (crea la tabla la primera vez), o null si el worker no tiene base. */
async function catalogDb(env) {
  const db = env && env.DB;
  if (!db) return null;
  catalogTable ||= db
    .prepare(
      `CREATE TABLE IF NOT EXISTS catalogo (
        tipo TEXT NOT NULL, clave TEXT NOT NULL, datos TEXT NOT NULL,
        consultas INTEGER NOT NULL DEFAULT 0, creado TEXT NOT NULL, actualizado TEXT NOT NULL,
        PRIMARY KEY (tipo, clave))`
    )
    .run()
    .catch((e) => {
      catalogTable = null;
      throw e;
    });
  await catalogTable;
  return db;
}

const catalogKey = (s) => norm(String(s || '')).replace(/[^a-z0-9/+.|-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

/** Solo campos conocidos, de tipos simples y largo acotado (no se guarda nada más). */
function catalogClean(tipo, data) {
  const out = {};
  for (const k of CATALOG_FIELDS[tipo]) {
    const v = data && data[k];
    if (typeof v === 'string' && v.trim()) out[k] = v.trim().slice(0, 4000);
    else if (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 100000) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
  }
  for (const k of ['imageUrl', 'url']) if (out[k] && !/^https:\/\/[^\s]+$/.test(out[k])) delete out[k];
  return out;
}

const fresh = (row) => row && Date.now() - Date.parse(row.actualizado) < CATALOG_DAYS * 864e5;

async function catalogGet(db, tipo, clave, ctx) {
  const row = await db.prepare('SELECT datos, actualizado FROM catalogo WHERE tipo = ? AND clave = ?').bind(tipo, clave).first();
  if (!fresh(row)) return { hit: false };
  ctx?.waitUntil?.(db.prepare('UPDATE catalogo SET consultas = consultas + 1 WHERE tipo = ? AND clave = ?').bind(tipo, clave).run());
  return { hit: true, data: JSON.parse(row.datos), actualizado: row.actualizado };
}

async function catalogPut(db, tipo, clave, data) {
  const now = new Date().toISOString();
  const row = await db.prepare('SELECT datos, actualizado FROM catalogo WHERE tipo = ? AND clave = ?').bind(tipo, clave).first();
  let merged = data;
  if (row) {
    const old = JSON.parse(row.datos);
    // Vigente: lo nuevo solo completa lo que faltaba. Vencido: lo nuevo reemplaza (lo que no traiga se conserva).
    merged = fresh(row) ? { ...data, ...old } : { ...old, ...data };
    if (fresh(row) && Object.keys(merged).length === Object.keys(old).length) return { ok: true, changed: false };
  }
  await db
    .prepare(
      `INSERT INTO catalogo (tipo, clave, datos, consultas, creado, actualizado) VALUES (?, ?, ?, 0, ?, ?)
       ON CONFLICT (tipo, clave) DO UPDATE SET datos = excluded.datos, actualizado = excluded.actualizado`
    )
    .bind(tipo, clave, JSON.stringify(merged), now, now)
    .run();
  return { ok: true, changed: true };
}

async function catalog(request, url, env, ctx, json) {
  let db;
  try {
    db = await catalogDb(env);
  } catch (e) {
    return json({ db: false, hit: false, error: 'base no disponible' });
  }
  if (url.pathname === '/catalogo/estado') {
    if (!db) return json({ db: false });
    const { results } = await db.prepare('SELECT tipo, COUNT(*) AS n FROM catalogo GROUP BY tipo').all();
    const porTipo = Object.fromEntries((results || []).map((r) => [r.tipo, r.n]));
    return json({ db: true, productos: porTipo.producto || 0, activos: porTipo.activo || 0, nombres: porTipo.nombre || 0 });
  }
  if (!db) return json({ db: false, hit: false });

  if (request.method === 'GET') {
    const tipo = url.searchParams.get('tipo');
    const clave = catalogKey(url.searchParams.get('clave'));
    if (!CATALOG_FIELDS[tipo] || clave.length < 3) return json({ error: 'tipo o clave no válidos' }, 400);
    return json(await catalogGet(db, tipo, clave, ctx));
  }

  // POST: solo desde la app (origen permitido) y con un cuerpo pequeño.
  if (!ALLOWED_ORIGINS.includes(request.headers.get('Origin') || '')) return json({ error: 'origen no permitido' }, 403);
  const text = await request.text();
  if (text.length > MAX_BODY) return json({ error: 'demasiado grande' }, 413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: 'json no válido' }, 400);
  }
  const tipo = body && body.tipo;
  const clave = catalogKey(body && body.clave);
  if (!CATALOG_FIELDS[tipo] || clave.length < 3) return json({ error: 'tipo o clave no válidos' }, 400);
  const data = catalogClean(tipo, body.data);
  if (!Object.keys(data).length) return json({ ok: false, error: 'sin datos' }, 400);
  return json(await catalogPut(db, tipo, clave, data));
}

function cors(origin) {
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors(origin) });
    const url = new URL(request.url);
    const isCatalog = url.pathname === '/catalogo' || url.pathname === '/catalogo/estado';
    if (request.method !== 'GET' && !(isCatalog && request.method === 'POST')) {
      return new Response('Método no permitido', { status: 405, headers: cors(origin) });
    }

    const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
    const json = (data, status = 200, maxAge = CACHE_SECONDS) =>
      new Response(JSON.stringify(data), {
        status,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store',
          ...cors(origin),
        },
      });

    try {
      // El catálogo cambia a medida que se llena: sin caché del navegador.
      if (isCatalog) return await catalog(request, url, env, ctx, (d, st = 200) => json(d, st, 0));
      if (url.pathname === '/productos') {
        if (q.length < 3) return json({ items: [] });
        const dose = (url.searchParams.get('dosis') || '').slice(0, 20);
        return json({ items: await chileProducts(q, dose) });
      }
      if (url.pathname === '/detalle') {
        const target = new URL(url.searchParams.get('url') || '');
        if (target.protocol !== 'https:' || target.hostname !== 'www.farmaciasahumada.cl') return json({ error: 'url no permitida' }, 400);
        return json(await ahumadaDetail(target.href));
      }
      if (url.pathname === '/imagen') {
        const target = new URL(url.searchParams.get('url') || '');
        if (target.protocol !== 'https:' || !IMAGE_HOSTS.test(target.hostname)) return json({ error: 'url no permitida' }, 400);
        const img = await get(target.href, 'image/*');
        const type = img.headers.get('Content-Type') || '';
        if (!type.startsWith('image/')) return json({ error: 'no es una imagen' }, 400);
        return new Response(img.body, { headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400', ...cors(origin) } });
      }
    } catch (e) {
      return json({ error: String(e.message || e) }, 502);
    }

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
          const items = rank(await p.fetchItems(q), q).map(({ name, price, listPrice, url: link, image, match }) => ({
            name, price, listPrice, url: link, image, match,
          }));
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
