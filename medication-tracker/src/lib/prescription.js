import { normalize, stockStatus } from './meds.js';
import { expiryStatus } from './dates.js';

/* Principios activos frecuentes en recetas (Chile / Latinoamérica). Ayudan a reconocer
   la línea del medicamento aunque el OCR lea mal la dosis. */
const ACTIVES = `paracetamol, ibuprofeno, naproxeno, ketoprofeno, diclofenaco, metamizol, ketorolaco, celecoxib, etoricoxib,
ácido acetilsalicílico, aspirina, amoxicilina, ácido clavulánico, azitromicina, claritromicina, eritromicina, ciprofloxacino,
levofloxacino, moxifloxacino, cefadroxilo, cefalexina, cefuroxima, cefixima, nitrofurantoína, cotrimoxazol, sulfametoxazol,
trimetoprima, metronidazol, clindamicina, doxiciclina, fluconazol, itraconazol, clotrimazol, ketoconazol, terbinafina, aciclovir,
valaciclovir, oseltamivir, omeprazol, esomeprazol, lansoprazol, pantoprazol, famotidina, ranitidina, domperidona, metoclopramida,
ondansetrón, loperamida, simeticona, lactulosa, polietilenglicol, mebeverina, trimebutina, pinaverio, hioscina, butilescopolamina,
propinoxato, losartán, enalapril, captopril, amlodipino, nifedipino, valsartán, telmisartán, candesartán, hidroclorotiazida,
clortalidona, furosemida, espironolactona, atenolol, propranolol, carvedilol, bisoprolol, metoprolol, nebivolol, atorvastatina,
rosuvastatina, simvastatina, pravastatina, ezetimiba, fenofibrato, gemfibrozilo, metformina, glibenclamida, glimepirida,
sitagliptina, vildagliptina, linagliptina, empagliflozina, dapagliflozina, insulina, levotiroxina, metimazol, prednisona,
prednisolona, metilprednisolona, dexametasona, betametasona, hidrocortisona, deflazacort, budesonida, salbutamol, fluticasona,
salmeterol, formoterol, tiotropio, bromuro de ipratropio, montelukast, loratadina, desloratadina, cetirizina, levocetirizina,
fexofenadina, clorfenamina, bilastina, rupatadina, hidroxicina, sertralina, fluoxetina, escitalopram, citalopram, paroxetina,
venlafaxina, desvenlafaxina, duloxetina, bupropión, mirtazapina, trazodona, amitriptilina, quetiapina, risperidona,
aripiprazol, olanzapina, litio, clonazepam, alprazolam, lorazepam, diazepam, zolpidem, zopiclona, eszopiclona, melatonina,
pregabalina, gabapentina, carbamazepina, oxcarbazepina, ácido valproico, lamotrigina, levetiracetam, topiramato, fenitoína,
tramadol, codeína, morfina, ciclobenzaprina, tizanidina, baclofeno, colchicina, alopurinol, febuxostat, warfarina, acenocumarol,
rivaroxabán, apixabán, dabigatrán, clopidogrel, ácido fólico, sulfato ferroso, fumarato ferroso, vitamina d, colecalciferol,
carbonato de calcio, calcio, magnesio, complejo b, vitamina b12, cianocobalamina, vitamina c, zinc, sildenafil, tadalafil,
tamsulosina, finasterida, dutasterida, oxibutinina, solifenacina, levonorgestrel, etinilestradiol, drospirenona, desogestrel,
progesterona, estradiol, mupirocina, ácido fusídico, betahistina, dimenhidrinato, ambroxol, bromhexina, acetilcisteína,
dextrometorfano, oximetazolina, mometasona, sumatriptán, ergotamina, nitazoxanida, mebendazol, albendazol, ivermectina,
permetrina, isotretinoína, minociclina, metilfenidato, atomoxetina, donepecilo, memantina, levodopa, pramipexol,
ácido tranexámico, ácido alendrónico, alendronato, hidroxicloroquina, metotrexato, tamoxifeno, letrozol, enoxaparina`
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
  .map((label) => ({ label, key: normalize(label) }))
  .sort((a, b) => b.key.length - a.key.length);

