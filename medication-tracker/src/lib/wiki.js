/**
 * Último respaldo de información: el artículo del principio activo en Wikipedia en español.
 * Sirve para principios activos que no se venden en España (no están en CIMA), ej. Flucloxacilina.
 */
const API = 'https://es.wikipedia.org/w/api.php';
const memo = new Map();

// Sales y formas químicas que no forman parte del nombre del artículo.
const SALTS = /\b(s[oó]dic[oa]|pot[aá]sic[oa]|c[aá]lcic[oa]|magn[eé]sic[oa]|clorhidrato|hidrocloruro|hidrobromuro|maleato|fumarato|succinato|tartrato|besilato|mesilato|citrato|sulfato|fosfato|acetato|monohidrato|trihidrato|dihidrato|anhidr[oa]|base)\b/gi;
// El artículo debe tratar de un fármaco (evita homónimos).
const IS_DRUG = /f[aá]rmaco|medicamento|antibi[oó]tico|antiinflamatorio|analg[eé]sico|antihistam[ií]nico|antiinfeccioso|antif[uú]ngico|antiviral|antihipertensivo|antidepresivo|ansiol[ií]tico|anticonvulsivo|anticoagulante|hormona|vitamina|principio activo|se (usa|utiliza|emplea|indica) (para|en el tratamiento)|probi[oó]tico|inhibidor|agonista|antagonista|betabloqueante|diur[eé]tico|estatina|corticoide|glucocorticoide|antiemético|laxante|antiácido|broncodilatador/i;

const SECTIONS = [
  { key: 'uses', re: /^(indicaciones|usos?( m[eé]dicos?| cl[ií]nicos?| terap[eé]uticos?)?|aplicaciones( cl[ií]nicas| terap[eé]uticas)?)$/i },
  { key: 'posology', re: /^(posolog[ií]a|dosis|dosificaci[oó]n|administraci[oó]n)$/i },
  { key: 'contraindications', re: /^(contraindicaciones|precauciones)$/i },
  { key: 'sideEffects', re: /^(efectos (adversos|secundarios|indeseables)|reacciones adversas)$/i },
];

const clean = (t) => t.replace(/[​‎‏]/g, '').replace(/\[\d+\]/g, '').replace(/[ \t]+/g, ' ').trim();

/** Corta en el último punto antes de `max` caracteres. */
function cut(t, max) {
  if (t.length <= max) return t;
  const s = t.slice(0, max);
  const i = Math.max(s.lastIndexOf('. '), s.lastIndexOf('.\n'));
  return (i > max * 0.4 ? s.slice(0, i + 1) : `${s.trim()}…`).trim();
}

/** Si la sección tiene una lista ("…incluyen:" + líneas cortas), parte desde ahí: es lo más útil para el usuario. */
function focusList(t) {
  const lines = t.split('\n');
  for (let i = lines.length - 2; i >= 0; i--) {
    const next = lines.slice(i + 1, i + 4);
    if (/:\s*$/.test(lines[i]) && next.length >= 2 && next.every((l) => l.length < 260)) {
      const sentence = lines[i].split(/(?<=\.)\s+/).pop();
      return [sentence, ...lines.slice(i + 1).map((l) => `• ${l}`)].join('\n');
    }
  }
  return t;
}

async function extract(title) {
  const url = `${API}?action=query&prop=extracts&explaintext=1&redirects=1&format=json&origin=*&titles=${encodeURIComponent(title)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Wikipedia ${res.status}`);
  const page = Object.values((await res.json()).query?.pages || {})[0];
  return page && !('missing' in page) ? page.extract || '' : '';
}

/** Información de un principio activo desde Wikipedia. Devuelve solo los campos encontrados. */
export async function wikiInfo(active) {
  const plain = (active || '').split(/\s*[+/,]\s*/)[0].replace(SALTS, '').replace(/^\s*de\s+/i, '').replace(/\s+/g, ' ').trim().toLowerCase();
  // Los títulos de Wikipedia distinguen mayúsculas: "Ácido acetilsalicílico", no "ÁCIDO ACETILSALICÍLICO".
  const name = plain.charAt(0).toUpperCase() + plain.slice(1);
  if (name.length < 4) return {};
  const key = name.toLowerCase();
  if (memo.has(key)) return memo.get(key);
  const p = (async () => {
    try {
      let text = await extract(name);
      if (!text && name.includes(' ')) text = await extract(name.split(' ')[0]);
      if (!text) return {};
      const [intro, ...rest] = text.split(/\n={2,}\s*/);
      // Solo la primera oración o dos: "X es un fármaco / antibiótico…".
      if (!IS_DRUG.test(clean(intro).slice(0, 260))) return {};
      const out = {};
      const desc = clean(intro).split(/\n+/)[0];
      if (desc) out.description = cut(desc, 420);
      for (const block of rest) {
        const [head, ...body] = block.split(/\s*={2,}\n/);
        const sec = SECTIONS.find((s) => s.re.test(clean(head)));
        const content = clean(body.join('\n')).replace(/\n{2,}/g, '\n');
        if (sec && !out[sec.key] && content.length > 40) out[sec.key] = cut(focusList(content), 900);
      }
      return out;
    } catch {
      memo.delete(key); // error de red o límite: se reintenta la próxima vez
      return {};
    }
  })();
  memo.set(key, p);
  return p;
}
