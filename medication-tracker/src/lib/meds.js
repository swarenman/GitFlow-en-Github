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

/** none | empty | low | ok */
export function stockStatus(med) {
  if (!hasNum(med.remaining)) return 'none';
  const r = Number(med.remaining);
  if (r <= 0) return 'empty';
  const pack = hasNum(med.packSize) ? Number(med.packSize) : 0;
  if (pack ? r <= Math.max(2, Math.ceil(pack * 0.2)) : r <= 3) return 'low';
  return 'ok';
}

export function stockText(med, { short = false } = {}) {
  if (!hasNum(med.remaining)) return hasNum(med.packSize) ? `Envase de ${med.packSize}${short ? '' : ` ${unitOf(med)}`}` : '';
  const r = Number(med.remaining);
  if (r <= 0) return 'Se acabó';
  const of = hasNum(med.packSize) ? ` de ${med.packSize}` : '';
  return short && of ? `Quedan ${r}${of}` : `Quedan ${r}${of} ${unitOf(med)}`;
}