const DOSE_RE = /(\d+(?:[.,]\d+)?)\s?(mg\/ml|mg\/5\s?ml|mcg|µg|ug|mg|g|ml|ui|u\.i\.|%)(?![a-z])/i;
const FORM_WORDS = /\b(comprimidos?|comp\.?|cp|tabletas?|tab\.?|capsulas?|caps?\.?|grageas?|jarabe|suspension|gotas|solucion|crema|gel|unguento|pomada|inhalador|aerosol|spray|sobres?|ampollas?|inyectable|parches?|ovulos?|supositorios?|colirio)\b/;
const SKIP = /\b(rut|run|paciente|nombre|fecha|direccion|domicilio|edad|telefono|fono|firma|folio|receta|medico|doctor|dra?\.|especialidad|diagnostico|prevision|isapre|fonasa|clinica|hospital|cesfam|consulta|registro|www|http|correo|email|sexo|nacimiento|timbre|control)\b|@/;
const INSTR = /\b(tomar|toma|cada|horas?|hrs?|dias?|diario|diaria|veces|vez|noche|manana|desayuno|almuerzo|comida|cena|aplicar|inhalar|puff|colocar|via oral|por \d+|durante|hasta|sos|si dolor|ayunas)\b/;
const NOISE_WORDS = new Set(['rp', 'rx', 'r', 'p', 'via', 'oral', 'de', 'del', 'la', 'el', 'en', 'con', 'x', 'por', 'cada', 'tomar', 'uso', 'mg', 'ml']);

function titleCase(s) {
  return s.replace(/\S+/g, (w) => (w.length > 3 || /^[A-ZÁÉÍÓÚÑ]/.test(w) ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase()));
}

function findActive(normLine) {
  for (const a of ACTIVES) {
    const re = new RegExp(`(^|[^a-z])${a.key.replace(/ /g, '\\s+')}([^a-z]|$)`);
    if (re.test(normLine)) return a.label;
  }
  return '';
}

/** Principio activo conocido mencionado en un texto (caja, ficha), o ''. */
export function detectActive(text) {
  return findActive(normalize(text || ''));
}

/** Limpia el nombre: quita viñetas, números de ítem, "Rp:" y lo que viene tras la dosis. */
function cleanName(raw) {
  let s = raw
    .replace(/^\s*(\d{1,2}\s*[.)\-:]|[-•*·>]+|r[px]\s*[:/.]?)\s*/i, '')
    .replace(/[|_[\]{}<>"“”]/g, ' ');
  const words = s
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, ''))
    .filter((w) => w && /\p{L}{2,}/u.test(w) && !NOISE_WORDS.has(normalize(w)) && !FORM_WORDS.test(normalize(w)));
  return titleCase(words.slice(0, 4).join(' '));
}

/** Errores típicos del lector en las dosis: "10 rng", "10mq", "1O mg", "5O0 mg". */
function fixOcr(line) {
  return line
    .replace(/(\d)\s?(rng|nng|rnq|mq|m9|rn9)(?![a-z])/gi, '$1 mg')
    .replace(/\b(\d+)[oO](\d*)(?=\s?(mg|mcg|g|ml)\b)/gi, (m, a, b) => `${a}0${b.replace(/[oO]/g, '0')}`)
    .replace(/\b[oO](\d+)(?=\s?(mg|mcg|g|ml)\b)/gi, '0$1');
}

/**
 * Extrae los medicamentos de un texto de receta (leído por OCR o escrito).
 * Devuelve [{ id, name, active, dosage, instructions }].
 */
export function parsePrescription(text) {
  const lines = (text || '')
    .split(/\r?\n/)
    .map((l) => fixOcr(l).trim())
    .filter(Boolean);
  const items = [];
  let last = null;
  for (const line of lines) {
    const norm = normalize(line);
    const dose = line.match(DOSE_RE);
    const active = findActive(norm);
    const listMarker = /^\s*(\d{1,2}\s*[.)\-]|[-•*·]|r[px]\s*[:/.])\s*\p{L}{3,}/iu.test(line);
    const isMed = active || (dose && /\p{L}{4,}/u.test(line.slice(0, dose.index))) || (listMarker && FORM_WORDS.test(norm));

    if (isMed && !(SKIP.test(norm) && !active)) {
      const beforeDose = dose ? line.slice(0, dose.index) : line;
      let name = cleanName(beforeDose);
      if (!name || (active && normalize(name).length < 4)) name = titleCase(active);
      const rest = dose ? line.slice(dose.index + dose[0].length) : '';
      const instr = INSTR.test(normalize(rest)) ? rest.replace(/^[\s,;:.\-]+/, '').trim() : '';
      last = {
        name,
        active: active ? titleCase(active) : '',
        dosage: dose ? `${dose[1].replace(',', '.')} ${dose[2].toLowerCase().replace(/\s/g, '')}` : '',
        instructions: instr,
      };
      items.push(last);
    } else if (last && INSTR.test(norm) && !SKIP.test(norm)) {
      last.instructions = [last.instructions, line].filter(Boolean).join(' ');
    } else if (SKIP.test(norm)) {
      last = null;
    }
  }
  // Sin duplicados (misma receta leída dos veces o repetida).
  const seen = new Set();
  return items
    .filter((it) => {
      const k = normalize(`${it.active || it.name} ${it.dosage}`);
      if (seen.has(k) || it.name.length < 3) return false;
      seen.add(k);
      return true;
    })
    .map((it, i) => ({ ...it, id: `${Date.now()}-${i}` }));
}

