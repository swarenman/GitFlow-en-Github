/**
 * Productos vendidos en Chile (marcas chilenas) a través del servidor propio (cloudflare/).
 * Fuentes: catálogo de Farmacias Ahumada y Farmacias Dr. Simi. Lo que falte (contraindicaciones,
 * efectos secundarios) se completa por principio activo desde CIMA.
 */
import { getPriceApi } from './prices.js';
import { getMedicationInfo, searchMedications } from './cima.js';
import { defaultUnit } from './meds.js';
import { detectActive } from './prescription.js';
import { wikiInfo } from './wiki.js';

const STORES = { ahumada: 'Ahumada', drsimi: 'Dr. Simi' };

export const hasChileApi = () => Boolean(getPriceApi());

async function api(path) {
  const base = getPriceApi();
  if (!base) throw new Error('sin-servidor');
  let res;
  try {
    res = await fetch(`${base}${path}`);
  } catch {
    throw new Error('Sin conexión a internet. Conéctate para buscar la información del medicamento.');
  }
  if (!res.ok) throw new Error('El servidor de farmacias no respondió. Intenta de nuevo.');
  return res;
}

function titleCase(s) {
  const small = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'con', 'en', 'para', 'por', 'x']);
  return (s || '')
    .toLowerCase()
    .split(/\s+/)
    .map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

/** "AMOVAL Amoxicilina 500 mg 21 comprimidos" → "Amoval Amoxicilina" */
export function chileName(full) {
  const cut = (full || '').split(/\s(?=\d)|\s(?:x\s|comprimidos?|c[aá]psulas?|jarabe|soluci[oó]n|suspensi[oó]n|gotas|crema|gel|polvo|sobres?)\b/i)[0];
  return titleCase(cut.replace(/[/+].*$/, '').trim()) || titleCase(full);
}

const FORM_WORD = /^(x|comprimidos?|c[aá]psulas?|tabletas?|grageas?|jarabe|soluci[oó]n|suspensi[oó]n|gotas|crema|gel|polvo|sobres?|recubiertos?|oral|ml)$/i;

/**
 * Productos con dos principios activos. Ej.:
 *  "Amoxicilina 875 mg ácido clavulánico 125 mg 14 comprimidos" (Dr. Simi)
 *  "Amoxicilina/Ácido Clavulánico 875/125 mg x 14 Comprimidos" (Ahumada)
 * → { name: "Amoxicilina + Ácido Clavulánico", dosage: "875/125 mg" }
 */
export function comboOf(full) {
  const t = (full || '').replace(/\s+/g, ' ').trim();
  const num = '(\\d+(?:[.,]\\d+)?)';
  const unit = '(mg|g|mcg|ui)';
  let m = t.match(new RegExp(`^(.+?) ${num} ?${unit} (?:\\+ |y |con )?([a-záéíóúñü][a-záéíóúñü ]+?) ${num} ?${unit}\\b`, 'i'));
  if (m && !FORM_WORD.test(m[4].split(' ')[0]) && !/\d/.test(m[1])) {
    return { name: `${titleCase(m[1])} + ${titleCase(m[4])}`, dosage: `${m[2]}/${m[5]} ${m[6].toLowerCase()}` };
  }
  m = t.match(new RegExp(`^([^/+\\d]+?) ?[/+] ?([^/+\\d]+?) ${num} ?(?:${unit})? ?/ ?${num} ?${unit}`, 'i'));
  if (m) return { name: `${titleCase(m[1])} + ${titleCase(m[2])}`, dosage: `${m[3]}/${m[5]} ${m[6].toLowerCase()}` };
  return null;
}

