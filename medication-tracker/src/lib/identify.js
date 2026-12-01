import { findExpiryDates } from './dates.js';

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
  const dosage = dosageMatch ? dosageMatch[0].replace(/\s+/g, ' ').trim() : '';

  const seen = new Set();
  const candidates = [];
  const sorted = [...(words || [])]
    .filter((w) => w.confidence > 45)
    .map((w) => ({ ...w, clean: w.text.replace(/[^A-Za-zÁÉÍÓÚÑÜáéíóúñü-]/g, '') }))
    .filter((w) => w.clean.length >= 4 && !STOP.has(normalize(w.clean)) && /[aeiouáéíóú]/i.test(w.clean))
    .sort((a, b) => b.height - a.height || b.confidence - a.confidence);
  for (const w of sorted) {
    const key = normalize(w.clean);
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push(w.clean);
    if (candidates.length >= 5) break;
  }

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
    queries: candidates,
    words: [...seen],
    dosage,
    dates: findExpiryDates(text),
  };
}
