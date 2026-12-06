/**
 * Búsqueda de información oficial de medicamentos en CIMA, el Centro de Información
 * de Medicamentos de la AEMPS (Agencia Española de Medicamentos). API pública y gratuita.
 * https://cima.aemps.es/cima/publico/home.html
 */
const API = 'https://cima.aemps.es/cima/rest';

async function getJSON(url) {
  let res;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json' } });
  } catch {
    throw new Error('Sin conexión a internet. Conéctate para buscar la información del medicamento.');
  }
  if (!res.ok) throw new Error('El servicio de información de medicamentos no respondió. Intenta de nuevo.');
  return res.json();
}

function titleCase(s) {
  const small = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'con', 'en', 'para', 'por']);
  return (s || '')
    .toLowerCase()
    .split(/\s+/)
    .map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

function capitalize(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/** Quita del inicio de `text` la frase `prefix` (para no repetir la descripción). */
function stripPrefix(text, prefix) {
  if (!prefix) return text;
  const t = text.trim();
  return t.toLowerCase().startsWith(prefix.trim().toLowerCase()) ? t.slice(prefix.trim().length).replace(/^[\s.]+/, '') || t : t;
}

function sentenceCase(s) {
  s = (s || '').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "IBUPROFENO CINFAMED 400 mg COMPRIMIDOS RECUBIERTOS..." → "Ibuprofeno Cinfamed" */
export function friendlyName(official) {
  const cut = official.split(/\s(?=\d)|\s(?:comprimidos?|c[aá]psulas?|soluci[oó]n|suspensi[oó]n|jarabe|crema|gel|pomada|polvo|granulado|gotas|colirio|inyectable|sobres?)\b/i)[0];
  return titleCase(cut.replace(/\s+EFG$/i, '').trim()) || titleCase(official);
}

function photoOf(r, tipo = 'materialas') {
  const f = (r.fotos || []).find((x) => x.tipo === tipo);
  return f ? f.url : null;
}

function mapResult(r) {
  return {
    id: r.nregistro,
    officialName: r.nombre,
    name: friendlyName(r.nombre),
    lab: r.labtitular,
    dosage: r.dosis || '',
    form: r.formaFarmaceuticaSimplificada?.nombre || '',
    thumb: photoOf(r) || photoOf(r, 'formafarmac'),
    marketed: r.comerc,
  };
}

async function searchBy(param, q) {
  const url = `${API}/medicamentos?${param}=${encodeURIComponent(q)}&comerc=1`;
  const data = await getJSON(url);
  return (data.resultados || []).map(mapResult);
}

/**
 * Busca por nombre comercial y por principio activo. `hints` ayuda a ordenar
 * (concentración leída del envase, otras palabras del envase).
 */
export async function searchMedications(query, hints = {}) {
  const q = query.trim();
  if (q.length < 3) return [];
  const [byName, byActive] = await Promise.all([
    searchBy('nombre', q).catch((e) => (e.message.startsWith('Sin conexión') ? Promise.reject(e) : [])),
    searchBy('practiv1', q).catch(() => []),
  ]);
  const seen = new Map();
  for (const r of [...byName, ...byActive]) if (!seen.has(r.id)) seen.set(r.id, r);
  const words = (hints.words || []).map((w) => w.toLowerCase());
  const dose = hints.dosage ? hints.dosage.replace(/\s/g, '').toLowerCase() : '';
  const score = (r) => {
    const n = r.officialName.toLowerCase();
    let s = 0;
    if (n.startsWith(q.toLowerCase())) s += 5;
    if (dose && n.replace(/\s/g, '').includes(dose)) s += 6;
    for (const w of words) if (w.length > 3 && n.includes(w)) s += 2;
    if (hints.formHint) {
      const nf = n.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (nf.includes(hints.formHint)) s += 4;
    }
    if (r.thumb) s += 1;
    return s;
  };
  return [...seen.values()].sort((a, b) => score(b) - score(a)).slice(0, 30);
}

/* ---------- Prospecto: extraer lo más importante ---------- */

function htmlToBlocks(html) {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const blocks = [];
  doc.querySelectorAll('p, li, h1, h2, h3, h4, h5').forEach((el) => {
    if (el.tagName === 'P' && el.closest('li')) return;
    const text = el.textContent.replace(/\s+/g, ' ').trim();
    if (!text) return;
    const strongText = [...el.querySelectorAll('strong, b')].map((s) => s.textContent).join(' ').trim();
    const isHeading = /^H\d$/.test(el.tagName) || (strongText && strongText.length >= text.length - 2);
    blocks.push({ type: el.tagName === 'LI' ? 'li' : isHeading ? 'h' : 'p', text });
  });
  return blocks;
}

function clip(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const dot = cut.lastIndexOf('. ');
  return (dot > max * 0.5 ? cut.slice(0, dot + 1) : cut.replace(/\s\S*$/, '')) + (dot > max * 0.5 ? '' : '…');
}

const BOILERPLATE = /^(siga exactamente|en caso de duda|consulte a su m[eé]dico|al igual que todos los medicamentos|si experimenta cualquier tipo de efecto adverso|comunicaci[oó]n de efectos adversos|mediante la comunicaci[oó]n)/i;

function extractUses(blocks) {
  const ps = blocks.filter((b) => b.type !== 'h' && !BOILERPLATE.test(b.text));
  return clip(ps.slice(0, 3).map((b) => (b.type === 'li' ? `• ${b.text}` : b.text)).join('\n'), 700);
}

function extractContraindications(blocks) {
  const isNoTome = (t) => /\bno (tome|use|utilice|debe (tomar|usar|utilizar)|administre|aplique|se aplique|emplee|d[eé])\b/i.test(t);
  const start = blocks.findIndex((b) => b.type !== 'li' && isNoTome(b.text));
  if (start === -1) return '';
  const items = [];
  const afterColon = blocks[start].text.split(':').slice(1).join(':').trim();
  if (afterColon.length > 10) items.push(afterColon);
  for (let i = start + 1; i < blocks.length && i < start + 40 && items.length < 10; i++) {
    const b = blocks[i];
    if (b.type === 'h') {
      if (isNoTome(b.text)) continue; // otro grupo de "no tome" (ej: "Debido a ..., no tome")
      break; // "Advertencias y precauciones", "Otros medicamentos", etc.
    }
    const t = b.text.replace(/^[-–•·]\s*/, '');
    if (b.type === 'li' || /^[-–•·]/.test(b.text) || /^si\s/i.test(t)) items.push(t);
  }
  return items
    .map((t) => `• ${clip(t.charAt(0).toUpperCase() + t.slice(1), 220).replace(/[.;,]$/, '')}`)
    .join('\n');
}

function extractPosology(blocks) {
  const useful = blocks.filter((b) => !BOILERPLATE.test(b.text));
  let i = useful.findIndex((b) => b.type !== 'h' && /dosis (recomendada|habitual|normal|inicial|diaria)|la dosis es|se recomienda (tomar|administrar)/i.test(b.text));
  if (i === -1) i = useful.findIndex((b) => b.type !== 'h' && /(\d+\s*(comprimido|c[aá]psula|ml|gota|sobre|mg)|cada \d+ horas|veces al d[ií]a)/i.test(b.text));
  if (i === -1) return clip(useful.filter((b) => b.type !== 'h').slice(0, 2).map((b) => b.text).join('\n'), 450);
  const heading = [...useful.slice(0, i)].reverse().find((b) => b.type === 'h');
  const parts = [useful[i].text];
  if (/:\s*$/.test(useful[i].text)) {
    for (let k = i + 1; k < useful.length && parts.length < 6; k++) parts.push(`• ${useful[k].text}`);
  } else {
    const next = useful[i + 1];
    if (next && next.type !== 'h' && /m[aá]xim|no (sobrepase|exceda|supere|tome m[aá]s)/i.test(next.text)) parts.push(next.text);
  }
  const prefix = heading && heading.text.length < 60 && /adult|mayores/i.test(heading.text) ? `${heading.text.replace(/:\s*$/, '')}: ` : '';
  return clip(prefix + parts.join('\n'), 550);
}

const FREQ_LABEL = /^(muy )?(frecuentes|poco frecuentes|raros|muy raros|frecuencia no conocida)\b/i;

function extractSideEffects(blocks) {
  const freq = blocks.filter(
    (b) =>
      /(^|\s)(muy )?frecuentes/i.test(b.text) &&
      !/poco frecuentes|raros|no conocida/i.test(b.text.slice(0, 40)) &&
      !/significado de los t[eé]rminos|frecuencia de (los )?efectos adversos se (define|clasifica)|se definen? como|se clasifican|seg[uú]n su frecuencia|siguiente clasificaci/i.test(b.text) &&
      // Excluye la tabla de definiciones ("Frecuentes (pueden afectar…)" seguida de otra categoría).
      !(/\(pueden? afectar/i.test(b.text) && FREQ_LABEL.test(blocks[blocks.indexOf(b) + 1]?.text || ''))
  );
  if (freq.length) {
    const picked = freq.filter((b, i) => !freq.slice(0, i).some((prev) => prev.text.includes(b.text)));
    return picked
      .slice(0, 2)
      .map((b) => {
        const idx = blocks.indexOf(b);
        let text = b.text;
        // Si es solo un título ("Frecuentes (...)"), toma la línea o lista siguiente.
        if (text.length < 120) {
          const items = [];
          for (let k = idx + 1; k < blocks.length && items.length < 8; k++) {
            if (blocks[k].type === 'h' || FREQ_LABEL.test(blocks[k].text)) break;
            items.push(blocks[k].text);
          }
          if (items.length) text += ' ' + items.join('; ');
        }
        text = text
          .replace(/\(pueden? afectar [^)]*\)\s*:?/i, ' ')
          .replace(/^(efectos adversos )?(muy )?(frecuentes)\s*:?\s*/i, (_, a, muy) => (muy ? 'Muy frecuentes: ' : 'Frecuentes: '))
          .replace(/\s+/g, ' ');
        return clip(text.trim(), 420);
      })
      .join('\n');
  }
  const CLASSIF = /se clasifican|seg[uú]n su frecuencia|siguiente clasificaci|se define seg[uú]n/i;
  return clip(blocks.filter((b) => b.type !== 'h' && !BOILERPLATE.test(b.text) && !CLASSIF.test(b.text)).slice(0, 3).map((b) => b.text).join('\n'), 420);
}

async function getSection(nregistro, seccion) {
  try {
    const data = await getJSON(`${API}/docSegmentado/contenido/2?nregistro=${nregistro}&seccion=${seccion}`);
    return htmlToBlocks((data && data[0] && data[0].contenido) || '');
  } catch {
    return [];
  }
}

const FORM_MAP = [
  [/comprimido|tableta|gragea/i, 'tableta'],
  [/c[aá]psula/i, 'capsula'],
  [/gota|colirio/i, 'gotas'],
  [/inyectable|jeringa|pluma/i, 'inyeccion'],
  [/inhala|aerosol|pulveriza/i, 'inhalador'],
  [/crema|pomada|gel|unguento|ung[uü]ento|parche|t[oó]pic|cut[aá]ne/i, 'crema'],
  [/polvo|granulado|sobre|efervescente/i, 'sobre'],
  [/soluci[oó]n|suspensi[oó]n|jarabe|oral l[ií]quid/i, 'jarabe'],
];

function mapForm(name) {
  for (const [re, id] of FORM_MAP) if (re.test(name || '')) return id;
  return 'otro';
}

/**
 * Descarga la ficha y el prospecto y devuelve los campos listos para el formulario.
 */
export async function getMedicationInfo(nregistro) {
  const [med, s1, s2, s3, s4] = await Promise.all([
    getJSON(`${API}/medicamento?nregistro=${nregistro}`),
    getSection(nregistro, 1),
    getSection(nregistro, 2),
    getSection(nregistro, 3),
    getSection(nregistro, 4),
  ]);
  const actives = (med.principiosActivos || []).map((p) => sentenceCase(p.nombre));
  const atc3 = (med.atcs || []).find((a) => a.nivel === 3) || (med.atcs || [])[0];
  const atc4 = (med.atcs || []).find((a) => a.nivel === 4);
  const firstSentence = (s1.find((b) => b.type !== 'h')?.text || '').split(/(?<=\.)\s/)[0];
  const prospecto = (med.docs || []).find((d) => d.tipo === 2);
  const formName = med.formaFarmaceuticaSimplificada?.nombre || med.formaFarmaceutica?.nombre || '';

  // Tamaños de envase comercializados (ej: "..., 30 comprimidos").
  const packSizes = [];
  for (const pr of (med.presentaciones || []).filter((x) => x.comerc !== false)) {
    const m = (pr.nombre || '').match(/,\s*(\d+)\s+([^,]+)$/);
    if (!m) continue;
    const n = Number(m[1]);
    let unit = m[2].trim().toLowerCase().split(/\s+/)[0].replace(/^capsulas?$/, 'cápsulas');
    if (/^(frasco|tubo|envase|blister|bl[ií]ster|caja)/.test(unit)) continue;
    if (!packSizes.some((x) => x.n === n)) packSizes.push({ n, unit });
  }
  packSizes.sort((a, b) => a.n - b.n);

  return {
    packSizes,
    name: friendlyName(med.nombre),
    officialName: med.nombre,
    activeIngredient: actives.join(' + '),
    dosage: med.dosis || (med.principiosActivos || []).map((p) => `${p.cantidad} ${p.unidad}`).join(' + '),
    form: mapForm(`${formName} ${med.formaFarmaceutica?.nombre || ''}`),
    category: atc3 ? sentenceCase(atc3.nombre) : '',
    description: capitalize(clip(
      firstSentence && firstSentence.length < 260
        ? firstSentence
        : [atc4 && sentenceCase(atc4.nombre), med.formaFarmaceutica && sentenceCase(med.formaFarmaceutica.nombre)].filter(Boolean).join(' · '),
      260
    )),
    uses: capitalize(stripPrefix(extractUses(s1), firstSentence)),
    contraindications: extractContraindications(s2),
    posology: extractPosology(s3),
    sideEffects: extractSideEffects(s4),
    prospectoUrl: prospecto ? prospecto.urlHtml || prospecto.url : '',
    source: { name: 'CIMA – AEMPS', id: nregistro, lab: med.labtitular || '' },
    officialPhotoUrl: (photoOf(med) || photoOf(med, 'formafarmac') || '').replace('/thumbnails/', '/full/'),
    requiresPrescription: Boolean(med.receta),
  };
}

const norm = (t) => (t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const fullSize = (u) => u.replace('/thumbnails/', '/full/');

/**
 * Busca la imagen oficial del envase en CIMA:
 *  1) la del producto exacto (si sabemos su número de registro);
 *  2) si no tiene foto, la de otra presentación de la MISMA marca
 *     (todas las palabras del nombre deben coincidir, para no mostrar la caja de otro laboratorio).
 * Devuelve { url, label, exact } o null si no hay ninguna.
 */
export async function findOfficialPhoto({ id, officialName, name, dosage } = {}) {
  if (id) {
    const med = await getJSON(`${API}/medicamento?nregistro=${id}`);
    const u = photoOf(med) || photoOf(med, 'formafarmac');
    if (u) return { url: fullSize(u), label: med.nombre, exact: true };
    officialName = officialName || med.nombre;
  }
  const brand = friendlyName(officialName || name || '');
  const tokens = (t) => norm(t).split(/[^a-z0-9ñ]+/).filter(Boolean);
  const words = tokens(brand);
  if (!words.length || words[0].length < 3) return null;
  const results = await searchBy('nombre', words[0]);
  const dose = norm(dosage).replace(/\s/g, '');
  const candidates = results
    .filter((r) => r.thumb && r.id !== id)
    .filter((r) => {
      const t = new Set(tokens(r.officialName));
      return words.every((w) => t.has(w));
    })
    .map((r) => {
      const n = norm(r.officialName).replace(/\s/g, '');
      return { r, score: (dose && n.includes(dose) ? 3 : 0) + (r.thumb.includes('materialas') ? 1 : 0) };
    })
    .sort((a, b) => b.score - a.score);
  if (!candidates.length) return null;
  const best = candidates[0].r;
  // match: 'otra' = el producto exacto no tenía foto; 'marca' = no sabíamos el producto exacto.
  return { url: fullSize(best.thumb), label: best.officialName, exact: false, match: id ? 'otra' : 'marca' };
}

/** Descarga la foto oficial del envase como Blob (para guardarla en el teléfono). */
export async function downloadPhoto(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('No se pudo descargar la imagen');
  return res.blob();
}
