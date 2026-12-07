import { findExpiryDates } from './dates.js';
import { detectActive } from './prescription.js';

/* Palabras habituales en envases que no son el nombre del medicamento. */
const STOP = new Set(
  `comprimidos comprimido recubiertos recubierto pelicula película capsulas cápsulas capsula duras blandas
   tabletas tableta solucion solución suspension suspensión oral orales jarabe gotas crema pomada gel uso
   via vía cutaneo cutáneo adultos adulto niños ninos mayores años anos venta bajo receta medica médica
   farmaceutica farmacéutica libre lote lot venc vto exp fab elab cad mfg contenido contiene cada envase
   caja frasco sobres sobre granulado polvo para con sin efg mg ml mcg dosis unidades unidad
   leer prospecto mantener fuera alcance vista conservar temperatura ambiente laboratorio laboratorios
   industria chile chilena españa spain made registro isp aemps cn nacional medicamento
   the and tablets tablet capsules film coated`.split(/\s+/).filter(Boolean)
);

const normalize = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * A partir del texto leído en el envase, propone búsquedas (palabras más grandes primero),
 * la concentración (ej: "400 mg") y posibles fechas de vencimiento.
 */
export function analyzePackageText({ text, words }) {
  const dosageMatch = (text || '').match(/(\d+(?:[.,]\d+)?)\s?(mg|g|mcg|µg|ug|ml|ui|%)(?:\s?\/\s?(\d+(?:[.,]\d+)?)?\s?(ml|g|dosis))?/i);
  // Combinaciones: "875 mg / 125 mg", "875/125 mg" o solo "875/125" (no confundir con fechas 05/2027).
  const combo = (text || '').match(/\b(\d{2,4}(?:[.,]\d+)?)\s?(?:mg)?\s?\/\s?(\d{2,4}(?:[.,]\d+)?)(?!\s?(?:ml|l)\b)\s?(mg|mcg|g)?\b/i);
  const comboOk = combo && Number(combo[1]) > 12 && !/^(19|20)\d\d$/.test(combo[2]) && (combo[3] || Number(combo[1]) >= 50);
  const dosage = comboOk
    ? `${combo[1]}/${combo[2]} ${(combo[3] || 'mg').toLowerCase()}`
    : dosageMatch ? dosageMatch[0].replace(/\s+/g, ' ').trim() : '';

  const seen = new Set();
  const candidates = [];
  const sorted = [...(words || [])]
    .filter((w) => w.confidence > 45)
    .map((w, i) => ({ ...w, i, clean: w.text.replace(/[^A-Za-zÁÉÍÓÚÑÜáéíóúñü-]/g, '') }))
    .filter((w) => w.clean.length >= 4 && !STOP.has(normalize(w.clean)) && /[aeiouáéíóú]/i.test(w.clean))
    .sort((a, b) => b.height - a.height || b.confidence - a.confidence);
  const picked = [];
  for (const w of sorted) {
    const key = normalize(w.clean);
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push(w.clean);
    picked.push(w);
    if (candidates.length >= 5) break;
  }

  // Nombre probable: la palabra más grande + la siguiente si es de tamaño parecido
  // (ej. "GEABIOTICS" + "Flora"), en el orden en que aparecen en la caja.
  let name = '';
  if (picked.length) {
    const pair = picked.slice(0, 2).filter((w) => w.height >= picked[0].height * 0.55);
    name = pair
      .sort((a, b) => a.i - b.i)
      .map((w) => w.clean.charAt(0).toUpperCase() + w.clean.slice(1).toLowerCase())
      .join(' ');
  }
  const queries = name.includes(' ') ? [name, ...candidates] : candidates;

  const t = normalize(text || '');
  const formHint =
    /comprimid|tablet|gragea/.test(t) ? 'comprimido'
    : /capsul/.test(t) ? 'capsula'
    : /jarabe|suspension|solucion oral/.test(t) ? 'solucion'
    : /sobre|granulado|polvo/.test(t) ? 'granulado'
    : /crema|gel|pomada/.test(t) ? 'crema'
    : /gotas|colirio/.test(t) ? 'gotas'
    : '';

  const packMatch = t.match(/(?:^|[^\d.,])(\d{1,3})\s*(comprimidos?|capsulas?|tabletas?|grageas?|sobres?|ampollas?|parches?|dosis|unidades)\b/);
  const packSize = packMatch && Number(packMatch[1]) > 1 ? Number(packMatch[1]) : null;
  const UNIT_FIX = { comprimido: 'comprimidos', capsula: 'cápsulas', capsulas: 'cápsulas', tableta: 'tabletas', gragea: 'grageas', sobre: 'sobres', ampolla: 'ampollas', parche: 'parches' };
  const packUnit = packMatch ? UNIT_FIX[packMatch[2]] || packMatch[2] : '';

  return {
    packSize,
    packUnit,
    formHint,
    name,
    active: detectActive(text),
    queries,
    words: [...seen],
    dosage,
    dates: findExpiryDates(text),
  };
}
