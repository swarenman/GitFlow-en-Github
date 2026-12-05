/**
 * Productos vendidos en Chile (marcas chilenas) a través del servidor propio (cloudflare/).
 * Fuentes: catálogo de Farmacias Ahumada y Farmacias Dr. Simi. Lo que falte (contraindicaciones,
 * efectos secundarios) se completa por principio activo desde CIMA.
 */
import { getPriceApi } from './prices.js';
import { getMedicationInfo, searchMedications } from './cima.js';
import { defaultUnit } from './meds.js';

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
  return {
    id: it.id,
    source: 'chile',
    store: STORES[it.source] || it.source,
    officialName: it.name,
    name: chileName(it.name),
    dosage: it.dosage || '',
    form: it.form || '',
    lab: it.lab && it.lab.toLowerCase() !== 'chile' ? titleCase(it.lab) : '',
    thumb: it.image,
    price: it.price,
    raw: it,
  };
}

/** Busca productos chilenos. `hints.dosage` ayuda a ordenar. */
export async function searchChile(query, hints = {}) {
  const q = query.trim();
  if (q.length < 3) return [];
  const dose = hints.dosage ? `&dosis=${encodeURIComponent(hints.dosage)}` : '';
  const data = await (await api(`/productos?q=${encodeURIComponent(q)}${dose}`)).json();
  let items = (data.items || []).map(mapItem);
  if (hints.formHint) {
    const f = formId(hints.formHint);
    items = [...items].sort((a, b) => (formId(b.officialName) === f) - (formId(a.officialName) === f));
  }
  return items;
}

/** Descarga la foto del producto a través del servidor (las farmacias no permiten hacerlo directo). */
export async function downloadChilePhoto(url) {
  const res = await api(`/imagen?url=${encodeURIComponent(url)}`);
  return res.blob();
}

const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Completa con CIMA (por principio activo) lo que la farmacia no trae. */
async function fromCima(active, dosage) {
  const first = norm(active).split(/[^a-z]+/).find((w) => w.length > 3);
  if (!first) return null;
  const results = await searchMedications(first, { dosage });
  const pick = results.find((r) => norm(r.officialName).startsWith(first)) || results[0];
  return pick ? getMedicationInfo(pick.id) : null;
}

/** Datos completos del producto elegido. */
export async function getChileInfo(result) {
  const raw = result.raw || {};
  let detail = {};
  if (raw.source === 'ahumada') {
    try {
      detail = await (await api(`/detalle?url=${encodeURIComponent(raw.url)}`)).json();
    } catch {
      detail = {};
    }
  }
  const activeRaw = detail.active || raw.active || '';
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
    uses: raw.uses || detail.info || '',
    posology: raw.posology || '',
    contraindications: raw.precautions || '',
    sideEffects: '',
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
      lab: titleCase(detail.lab && !/^chile$/i.test(detail.lab) ? detail.lab : raw.lab && !/^chile$/i.test(raw.lab) ? raw.lab : ''),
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
      const c = await fromCima(active, dosage);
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
  if (cimaUsed) info.source.name += ' · info del principio activo: CIMA';
  return info;
}

/** Foto del producto chileno que mejor coincide con el nombre (para "Buscar imagen oficial"). */
export async function findChilePhoto({ name, dosage }) {
  const results = await searchChile(name, { dosage });
  const words = norm(name).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !/^\d/.test(w));
  const d = norm(dosage).replace(/\s/g, '');
  const ok = (r) => words.every((w) => norm(r.officialName).includes(w));
  const best = results.find((r) => ok(r) && d && norm(r.officialName).replace(/\s/g, '').includes(d)) || results.find(ok);
  if (!best?.thumb) return null;
  const exact = Boolean(d && norm(best.officialName).replace(/\s/g, '').includes(d));
  return { url: best.thumb, label: best.officialName, exact, match: exact ? undefined : 'marca', chile: true };
}
