/**
 * Completa solo el principio activo y la información de uso, sin que el usuario escriba nada.
 * Orden para detectar el principio activo:
 *  1. Palabras leídas en la caja que son un principio activo conocido (lista interna o CIMA).
 *  2. Productos vendidos en Chile con ese nombre (Dr. Simi / Ahumada).
 *  3. Palabras del nombre escrito que sean un principio activo (CIMA).
 */
import { activeOfProduct, catalogGet, catalogPut, hasChileApi, infoFromActive, INFO_KEYS, searchChile } from './chile.js';
import { detectActive } from './prescription.js';

const API = 'https://cima.aemps.es/cima/rest';
const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const memo = new Map();

/** ¿Es `word` un principio activo? Devuelve su nombre (ej. "etoricoxib") o ''. Usa la base CIMA. */
export async function cimaActive(word) {
  const w = norm(word).replace(/[^a-z]/g, '');
  if (w.length < 6) return '';
  if (memo.has(w)) return memo.get(w);
  const p = (async () => {
    try {
      const res = await fetch(`${API}/medicamentos?practiv1=${encodeURIComponent(w)}&comerc=1`);
      if (!res.ok) return '';
      const data = await res.json();
      const hit = (data.resultados || []).map((r) => r.vtm?.nombre || '').find((v) => norm(v).split(/[^a-z]+/).includes(w));
      return hit ? cap(hit) : '';
    } catch {
      return '';
    }
  })();
  memo.set(w, p);
  return p;
}

async function firstActive(words) {
  const found = await Promise.all(words.slice(0, 8).map((w) => cimaActive(w)));
  return found.find(Boolean) || '';
}

/** Detecta el principio activo sin intervención del usuario. */
export async function detectActiveAuto({ name = '', dosage = '', hints = {} } = {}) {
  // 1. Lo leído en la caja
  if (hints.active) return cap(hints.active);
  const read = [...new Set([...(hints.queries || []), ...(hints.words || [])].map((w) => w.split(/\s+/)).flat())];
  const fromBox = await firstActive(read.filter((w) => !norm(name).split(/\s+/).includes(norm(w))));
  if (fromBox) return fromBox;

  const n = name.trim();
  // Ya detectado antes (por cualquier usuario) para este nombre y dosis.
  const key = `${n}|${(dosage || '').replace(/\s+/g, '')}`;
  const known0 = n.length >= 3 ? await catalogGet('nombre', key) : null;
  if (known0?.activeIngredient) return known0.activeIngredient;
  const found = await detectByName(n, dosage);
  if (found) catalogPut('nombre', key, { activeIngredient: found });
  return found;
}

async function detectByName(n, dosage) {
  // 2. Productos de Chile con ese nombre
  if (n.length >= 3 && hasChileApi()) {
    try {
      const results = (await searchChile(n, { dosage })).filter((r) => !r.similar).slice(0, 4);
      // Primero los que ya traen el dato (Dr. Simi), luego la ficha de Ahumada.
      results.sort((a, b) => Boolean(b.raw.active) - Boolean(a.raw.active));
      for (const r of results) {
        const a = await activeOfProduct(r);
        if (a) return a;
      }
    } catch {
      /* sin servidor o sin conexión */
    }
  }

  // 3. El nombre mismo (ej. "Losartán Seven Pharma", "Paracetamol Mintlab")
  const known = detectActive(n);
  if (known) return cap(known);
  return firstActive(n.split(/\s+/));
}

/**
 * Devuelve los cambios para completar el medicamento: principio activo (si falta) y los campos de
 * información vacíos. No toca lo que el usuario ya escribió.
 */
export async function autoComplete(med, hints = {}) {
  const emptyInfo = INFO_KEYS.filter((k) => !(med[k] || '').trim());
  let active = (med.activeIngredient || '').trim();
  const update = {};
  if (!active) {
    active = await detectActiveAuto({ name: med.name, dosage: med.dosage, hints });
    if (active) update.activeIngredient = active;
  }
  if (active && emptyInfo.length) {
    const found = await infoFromActive({ active, dosage: med.dosage, name: (med.name || '').trim() });
    for (const k of emptyInfo) if (found[k]) update[k] = found[k];
  }
  return { update, active };
}