function formId(text) {
  const t = (text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (/capsul/.test(t)) return 'capsula';
  if (/jarabe|suspension oral|elixir/.test(t)) return 'jarabe';
  if (/gotas|colirio/.test(t)) return 'gotas';
  if (/crema|gel|unguento|pomada|locion/.test(t)) return 'crema';
  if (/inyect|ampolla|jeringa/.test(t)) return 'inyeccion';
  if (/inhal|aerosol|spray/.test(t)) return 'inhalador';
  if (/sobre|polvo|granulado/.test(t)) return 'sobre';
  if (/comprimido|tableta|gragea|capleta/.test(t)) return 'tableta';
  return '';
}

function packOf(name) {
  const m = (name || '').match(/(?:x\s*)?(\d{1,3})\s+(comprimidos?|c[aá]psulas?|tabletas?|grageas?|sobres?|ampollas?|parches?|dosis)\b/i);
  if (!m) return null;
  const unit = m[2].toLowerCase().replace(/^capsula/, 'cápsula');
  return { n: Number(m[1]), unit: unit.endsWith('s') ? unit : `${unit}s` };
}

function mapItem(it) {
  const combo = comboOf(it.name);
  return {
    id: it.id,
    source: 'chile',
    store: STORES[it.source] || it.source,
    officialName: it.name,
    name: combo?.name || chileName(it.name),
    dosage: combo?.dosage || it.dosage || '',
    form: it.form || '',
    lab: labName(it.lab),
    thumb: it.image,
    price: it.price,
    raw: it,
  };
}

/** En Ahumada, "Chile" en el campo laboratorio es Laboratorio Chile. */
function labName(lab) {
  if (!lab) return '';
  return /^chile$/i.test(lab.trim()) ? 'Laboratorio Chile' : titleCase(lab);
}

/**
 * Algunas fichas de Ahumada traen un texto con secciones ("Beneficios clave", "Modo de uso",
 * "Preguntas frecuentes"…). Se separa en para qué sirve, cómo tomarlo, contraindicaciones y efectos.
 */
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

function parseInfo(text) {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  if (!t) return {};
  const MARKS = ['Beneficios clave', 'Ingredientes clave', 'Modo de uso', 'Preguntas frecuentes', 'Advertencias', 'Precauciones'];
  const pos = MARKS.map((m) => ({ m, i: t.indexOf(m) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i);
  const section = (m) => {
    const k = pos.findIndex((x) => x.m === m);
    if (k < 0) return '';
    const end = pos[k + 1] ? pos[k + 1].i : t.length;
    return t.slice(pos[k].i + m.length, end).trim();
  };
  const intro = (pos.length ? t.slice(0, pos[0].i) : t).trim();
  const faq = section('Preguntas frecuentes');
  const sentences = (s) => s.split(/(?<=[.!?])\s+/);
  const contra = sentences(faq).filter((x) => /contraindicad|no (debe|usar|administrar)/i.test(x)).join(' ');
  const side = (faq.match(/efectos secundarios[^?]*\?\s*([^?]+?)(?=\s*¿|$)/i) || [])[1] || '';
  return {
    uses: intro,
    posology: section('Modo de uso').replace(/\s*(?=Consultar|Tomar|Administrar|No exceder)/g, '\n').trim(),
    contraindications: cap(contra.replace(/^No,\s*/i, '').trim()),
    // El texto puede venir cortado: solo se usa si es una respuesta completa.
    sideEffects: side.trim().length >= 40 ? cap(side.trim()) : '',
  };
}

/** Principio activo dentro de un texto descriptivo: "contiene como principio activo el Etoricoxib". */
function activeFromText(text) {
  const known = detectActive(text);
  if (known) return known;
  const m = (text || '').match(/principio activo (?:el |la |es )?([A-Za-zÁÉÍÓÚÑáéíóúñ]{5,}(?: [a-záéíóúñ]{5,})?)/);
  return m ? m[1] : '';
}

const normTxt = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** ¿Palabras parecidas? (errores de lectura o marcas similares: "geabiotics" ~ "qgbiotics") */
function similarWord(a, b) {
  if (a.length < 5 || b.length < 5) return false;
  let suffix = 0;
  while (suffix < Math.min(a.length, b.length) && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;
  if (suffix >= 6) return true;
  // distancia de edición ≤ 2
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return a.length >= 7 && b.length >= 7 && d[a.length][b.length] <= 2;
}

/**
 * Clasifica un producto frente a lo buscado: 'exact' (todas las palabras, completas),
 * 'similar' (la marca se parece pero no es igual) o null (no corresponde).
 */
function matchKind(query, productName) {
  const words = normTxt(query).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !/^\d/.test(w));
  if (!words.length) return 'exact';
  const nameWords = normTxt(productName).split(/[^a-z0-9]+/).filter(Boolean);
  const has = (w) => nameWords.includes(w) || nameWords.some((n) => n.length > w.length && n.startsWith(w) && w.length >= 6);
  const hits = words.filter(has);
  if (hits.length === words.length) return 'exact';
  const near = words.filter((w) => !has(w) && nameWords.some((n) => similarWord(w, n)));
  if (hits.length + near.length === words.length && (hits.length || words.length === 1)) return 'similar';
  return null;
}

/** Busca productos chilenos. `hints.dosage` ayuda a ordenar. */
export async function searchChile(query, hints = {}) {
  const q = query.trim();
  if (q.length < 3) return [];
  const dose = hints.dosage ? `&dosis=${encodeURIComponent(hints.dosage)}` : '';
  const data = await (await api(`/productos?q=${encodeURIComponent(q)}${dose}`)).json();
  let items = (data.items || [])
    .map((it) => ({ ...mapItem(it), kind: matchKind(q, it.name) }))
    .filter((it) => it.kind)
    .map((it) => ({ ...it, similar: it.kind === 'similar' }))
    .sort((a, b) => a.similar - b.similar);
  // Primero la misma dosis que la caja (875/125 mg antes que 500 mg), luego la misma forma.
  const dk = (d) => norm(d).replace(/\s/g, '').replace(/,/g, '.');
  const want = dk(hints.dosage);
  const doseRank = (it) => (!want ? 0 : dk(it.dosage) === want ? 2 : dk(it.dosage).split('/')[0] === want.split('/')[0].replace(/[a-z]+$/, '') + (dk(it.dosage).match(/[a-z]+$/)?.[0] || '') ? 1 : 0);
  const f = hints.formHint ? formId(hints.formHint) : '';
  items = [...items].sort(
    (a, b) => a.similar - b.similar || doseRank(b) - doseRank(a) || (f ? (formId(b.officialName) === f) - (formId(a.officialName) === f) : 0)
  );
  return items;
}

/** Descarga la foto del producto a través del servidor (las farmacias no permiten hacerlo directo). */
export async function downloadChilePhoto(url) {
  const res = await api(`/imagen?url=${encodeURIComponent(url)}`);
  return res.blob();
}

const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Los textos de CIMA nombran el producto español ("Etoricoxib cinfa"): se cambia por el nombre propio. */
function renameCima(c, name) {
  if (!c?.name || !name) return c;
  // Insensible a tildes: CIMA escribe "ACIDO CLAVULANICO", el texto "Ácido clavulánico".
  const VOW = { a: '[aá]', e: '[eé]', i: '[ií]', o: '[oó]', u: '[uúü]', n: '[nñ]' };
  const esc = (x) =>
    norm(x)
      .replace(/\s*\/\s*/g, '/')
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/[aeioun]/g, (ch) => VOW[ch])
      .replace(/\//g, '\\s*/\\s*')
      .replace(/ +/g, '\\s+');
  const full = c.name.trim();
  // Nombre comercial sin dosis ni forma: "Amoxicilina/Ácido clavulánico Viatris 875 mg/125 mg…" → "…Viatris".
  const short = full.split(/\s(?=\d)/)[0].trim();
  const res = [full, short].filter((x, i, a) => x.length >= 4 && a.indexOf(x) === i).map((x) => new RegExp(esc(x), 'gi'));
  const out = { ...c };
  for (const k of ['uses', 'posology', 'contraindications', 'sideEffects', 'description']) {
    if (out[k]) out[k] = res.reduce((t, re) => t.replace(re, name), out[k]);
  }
  return out;
}

/** Completa con CIMA (por principio activo) lo que la farmacia no trae. */
async function fromCima(active, dosage) {
  const first = norm(active).split(/[^a-z]+/).find((w) => w.length > 3);
  if (!first) return null;
  const results = await searchMedications(first, { dosage });
  const pick = results.find((r) => norm(r.officialName).startsWith(first)) || results[0];
  return pick ? getMedicationInfo(pick.id) : null;
}

/** Principio activo de un producto chileno (ficha de la farmacia, su texto o su nombre). */
export async function activeOfProduct(result) {
  const raw = result.raw || {};
  if (raw.active) return titleCase(raw.active).replace(/\s*\/\s*/g, ' + ');
  const fromName = detectActive(result.officialName);
  if (fromName) return titleCase(fromName);
  if (raw.source === 'ahumada') {
    try {
      const d = await (await api(`/detalle?url=${encodeURIComponent(raw.url)}`)).json();
      const a = d.active || activeFromText(d.info);
      if (a) return titleCase(a).replace(/\s*\/\s*/g, ' + ');
    } catch {
      /* opcional */
    }
  }
  return '';
}

/** Datos completos del producto elegido. */
export async function getChileInfo(result, { activeHint = '' } = {}) {
  const raw = result.raw || {};
  let detail = {};
  if (raw.source === 'ahumada') {
    try {
      detail = await (await api(`/detalle?url=${encodeURIComponent(raw.url)}`)).json();
    } catch {
      detail = {};
    }
  }
  // Principio activo: ficha → texto de la ficha → nombre del producto → lo leído en la caja.
  const activeRaw = detail.active || raw.active || activeFromText(detail.info) || detectActive(result.officialName) || activeHint || '';
  const parsed = parseInfo(detail.info);
  const active = titleCase(activeRaw).replace(/\s*\/\s*/g, ' + ');
  const dosage = result.dosage || (detail.dosage || '').toLowerCase();
  const form = formId(detail.form || raw.form || result.officialName) || 'otro';
  const pack = raw.packSize ? { n: raw.packSize, unit: defaultUnit(form) } : packOf(result.officialName);

  const info = {
    name: result.name,
    officialName: result.officialName,
    activeIngredient: active,
    dosage,
    form,
    uses: raw.uses || parsed.uses || '',
    posology: raw.posology || parsed.posology || '',
    contraindications: raw.precautions || parsed.contraindications || '',
    sideEffects: parsed.sideEffects || '',
    description: '',
    category: '',
    prospectoUrl: '',
    packSizes: pack ? [pack] : [],
    imageUrl: detail.image || raw.image || result.thumb,
    requiresPrescription: raw.requiresPrescription || false,
    source: {
      name: `${result.store} (Chile)`,
      id: detail.registro || raw.registro || '',
      registro: detail.registro || raw.registro || '',
      lab: labName(detail.lab || raw.lab),
      url: raw.url,
    },
  };

  // Para qué sirve, dosis y precauciones de un producto equivalente de Dr. Simi (mismo principio activo).
  if (active && (!info.uses || !info.posology || !info.contraindications)) {
    try {
      const eq = (await searchChile(active.split(' + ')[0], { dosage })).find(
        (r) => r.raw.source === 'drsimi' && norm(r.raw.active) === norm(activeRaw) && (r.raw.uses || r.raw.posology)
      );
      if (eq) {
        info.uses ||= eq.raw.uses;
        info.posology ||= eq.raw.posology;
        info.contraindications ||= eq.raw.precautions;
      }
    } catch {
      /* opcional */
    }
  }

  // Contraindicaciones, efectos secundarios y descripción por principio activo (CIMA).
  let cimaUsed = false;
  if (active) {
    try {
      const c = renameCima(await fromCima(active, dosage), info.name);
      if (c) {
        for (const k of ['uses', 'posology', 'contraindications', 'sideEffects', 'description', 'category']) {
          if (!info[k] && c[k]) {
            info[k] = c[k];
            cimaUsed = true;
          }
        }
      }
    } catch {
      /* opcional */
    }
  }
  // La descripción de CIMA nombra el producto español ("Etoricoxib cinfa contiene…"): se usa el nombre chileno.
  if (info.description && active) {
    info.description = info.description.replace(/^[^.]*?contiene (el|los) principios? activos?\s+/i, `${info.name} contiene el principio activo `);
  }
  // Último respaldo: Wikipedia (principios activos que no se venden en España).
  let wikiUsed = false;
  if (active && INFO_KEYS.some((k) => k !== 'category' && !info[k])) {
    const w = await wikiInfo(activeRaw || active);
    for (const k of Object.keys(w)) {
      if (!info[k]) {
        info[k] = w[k];
        wikiUsed = true;
      }
    }
  }
  const extra = [cimaUsed && 'CIMA', wikiUsed && 'Wikipedia'].filter(Boolean);
  if (extra.length) info.source.name += ` · info del principio activo: ${extra.join(' y ')}`;
  return info;
}

export const INFO_KEYS = ['description', 'category', 'uses', 'posology', 'contraindications', 'sideEffects'];

/**
 * Información de uso a partir del principio activo escrito por el usuario (sin cambiar nombre ni foto).
 * Fuentes: producto equivalente de Dr. Simi (Chile, si hay servidor) y CIMA. Devuelve solo lo encontrado.
 */
export async function infoFromActive({ active, dosage = '', name = '' }) {
  const out = {};
  const a = (active || '').trim();
  if (a.length < 4) return out;
  const first = a.split(/\s*[+/,]\s*/)[0];
  if (hasChileApi()) {
    try {
      const eq = (await searchChile(first, { dosage })).find(
        (r) => r.raw.source === 'drsimi' && norm(r.raw.active).includes(norm(first)) && (r.raw.uses || r.raw.posology)
      );
      if (eq) {
        if (eq.raw.uses) out.uses = eq.raw.uses;
        if (eq.raw.posology) out.posology = eq.raw.posology;
        if (eq.raw.precautions) out.contraindications = eq.raw.precautions;
      }
    } catch {
      /* opcional */
    }
  }
  try {
    const c = renameCima(await fromCima(first, dosage), name || a);
    if (c) for (const k of INFO_KEYS) if (!out[k] && c[k]) out[k] = c[k];
  } catch (e) {
    if (!Object.keys(out).length) throw e;
  }
  if (INFO_KEYS.some((k) => k !== 'category' && !out[k])) {
    const w = await wikiInfo(a);
    for (const k of Object.keys(w)) if (!out[k]) out[k] = w[k];
  }
  if (out.description && name) {
    out.description = out.description.replace(/^[^.]*?contiene (el|los) principios? activos?\s+/i, `${name} contiene el principio activo `);
  }
  return out;
}

/** Foto del producto chileno que mejor coincide con el nombre (para "Buscar imagen oficial"). */
export async function findChilePhoto({ name, dosage }) {
  const results = (await searchChile(name, { dosage })).filter((r) => !r.similar);
  const words = norm(name).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !/^\d/.test(w));
  const d = norm(dosage).replace(/\s/g, '');
  const ok = (r) => words.every((w) => norm(r.officialName).includes(w));
  const best = results.find((r) => ok(r) && d && norm(r.officialName).replace(/\s/g, '').includes(d)) || results.find(ok);
  if (!best?.thumb) return null;
  const exact = Boolean(d && norm(best.officialName).replace(/\s/g, '').includes(d));
  return { url: best.thumb, label: best.officialName, exact, match: exact ? undefined : 'marca', chile: true };
}
