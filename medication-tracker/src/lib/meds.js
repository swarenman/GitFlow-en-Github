import { daysUntil, expiryStatus } from './dates.js';

export const FORMS = [
  { id: 'tableta', label: 'Tableta' },
  { id: 'capsula', label: 'Cápsula' },
  { id: 'jarabe', label: 'Jarabe' },
  { id: 'gotas', label: 'Gotas' },
  { id: 'crema', label: 'Crema / gel' },
  { id: 'inyeccion', label: 'Inyección' },
  { id: 'inhalador', label: 'Inhalador' },
  { id: 'sobre', label: 'Sobre / polvo' },
  { id: 'otro', label: 'Otro' },
];

export const INFO_FIELDS = [
  { key: 'uses', label: 'Para qué sirve', placeholder: 'Ej: dolor de cabeza, fiebre, dolor muscular…', tone: 'primary' },
  { key: 'posology', label: 'Cómo tomarlo (dosis)', placeholder: 'Ej: 1 tableta cada 8 horas, máximo 3 al día', tone: 'primary' },
  { key: 'contraindications', label: 'Contraindicaciones', placeholder: 'Ej: no usar en caso de úlcera, embarazo, alergia a…', tone: 'warning' },
  { key: 'sideEffects', label: 'Efectos secundarios', placeholder: 'Ej: somnolencia, náuseas…', tone: 'neutral' },
  { key: 'notes', label: 'Notas', placeholder: 'Ej: me lo recetó el Dr. Pérez, guardar en refrigerador…', tone: 'neutral' },
];

export function emptyMed() {
  return {
    name: '',
    activeIngredient: '',
    dosage: '',
    form: 'tableta',
    category: '',
    photo: null,
    expiryDate: '',
    description: '',
    uses: '',
    posology: '',
    contraindications: '',
    sideEffects: '',
    notes: '',
    location: '',
    officialName: '',
    prospectoUrl: '',
    source: null,
    packSize: null,
    boxes: 1,
    remaining: null,
    unit: '',
  };
}

export function normalize(s) {
  return (s || '')
    .toString()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

export function matchesQuery(med, q) {
  if (!q) return true;
  const hay = normalize(
    [med.name, med.officialName, med.activeIngredient, med.category, med.uses, med.description, med.location, med.dosage].join(' ')
  );
  return normalize(q)
    .split(/\s+/)
    .filter(Boolean)
    .every((t) => hay.includes(t));
}

export function sortMeds(meds, sort) {
  const arr = [...meds];
  if (sort === 'name') arr.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  else if (sort === 'recent') arr.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  else
    arr.sort((a, b) => {
      const da = daysUntil(a.expiryDate);
      const db = daysUntil(b.expiryDate);
      if (da === null && db === null) return a.name.localeCompare(b.name, 'es');
      if (da === null) return 1;
      if (db === null) return -1;
      return da - db;
    });
  return arr;
}

export function countByStatus(meds) {
  const c = { all: meds.length, expired: 0, soon: 0, ok: 0, none: 0 };
  for (const m of meds) c[expiryStatus(m.expiryDate)]++;
  return c;
}

export function formLabel(id) {
  return FORMS.find((f) => f.id === id)?.label || 'Otro';
}

/* ---------- Cantidad (stock) ---------- */

export const UNITS = ['comprimidos', 'cápsulas', 'tabletas', 'grageas', 'sobres', 'ampollas', 'parches', 'dosis', 'ml', 'g', 'unidades'];

export function defaultUnit(form) {
  return (
    { tableta: 'comprimidos', capsula: 'cápsulas', sobre: 'sobres', inyeccion: 'ampollas', inhalador: 'dosis', jarabe: 'ml', gotas: 'ml', crema: 'g' }[form] ||
    'unidades'
  );
}

export const unitOf = (med) => med.unit || defaultUnit(med.form);

const hasNum = (v) => v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v));

/** Número de cajas que tengo (las antiguas sin dato cuentan como 1). */
export function boxesOf(med) {
  const b = Number(med.boxes);
  const own = Number.isFinite(b) && b >= 1 ? Math.floor(b) : 1;
  // Si me quedan más unidades de las que caben, hay más cajas de las anotadas.
  if (hasNum(med.packSize) && Number(med.packSize) > 0 && hasNum(med.remaining)) {
    return Math.max(own, Math.ceil(Number(med.remaining) / Number(med.packSize)));
  }
  return own;
}

/** Total que traen todas las cajas juntas (o null si no sé cuánto trae una). */
export function capacityOf(med) {
  return hasNum(med.packSize) ? Number(med.packSize) * boxesOf(med) : null;
}

/** Desglose de lo que queda: { closed: cajas sin abrir, open: unidades en la caja abierta } */
export function boxBreakdown(med) {
  if (!hasNum(med.packSize) || !hasNum(med.remaining) || Number(med.packSize) <= 0) return null;
  const pack = Number(med.packSize);
  const r = Math.max(0, Number(med.remaining));
  const closed = Math.floor(r / pack);
  const open = r % pack;
  return { closed, open, pack };
}

export function boxText(med) {
  const b = boxBreakdown(med);
  if (!b || boxesOf(med) < 2 || b.closed + (b.open ? 1 : 0) === 0) return '';
  const cl = b.closed ? `${b.closed} ${b.closed === 1 ? 'caja cerrada' : 'cajas cerradas'}` : '';
  const op = b.open ? `${b.open} en la caja abierta` : '';
  return [cl, op].filter(Boolean).join(' + ');
}

/** none | empty | low | ok */
export function stockStatus(med) {
  if (!hasNum(med.remaining)) return 'none';
  const r = Number(med.remaining);
  if (r <= 0) return 'empty';
  const pack = hasNum(med.packSize) ? Number(med.packSize) : 0;
  if (pack && r > pack) return 'ok';
  if (pack ? r <= Math.max(2, Math.ceil(pack * 0.2)) : r <= 3) return 'low';
  return 'ok';
}

export function stockText(med, { short = false } = {}) {
  const n = boxesOf(med);
  const boxes = n > 1 ? ` (${n} cajas)` : '';
  if (!hasNum(med.remaining)) return hasNum(med.packSize) ? `Envase de ${med.packSize}${short ? '' : ` ${unitOf(med)}`}${boxes}` : '';
  const r = Number(med.remaining);
  if (r <= 0) return 'Se acabó';
  const of = hasNum(med.packSize) ? ` de ${capacityOf(med)}` : '';
  return short && of ? `Quedan ${r}${of}` : `Quedan ${r}${of} ${unitOf(med)}`;
}