/* ---------- Comparar con mi botiquín ---------- */

/** Concentración comparable en mg (1 g = 1000 mg). */
function doseKey(d) {
  const m = normalize(d).replace(',', '.').match(/(\d+(?:\.\d+)?)\s*(mcg|ug|µg|mg|g)?/);
  if (!m) return '';
  const f = { g: 1000, mcg: 0.001, ug: 0.001, 'µg': 0.001 }[m[2]] || 1;
  return String(Number(m[1]) * f);
}
const STOP = new Set(['comprimidos', 'capsulas', 'tabletas', 'jarabe', 'forte', 'plus', 'retard', 'gotas', 'crema', 'acido']);

function tokens(s) {
  return normalize(s)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 4 && !STOP.has(t) && !/^\d+$/.test(t));
}

/** Busca el medicamento recetado en mi botiquín. */
export function matchOwned(item, meds) {
  const wanted = new Set([...tokens(item.name), ...tokens(item.active)]);
  if (!wanted.size) return null;
  let best = null;
  for (const m of meds) {
    const hay = new Set([...tokens(m.name), ...tokens(m.officialName), ...tokens(m.activeIngredient)]);
    let score = 0;
    for (const t of wanted) if (hay.has(t)) score += 2;
    // Errores de OCR: coincidencia por prefijo largo (ej. "paracetamo" ~ "paracetamol").
    if (!score)
      for (const t of wanted)
        for (const h of hay) if (t.length >= 6 && h.length >= 6 && (h.startsWith(t.slice(0, 6)) || t.startsWith(h.slice(0, 6)))) score += 1;
    if (!score) continue;
    const sameDose = !item.dosage || !m.dosage || doseKey(item.dosage) === doseKey(m.dosage);
    if (sameDose) score += 1;
    const usable = expiryStatus(m.expiryDate) !== 'expired' && stockStatus(m) !== 'empty';
    if (usable) score += 0.5;
    // ¿Coincide el nombre, o solo el principio activo? (otra marca o genérico: ej. Rosvel ↔ Rosuvastatina)
    const own = new Set([...tokens(m.name), ...tokens(m.officialName)]);
    const byName = tokens(item.name).some((t) => own.has(t));
    if (!best || score > best.score) best = { med: m, score, sameDose, usable, byName };
  }
  if (!best) return null;
  const issues = [];
  if (!best.sameDose) issues.push(`Tienes ${best.med.dosage}, la receta indica ${item.dosage}`);
  if (expiryStatus(best.med.expiryDate) === 'expired') issues.push('El que tienes está vencido');
  else if (expiryStatus(best.med.expiryDate) === 'soon') issues.push('El que tienes vence pronto');
  if (stockStatus(best.med) === 'empty') issues.push('Se te acabó');
  else if (stockStatus(best.med) === 'low') issues.push('Te quedan pocas unidades');
  const equivalent = !best.byName && Boolean(item.active) && normalize(item.active) !== normalize(item.name);
  return { med: best.med, issues, ok: best.sameDose && best.usable, equivalent };
}

/* ---------- Farmacias ---------- */

// Dr. Simi: la página "busca?ft=" ignora la búsqueda (muestra siempre el mismo producto); este formato sí funciona.
// Su buscador no entiende "+" ni dosis dobles: "A + B 875/125mg" → "a b 875".
const drSimiUrl = (q) => {
  const t = encodeURIComponent(
    q.replace(/\+/g, ' ').replace(/(\d+(?:[.,]\d+)?)\s*\/\s*\d+(?:[.,]\d+)?\s*(?:mg|mcg|g)?/gi, '$1').replace(/\s+/g, ' ').trim().toLowerCase()
  );
  return `https://www.drsimi.cl/${t}?_q=${t}&map=ft`;
};

export const PHARMACIES = [
  { id: 'cruzverde', name: 'Cruz Verde', color: '#00843D', url: (q) => `https://www.cruzverde.cl/search?query=${encodeURIComponent(q)}` },
  { id: 'ahumada', name: 'Ahumada', color: '#E30613', url: (q) => `https://www.farmaciasahumada.cl/search?q=${encodeURIComponent(q)}` },
  { id: 'salcobrand', name: 'Salcobrand', color: '#0055A5', url: (q) => `https://salcobrand.cl/search_result?query=${encodeURIComponent(q)}` },
  { id: 'drsimi', name: 'Dr. Simi', color: '#1E4FA0', url: drSimiUrl },
];

/** Texto a buscar en la farmacia: principio activo o nombre + concentración. */
export function pharmacyQuery(item) {
  return [item.active || item.name, item.dosage.replace(' ', '')].filter(Boolean).join(' ');
}
