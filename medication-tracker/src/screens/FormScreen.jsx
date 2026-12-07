import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, Camera, Check, ImagePlus, Loader2, ScanText, Trash2, CalendarCheck, Sparkles, Search,
  BadgeCheck, CircleAlert, RefreshCw, ExternalLink, Globe,
} from 'lucide-react';
import { FormIcon, NumberStepper, usePhotoURL } from '../components/ui.jsx';
import DateScanner from '../components/DateScanner.jsx';
import { compressImage } from '../lib/image.js';
import { readPackageText } from '../lib/ocr.js';
import { analyzePackageText } from '../lib/identify.js';
import { downloadPhoto, findOfficialPhoto, getMedicationInfo, searchMedications } from '../lib/cima.js';
import { downloadChilePhoto, findChilePhoto, getChileInfo, hasChileApi, infoFromActive, INFO_KEYS, searchChile } from '../lib/chile.js';
import { navigate } from '../lib/router.js';
import { autoComplete } from '../lib/autofill.js';
import { formatDate, relativeExpiry } from '../lib/dates.js';
import { boxesOf, defaultUnit, emptyMed, FORMS, INFO_FIELDS, UNITS, unitOf } from '../lib/meds.js';
import { goBack } from '../lib/router.js';

const STEPS = ['Foto y nombre', 'Vencimiento', 'Información'];
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const AUTO_FIELDS = ['name', 'officialName', 'activeIngredient', 'dosage', 'form', 'category', 'description', 'uses', 'contraindications', 'posology', 'sideEffects', 'prospectoUrl', 'source'];

function splitDate(iso) {
  if (!iso) return { y: '', m: '', d: '' };
  const [y, m, d] = iso.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return { y: String(y), m: String(m), d: d === last ? 'end' : String(d) };
}

function joinDate({ y, m, d }) {
  if (!y || !m) return '';
  const last = new Date(Number(y), Number(m), 0).getDate();
  const day = d === 'end' || !d ? last : Math.min(Number(d), last);
  return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export default function FormScreen({ initial, prefill, onSave }) {
  const editing = Boolean(initial);
  const [med, setMed] = useState(() => ({ ...emptyMed(), ...prefill, ...initial }));
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  // Estado de la identificación automática (se conserva al cambiar de paso).
  const [ident, setIdent] = useState({ state: 'idle' });
  // Búsqueda de la imagen oficial del envase (con respaldo: la foto de la cámara).
  const [photoSearch, setPhotoSearch] = useState({ state: 'idle' });
  const set = (k, v) => setMed((p) => ({ ...p, [k]: v }));
  const patch = (obj) => setMed((p) => ({ ...p, ...(typeof obj === 'function' ? obj(p) : obj) }));

  const fetchOfficialPhoto = async (m, { silent = false } = {}) => {
    if (!m.name || m.name.trim().length < 3) return null;
    setPhotoSearch({ state: 'loading', silent });
    try {
      // Primero productos vendidos en Chile; si no hay, la base de España (CIMA).
      let found = hasChileApi() ? await findChilePhoto({ name: m.name, dosage: m.dosage }).catch(() => null) : null;
      if (!found && !m.source?.registro) {
        found = await findOfficialPhoto({ id: m.source?.id, officialName: m.officialName, name: m.name, dosage: m.dosage });
      }
      if (!found) {
        setPhotoSearch({ state: 'none', silent });
        return null;
      }
      const blob = await compressImage(await (found.chile ? downloadChilePhoto(found.url) : downloadPhoto(found.url)));
      setMed((p) => ({ ...p, _userPhoto: p._userPhoto || (p._officialPhoto ? null : p.photo), _officialPhoto: blob, photo: blob }));
      setPhotoSearch({ state: 'found', exact: found.exact, match: found.match, label: found.label, silent });
      return found;
    } catch (e) {
      setPhotoSearch({ state: 'error', error: e.message, silent });
      return null;
    }
  };

  // Detección automática del principio activo + información (sin que el usuario escriba nada).
  const [auto, setAuto] = useState({ state: 'idle' });
  const runAuto = async (m, hints = ident.hints || {}) => {
    const needs = !(m.activeIngredient || '').trim() || INFO_KEYS.some((k) => !(m[k] || '').trim());
    if (!needs || !(m.name || '').trim() || !navigator.onLine) return;
    setAuto({ state: 'loading' });
    try {
      const { update, active } = await autoComplete(m, hints);
      // Solo se aplican a campos que siguen vacíos (el usuario pudo escribir mientras tanto).
      patch((p) => {
        const apply = Object.fromEntries(Object.entries(update).filter(([k]) => !(p[k] || '').trim()));
        const keys = Object.keys(apply).filter((k) => INFO_KEYS.includes(k));
        return {
          ...apply,
          ...(active ? { _autoActive: active, _autoFields: [...new Set([...(p._autoFields || []), ...keys])] } : {}),
        };
      });
      const n = Object.keys(update).length;
      const LABELS = { description: 'descripción', uses: 'para qué sirve', posology: 'cómo tomarlo', contraindications: 'contraindicaciones', sideEffects: 'efectos secundarios' };
      const has = (k) => (m[k] || '').trim() || update[k];
      const missing = Object.keys(LABELS).filter((k) => !has(k)).map((k) => LABELS[k]);
      const some = Object.keys(LABELS).some(has);
      setAuto({ state: n ? 'done' : 'none', active, detected: Boolean(update.activeIngredient), n, missing, some });
    } catch {
      setAuto({ state: 'none' });
    }
  };

  const nameError = touched && !med.name.trim() ? 'Escribe el nombre del medicamento' : '';

  const next = () => {
    if (step === 0 && !med.name.trim()) {
      setTouched(true);
      document.getElementById('f-name')?.focus();
      return;
    }
    // Si aún no tenemos imagen oficial, la buscamos en segundo plano (sin hacer esperar).
    if (step === 0 && !med._officialPhoto && photoSearch.state === 'idle' && navigator.onLine) {
      fetchOfficialPhoto(med, { silent: true });
    }
    // Y detectamos el principio activo / completamos la información si falta algo.
    if (step === 0 && auto.state !== 'loading') runAuto(med);
    setStep((s) => s + 1);
    window.scrollTo(0, 0);
  };

  const save = async () => {
    if (!med.name.trim()) {
      setTouched(true);
      setStep(0);
      return;
    }
    setSaving(true);
    const clean = Object.fromEntries(Object.entries(med).filter(([k]) => !k.startsWith('_')));
    await onSave({ ...clean, name: med.name.trim() });
  };

  return (
    <main className="screen form-screen">
      <header className="top-bar sticky small-bar">
        <button
          className="icon-btn"
          onClick={() => (step > 0 ? setStep(step - 1) : goBack())}
          aria-label={step > 0 ? 'Paso anterior' : 'Cancelar'}
        >
          <ArrowLeft size={24} />
        </button>
        <span className="top-bar-title">{editing ? 'Editar medicamento' : 'Nuevo medicamento'}</span>
        {editing && (
          <button className="text-btn strong" onClick={save} disabled={saving}>
            Guardar
          </button>
        )}
      </header>

      <div className="stepper" aria-label={`Paso ${step + 1} de ${STEPS.length}: ${STEPS[step]}`}>
        {STEPS.map((label, i) => (
          <button
            key={label}
            className={`step ${i === step ? 'current' : ''} ${i < step ? 'done' : ''}`}
            onClick={() => (i < step || editing || med.name.trim() ? setStep(i) : next())}
            aria-current={i === step ? 'step' : undefined}
          >
            <span className="step-dot">{i < step ? <Check size={14} /> : i + 1}</span>
            <span className="step-label">{label}</span>
          </button>
        ))}
      </div>

      <div className="form-body">
        {step === 0 && (
          <StepPhoto med={med} set={set} patch={patch} nameError={nameError} ident={ident} setIdent={setIdent} editing={editing} photoSearch={photoSearch} setPhotoSearch={setPhotoSearch} fetchOfficialPhoto={fetchOfficialPhoto} runAuto={runAuto} auto={auto} />
        )}
        {step === 1 && <StepExpiry med={med} set={set} />}
        {step === 2 && <StepInfo med={med} set={set} patch={patch} auto={auto} />}
      </div>

      <div className="bottom-actions">
        {step < STEPS.length - 1 ? (
          <>
            {step === 1 && !med.expiryDate && (
              <button className="btn btn-outline" onClick={next}>Omitir</button>
            )}
            <button className="btn btn-primary grow" onClick={next}>Continuar</button>
          </>
        ) : (
          <button className="btn btn-primary grow" onClick={save} disabled={saving}>
            <Check size={20} aria-hidden="true" /> {editing ? 'Guardar cambios' : 'Guardar medicamento'}
          </button>
        )}
      </div>
    </main>
  );
}

/* ---------------- Paso 1: foto + identificación automática ---------------- */

function PhotoPicker({ onPick, children, camera = true, className = 'btn btn-tonal' }) {
  const ref = useRef();
  return (
    <>
      <button type="button" className={className} onClick={() => ref.current.click()}>
        {children}
      </button>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        {...(camera ? { capture: 'environment' } : {})}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onPick(f);
        }}
      />
    </>
  );
}

function StepPhoto({ med, set, patch, nameError, ident, setIdent, editing, photoSearch, setPhotoSearch, fetchOfficialPhoto, runAuto, auto }) {
  const url = usePhotoURL(med.photo);
  const [query, setQuery] = useState('');

  const runSearch = async (q, hints = ident.hints || {}, { origin = hasChileApi() ? 'chile' : 'cima' } = {}) => {
    if (!q || q.trim().length < 3) return;
    setQuery(q);
    setIdent((s) => ({ ...s, state: 'searching', hints, origin }));
    try {
      const search = origin === 'chile' ? (x) => searchChile(x, hints).catch(() => []) : (x) => searchMedications(x, hints);
      let results = await search(q);
      // Si no hay resultados, prueba con las otras palabras leídas del envase.
      // Las palabras sueltas que ya forman parte del nombre (ej. "Flora" de "Geabiotics Flora") son menos
      // específicas: no deben reemplazar al nombre completo.
      const inName = (x) => q.includes(' ') && q.toLowerCase().split(/\s+/).includes(x.toLowerCase());
      for (const alt of (hints.queries || []).filter((x) => x !== q && !inName(x))) {
        if (results.length) break;
        const more = await search(alt);
        if (more.length) {
          results = more;
          setQuery(alt);
        }
      }
      // Hay resultados pero ninguno con la dosis de la caja (ej. "Kitadol Paracetamol" solo trae el jarabe):
      // probamos las otras búsquedas, incluida la marca sola, y ponemos primero las que sí coinciden.
      const dk = (d) => (d || '').toLowerCase().replace(/\s/g, '').replace(/,/g, '.');
      const doseOk = (list) => list.some((r) => dk(r.dosage) === dk(hints.dosage) && !r.similar);
      if (origin === 'chile' && hints.dosage && results.length && !doseOk(results)) {
        for (const alt of (hints.queries || []).filter((x) => x !== q)) {
          const more = await search(alt);
          if (doseOk(more)) {
            results = [...more, ...results.filter((r) => !more.some((m) => m.id === r.id))];
            break;
          }
        }
      }
      // Sin resultados en Chile: probamos la base de España.
      if (!results.length && origin === 'chile') {
        results = await searchMedications(q, hints).catch(() => []);
        origin = 'cima';
      }
      setIdent((s) => ({ ...s, state: 'results', results, origin }));
    } catch (e) {
      setIdent((s) => ({ ...s, state: 'error', error: e.message }));
    }
  };

  const identify = async (photo) => {
    setIdent({ state: 'reading', progress: 0 });
    try {
      const onProgress = (p) => setIdent({ state: 'reading', progress: p });
      let read = await readPackageText(photo, { onProgress });
      let hints = analyzePackageText(read);
      if (hints.queries.length < 2 || !hints.dosage) {
        // Segunda lectura a color (algunos envases se leen mejor así) y combinamos.
        const color = await readPackageText(photo, { gray: false });
        read = { text: `${read.text}\n${color.text}`, words: [...read.words, ...color.words] };
        hints = analyzePackageText(read);
      }
      if (hints.dates[0] && !med.expiryDate) set('expiryDate', hints.dates[0]);
      if (hints.packSize && !med.packSize) {
        patch({ packSize: hints.packSize, ...(med.remaining == null ? { remaining: hints.packSize } : {}), ...(hints.packUnit ? { unit: hints.packUnit } : {}) });
      }
      if (!hints.queries.length) {
        setIdent({ state: 'results', results: [], hints, noText: true });
        return;
      }
      await runSearch(hints.queries[0], hints);
    } catch (e) {
      console.error(e);
      setIdent({
        state: 'error',
        error: navigator.onLine
          ? 'No pudimos leer el envase. Escribe el nombre y toca Buscar.'
          : 'Sin conexión a internet. Conéctate para identificar el medicamento, o complétalo a mano.',
      });
    }
  };

  const pick = async (file) => {
    const photo = await compressImage(file);
    patch({ photo, _userPhoto: photo, _officialPhoto: null });
    setPhotoSearch({ state: 'idle' });
    if (!editing || !med.name) identify(photo);
  };

  const chooseChile = async (result) => {
    const info = await getChileInfo(result, { activeHint: ident.hints?.active });
    const { imageUrl, requiresPrescription, packSizes, ...fields } = info;
    const update = {};
    for (const k of AUTO_FIELDS) if (fields[k]) update[k] = fields[k];
    if (!update.dosage && ident.hints?.dosage) update.dosage = ident.hints.dosage;
    update._packSizes = packSizes;
    update._autoActive = update.activeIngredient || '';
    update._autoFields = INFO_KEYS.filter((k) => update[k]);
    if (packSizes.length === 1 && !med.packSize) {
      update.packSize = packSizes[0].n;
      if (med.remaining == null) update.remaining = packSizes[0].n;
      update.unit = packSizes[0].unit;
    }
    patch(update);
    if (imageUrl) {
      setIdent((s) => ({ ...s, state: 'photo' }));
      setPhotoSearch({ state: 'loading' });
      try {
        const blob = await compressImage(await downloadChilePhoto(imageUrl));
        patch((p) => ({ _userPhoto: p._userPhoto || (p._officialPhoto ? null : p.photo), _officialPhoto: blob, photo: blob }));
        setPhotoSearch({ state: 'found', exact: true });
      } catch (e) {
        console.warn('No se pudo descargar la foto del producto', e);
        setPhotoSearch({ state: 'none' });
      }
    }
    setIdent((s) => ({ ...s, state: 'filled', requiresPrescription, filledFrom: 'chile' }));
    if (!update.activeIngredient || INFO_KEYS.some((k) => !update[k])) runAuto({ ...med, ...update }, ident.hints);
  };

  const choose = async (result) => {
    setIdent((s) => ({ ...s, state: 'loading', chosen: result }));
    try {
      if (result.source === 'chile') {
        await chooseChile(result);
        return;
      }
      const info = await getMedicationInfo(result.id);
      const { officialPhotoUrl, requiresPrescription, ...fields } = info;
      const update = {};
      for (const k of AUTO_FIELDS) if (fields[k]) update[k] = fields[k];
      if (!update.dosage && ident.hints?.dosage) update.dosage = ident.hints.dosage;
      const sizes = info.packSizes || [];
      update._packSizes = sizes;
      update._autoActive = update.activeIngredient || '';
      update._autoFields = INFO_KEYS.filter((k) => update[k]);
      // Si solo existe un tamaño de envase y aún no hay cantidad, lo usamos.
      if (sizes.length === 1 && !med.packSize) {
        update.packSize = sizes[0].n;
        if (med.remaining == null) update.remaining = sizes[0].n;
        update.unit = sizes[0].unit;
      } else if (sizes.length && !med.unit) update.unit = sizes[0].unit;
      patch(update);
      setIdent((s) => ({ ...s, state: 'photo' }));
      await fetchOfficialPhoto({ ...med, ...update });
      setIdent((s) => ({ ...s, state: 'filled', requiresPrescription, filledFrom: 'cima' }));
    } catch (e) {
      setIdent((s) => ({ ...s, state: 'error', error: e.message }));
    }
  };

  return (
    <>
      <section className="field-group">
        <h2 className="section-title">Foto del medicamento</h2>
        <div className={`photo-box ${url ? 'has-photo' : ''}`}>
          {url ? (
            <img src={url} alt="Foto del medicamento" />
          ) : (
            <div className="photo-empty">
              <Sparkles size={36} />
              <span>Toma una foto del <strong>frente de la caja</strong> y completaremos los datos automáticamente</span>
            </div>
          )}
        </div>
        <div className="row">
          <PhotoPicker onPick={pick} className="btn btn-primary grow">
            <Camera size={20} aria-hidden="true" /> {url ? 'Tomar otra' : 'Tomar foto'}
          </PhotoPicker>
          <PhotoPicker onPick={pick} camera={false} className="btn btn-tonal grow">
            <ImagePlus size={20} aria-hidden="true" /> Galería
          </PhotoPicker>
          {url && (
            <button
              className="icon-btn outlined"
              onClick={() => patch({ photo: null, _userPhoto: null, _officialPhoto: null })}
              aria-label="Quitar foto"
            >
              <Trash2 size={20} />
            </button>
          )}
        </div>
        {med._officialPhoto && med._userPhoto && <PhotoChooser med={med} set={set} />}
        <OfficialPhotoStatus
          med={med}
          photoSearch={photoSearch}
          busy={['reading', 'searching', 'loading', 'photo'].includes(ident.state)}
          onSearch={() => fetchOfficialPhoto(med)}
        />
      </section>

      <IdentifyPanel
        ident={ident}
        query={query}
        setQuery={setQuery}
        onSearch={(q, origin) => runSearch(q, undefined, origin ? { origin } : undefined)}
        onChoose={choose}
        onRetry={() => (med._userPhoto || med.photo) && identify(med._userPhoto || med.photo)}
        onDismiss={() => setIdent({ state: 'idle' })}
        onUseRead={() => {
          const h = ident.hints || {};
          const formMap = { comprimido: 'tableta', capsula: 'capsula', solucion: 'jarabe', granulado: 'sobre', crema: 'crema', gotas: 'gotas' };
          const upd = {
            name: med.name || h.name || query,
            ...(h.dosage && !med.dosage ? { dosage: h.dosage } : {}),
            ...(formMap[h.formHint] ? { form: formMap[h.formHint] } : {}),
          };
          patch(upd);
          setIdent({ state: 'idle' });
          runAuto({ ...med, ...upd }, h);
        }}
        hasPhoto={Boolean(med._userPhoto || med.photo)}
      />

      <section className="field-group">
        <Field label="Nombre del medicamento" required error={nameError} id="f-name">
          <div className="input-action">
            <input
              id="f-name"
              value={med.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="Ej: Paracetamol"
              autoComplete="off"
              aria-invalid={Boolean(nameError)}
            />
            <button
              type="button"
              className="btn btn-tonal sm"
              onClick={() => runSearch(med.name)}
              disabled={med.name.trim().length < 3}
              aria-label="Buscar información del medicamento"
            >
              <Search size={18} aria-hidden="true" /> Buscar
            </button>
          </div>
        </Field>
        <div className="row">
          <Field label="Principio activo" id="f-active">
            <input id="f-active" value={med.activeIngredient} onChange={(e) => set('activeIngredient', e.target.value)} placeholder="Ej: Acetaminofén" />
          </Field>
          <Field label="Concentración" id="f-dose" small>
            <input id="f-dose" value={med.dosage} onChange={(e) => set('dosage', e.target.value)} placeholder="500 mg" />
          </Field>
        </div>
        <ActiveHelp med={med} auto={auto} />
        <AutoStatus auto={auto} med={med} />
        {auto.state !== 'loading' && <ActiveFill med={med} patch={patch} />}
        <fieldset className="field">
          <legend>Presentación</legend>
          <div className="chips wrap">
            {FORMS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`chip ${med.form === f.id ? 'selected' : ''}`}
                aria-pressed={med.form === f.id}
                onClick={() => set('form', f.id)}
              >
                <FormIcon form={f.id} size={16} /> {f.label}
              </button>
            ))}
          </div>
        </fieldset>
      </section>

      <QuantityFields med={med} patch={patch} />
    </>
  );
}

function QuantityFields({ med, patch }) {
  const unit = unitOf(med);
  const boxes = boxesOf(med);
  const full = (pack, b) => (pack == null ? null : pack * b);
  // Si "me quedan" estaba vacío o igual al total anterior (cajas sin abrir), lo mantenemos igual al nuevo total.
  const followsTotal = med.remaining == null || med.remaining === full(med.packSize, boxes);
  const setPack = (n) => patch({ packSize: n, ...(followsTotal ? { remaining: full(n, boxes) } : {}) });
  const setBoxes = (b) => {
    const nb = Math.max(1, b || 1);
    let remaining = med.remaining;
    if (med.packSize != null) {
      if (followsTotal) remaining = full(med.packSize, nb);
      else remaining = Math.max(0, (med.remaining || 0) + (nb - boxes) * med.packSize); // suma/resta una caja completa
    }
    patch({ boxes: nb, remaining });
  };
  const sizes = (med._packSizes || []).filter((x) => x.n !== med.packSize);
  return (
    <section className="field-group">
      <h2 className="section-title">Cantidad</h2>
      <div className="row qty-row">
        <div className="field">
          <label htmlFor="f-pack">Trae el envase nuevo</label>
          <NumberStepper id="f-pack" label="Cantidad que trae el envase nuevo" value={med.packSize} onChange={setPack} />
        </div>
        <div className="field">
          <label htmlFor="f-boxes">Cajas que tengo</label>
          <NumberStepper id="f-boxes" label="Cajas que tengo" value={boxes} min={1} max={50} onChange={setBoxes} />
        </div>
        <div className="field">
          <label htmlFor="f-left">{boxes > 1 ? 'Me quedan en total' : 'Me quedan'}</label>
          <NumberStepper id="f-left" label="Cantidad que me queda" value={med.remaining} onChange={(n) => patch({ remaining: n })} />
        </div>
      </div>
      {sizes.length > 0 && (
        <div className="pack-suggest">
          <span className="help">Envases disponibles:</span>
          <div className="chips wrap">
            {sizes.slice(0, 6).map((x) => (
              <button key={x.n} type="button" className="chip" onClick={() => { setPack(x.n); patch({ unit: x.unit }); }}>
                {x.n} {x.unit}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="field unit-field">
        <label htmlFor="f-unit">Unidad</label>
        <select id="f-unit" value={unit} onChange={(e) => patch({ unit: e.target.value === defaultUnit(med.form) ? '' : e.target.value })}>
          {[...new Set([unit, ...UNITS])].map((u) => (
            <option key={u} value={u}>{u}</option>
          ))}
        </select>
      </div>
      {boxes > 1 && med.packSize != null && (
        <p className="help">
          {boxes} cajas de {med.packSize} = {boxes * med.packSize} {unit}. Si vencen en fechas distintas, anota la más próxima.
        </p>
      )}
      <p className="help">Desde la ficha del medicamento podrás descontar cada toma con un toque.</p>
    </section>
  );
}

function OfficialPhotoStatus({ med, photoSearch, busy, onSearch }) {
  const { state } = photoSearch;
  if (state === 'loading') {
    return (
      <p className="photo-status" role="status">
        <Loader2 className="spin" size={16} aria-hidden="true" /> Buscando la imagen oficial en internet…
      </p>
    );
  }
  if (state === 'found') {
    return (
      <p className="photo-status ok" role="status">
        <BadgeCheck size={16} aria-hidden="true" />
        {photoSearch.exact
          ? 'Usamos la imagen oficial del envase.'
          : photoSearch.match === 'marca'
            ? 'Usamos una imagen oficial de esta marca; revisa que corresponda a tu presentación.'
            : 'Este producto no tiene foto oficial; usamos la de otra presentación de la misma marca.'}
        {med._userPhoto ? ' Puedes elegir tu foto si prefieres.' : ''}
      </p>
    );
  }
  if ((state === 'none' || state === 'error') && !photoSearch.silent) {
    return (
      <p className="photo-status warn" role="status">
        <CircleAlert size={16} aria-hidden="true" />
        {state === 'error'
          ? photoSearch.error
          : med.photo
            ? 'No encontramos una imagen oficial en internet: se guardará la foto que tomaste.'
            : 'No encontramos una imagen oficial en internet. Toma una foto del envase.'}
      </p>
    );
  }
  if (!med._officialPhoto && med.name.trim().length >= 3 && !busy && state !== 'none') {
    return (
      <button type="button" className="btn btn-outline" onClick={onSearch}>
        <Globe size={18} aria-hidden="true" /> Buscar imagen oficial
      </button>
    );
  }
  return null;
}

function PhotoChooser({ med, set }) {
  const official = usePhotoURL(med._officialPhoto);
  const mine = usePhotoURL(med._userPhoto);
  const options = [
    { key: '_officialPhoto', label: 'Imagen oficial', src: official },
    { key: '_userPhoto', label: 'Mi foto', src: mine },
  ];
  return (
    <div className="photo-chooser" role="radiogroup" aria-label="Imagen a guardar">
      {options.map((o) => {
        const selected = med.photo === med[o.key];
        return (
          <button key={o.key} role="radio" aria-checked={selected} className={`photo-option ${selected ? 'selected' : ''}`} onClick={() => set('photo', med[o.key])}>
            {o.src && <img src={o.src} alt="" />}
            <span>{selected && <Check size={14} aria-hidden="true" />} {o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function IdentifyPanel({ ident, query, setQuery, onSearch, onChoose, onRetry, onDismiss, onUseRead, hasPhoto }) {
  if (ident.state === 'idle') return null;

  if (ident.state === 'reading' || ident.state === 'searching' || ident.state === 'loading' || ident.state === 'photo') {
    const label =
      ident.state === 'reading'
        ? `Leyendo el envase… ${Math.round((ident.progress || 0) * 100)}%`
        : ident.state === 'searching'
          ? ident.origin === 'chile'
            ? `Buscando "${query}" en farmacias de Chile…`
            : `Buscando "${query}" en la base oficial…`
          : ident.state === 'photo'
            ? 'Descargando la foto del producto…'
            : `Descargando la información de ${ident.chosen?.name || 'tu medicamento'}…`;
    return (
      <section className="field-group identify" role="status">
        <div className="identify-head">
          <Loader2 className="spin" size={22} aria-hidden="true" />
          <span>{label}</span>
        </div>
        {ident.state === 'reading' && <div className="progress"><div style={{ width: `${(ident.progress || 0) * 100}%` }} /></div>}
      </section>
    );
  }

  if (ident.state === 'filled') {
    return (
      <section className="field-group identify success" role="status">
        <div className="identify-head">
          <BadgeCheck size={22} aria-hidden="true" />
          <div>
            <strong>¡Listo! Completamos los datos de {ident.chosen?.name}.</strong>
            <p className="help">
              {ident.filledFrom === 'chile'
                ? 'Datos del producto vendido en Chile (registro ISP); lo que faltaba se completó por principio activo. Revisa que coincida con tu caja; puedes editar cualquier campo.'
                : 'Información oficial de CIMA (AEMPS, España). Revisa que coincida con tu caja; puedes editar cualquier campo.'}
              {ident.requiresPrescription ? ' Este medicamento requiere receta.' : ''}
            </p>
          </div>
        </div>
        <button className="text-btn" onClick={() => onSearch(query || ident.chosen?.name)}>
          <RefreshCw size={16} aria-hidden="true" /> No es este, elegir otro
        </button>
      </section>
    );
  }

  return (
    <section className="field-group identify">
      {ident.state === 'error' ? (
        <div className="identify-head warn">
          <CircleAlert size={22} aria-hidden="true" />
          <span>{ident.error}</span>
        </div>
      ) : (
        <h2 className="section-title">
          {ident.results?.some((r) => !r.similar)
            ? '¿Cuál es tu medicamento?'
            : ident.noText
              ? 'No pudimos leer el nombre en la foto'
              : `No encontramos "${query}" en las farmacias`}
        </h2>
      )}

      <form
        className="input-action"
        onSubmit={(e) => {
          e.preventDefault();
          onSearch(query);
        }}
      >
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Nombre o principio activo (ej: ibuprofeno)"
          aria-label="Buscar medicamento"
          enterKeyHint="search"
        />
        <button className="btn btn-primary sm" type="submit" disabled={query.trim().length < 3}>
          <Search size={18} aria-hidden="true" /> Buscar
        </button>
      </form>

      {ident.results?.length > 0 && !ident.results.some((r) => !r.similar) && (
        <p className="help">Productos con un nombre parecido (no son exactamente tu marca):</p>
      )}
      {ident.results?.length > 0 && (
        <ul className="result-list">
          {ident.results.slice(0, 8).map((r) => (
            <li key={r.id}>
              <button className="result" onClick={() => onChoose(r)}>
                <span className="result-thumb">{r.thumb ? <img src={r.thumb} alt="" loading="lazy" /> : <FormIcon form="otro" size={22} />}</span>
                <span className="result-body">
                  <span className="result-name">
                    {r.name} {r.similar && <span className="badge badge-soon">Parecido</span>}
                  </span>
                  <span className="result-meta">{[r.dosage, r.form && r.form.toLowerCase()].filter(Boolean).join(' · ')}</span>
                  <span className="result-lab">
                    {r.source === 'chile' ? [r.store, r.price && `$${Number(r.price).toLocaleString('es-CL')}`, r.lab].filter(Boolean).join(' · ') : r.lab}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {ident.origin === 'chile' ? (
        <p className="help">
          Productos vendidos en Chile (Ahumada y Dr. Simi). ¿No aparece? Prueba con el <strong>principio activo</strong> o{' '}
          <button type="button" className="link-btn" onClick={() => onSearch(query, 'cima')}>
            busca en la base de España
          </button>
          .
        </p>
      ) : hasChileApi() ? (
        <p className="help">
          Resultados de la base de España (CIMA).{' '}
          <button type="button" className="link-btn" onClick={() => onSearch(query, 'chile')}>
            Buscar marcas de Chile
          </button>
        </p>
      ) : (
        <p className="help">
          Estos resultados son de la base de España. Para ver <strong>marcas vendidas en Chile</strong>, configura el servidor
          de farmacias en{' '}
          <button type="button" className="link-btn" onClick={() => navigate('settings')}>
            Ajustes
          </button>
          .
        </p>
      )}
      <div className="row">
        {hasPhoto && ident.state === 'error' && (
          <button className="btn btn-tonal grow" onClick={onRetry}>
            <RefreshCw size={18} aria-hidden="true" /> Reintentar
          </button>
        )}
        <button className="btn btn-outline grow" onClick={ident.hints?.name || query ? onUseRead : onDismiss}>
          {ident.hints?.name || query ? `Usar "${ident.hints?.name || query}"` : 'Completar a mano'}
        </button>
      </div>
      {query.trim().length >= 3 && (
        <a
          className="text-btn"
          href={`https://www.google.com/search?q=${encodeURIComponent(`${query} para qué sirve`)}`}
          target="_blank"
          rel="noreferrer"
        >
          <Globe size={16} aria-hidden="true" /> Buscar "{query}" en Google
        </a>
      )}
    </section>
  );
}

/* ---------------- Paso 2: fecha de vencimiento ---------------- */

function StepExpiry({ med, set }) {
  const [parts, setParts] = useState(() => splitDate(med.expiryDate));
  const [ocr, setOcr] = useState({ state: 'idle' });
  const [scanImage, setScanImage] = useState(null);
  const [lastImage, setLastImage] = useState(null);
  const years = useMemo(() => {
    const y = new Date().getFullYear();
    return Array.from({ length: 16 }, (_, i) => y - 5 + i);
  }, []);
  const daysInMonth = parts.y && parts.m ? new Date(Number(parts.y), Number(parts.m), 0).getDate() : 31;
  const packagePhoto = med._userPhoto || (med._officialPhoto ? null : med.photo);

  const update = (patch) => {
    const p = { ...parts, ...patch };
    setParts(p);
    set('expiryDate', joinDate(p));
  };

  const applyIso = (iso) => {
    setParts(splitDate(iso));
    set('expiryDate', iso);
  };

  const openScanner = async (img, compress = true) => {
    // Para la fecha conservamos más resolución que para la foto del medicamento.
    const prepared = compress ? await compressImage(img, 2400, 0.92) : img;
    setLastImage(prepared);
    setScanImage(prepared);
  };

  const onResult = ({ dates, error }) => {
    setScanImage(null);
    if (error) setOcr({ state: 'error' });
    else if (dates.length) {
      applyIso(dates[0]);
      setOcr({ state: 'found', dates });
    } else setOcr({ state: 'notfound' });
  };

  return (
    <>
      <section className="field-group">
        <h2 className="section-title">Leer la fecha con la cámara</h2>
        <ol className="tips">
          <li>Busca en la caja o el blíster donde dice <strong>VENC.</strong>, <strong>VTO.</strong>, <strong>EXP.</strong> o <strong>CAD.</strong></li>
          <li>Acércate hasta que la fecha se vea grande y nítida, con buena luz y sin reflejos.</li>
          <li>Luego ajusta el recuadro solo sobre la fecha.</li>
        </ol>
        <div className="row">
          <PhotoPicker onPick={(f) => openScanner(f)} className="btn btn-primary grow">
            <ScanText size={20} aria-hidden="true" /> Escanear fecha
          </PhotoPicker>
          {packagePhoto && (
            <button className="btn btn-tonal grow" onClick={() => openScanner(packagePhoto, false)}>
              <Sparkles size={20} aria-hidden="true" /> Usar foto del envase
            </button>
          )}
        </div>

        {ocr.state === 'found' && (
          <div className="ocr-status success" role="status">
            <CalendarCheck size={20} aria-hidden="true" />
            <div>
              <strong>Encontramos {ocr.dates.length > 1 ? 'estas fechas' : 'esta fecha'}.</strong> Confirma que sea la de vencimiento:
              <div className="chips wrap">
                {ocr.dates.slice(0, 4).map((d) => (
                  <button key={d} className={`chip ${med.expiryDate === d ? 'selected' : ''}`} onClick={() => applyIso(d)}>
                    {med.expiryDate === d && <Check size={16} aria-hidden="true" />} {formatDate(d)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
        {(ocr.state === 'notfound' || ocr.state === 'error') && (
          <div className="ocr-status warn" role="status">
            <CircleAlert size={20} aria-hidden="true" />
            <div>
              {ocr.state === 'notfound'
                ? 'No pudimos leer una fecha. Prueba ajustando el recuadro solo sobre la fecha, girando la imagen o con una foto más cercana.'
                : 'No se pudo procesar la imagen.'}{' '}
              También puedes ingresarla manualmente abajo.
              {lastImage && (
                <div className="row" style={{ marginTop: 8 }}>
                  <button className="btn btn-tonal sm" onClick={() => setScanImage(lastImage)}>
                    <RefreshCw size={16} aria-hidden="true" /> Ajustar y reintentar
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="field-group">
        <h2 className="section-title">O ingrésala manualmente</h2>
        <div className="row three">
          <Field label="Mes" id="f-m">
            <select id="f-m" value={parts.m} onChange={(e) => update({ m: e.target.value })}>
              <option value="">Mes</option>
              {MONTHS.map((n, i) => (
                <option key={n} value={i + 1}>{`${String(i + 1).padStart(2, '0')} · ${n.slice(0, 3)}`}</option>
              ))}
            </select>
          </Field>
          <Field label="Año" id="f-y">
            <select id="f-y" value={parts.y} onChange={(e) => update({ y: e.target.value })}>
              <option value="">Año</option>
              {years.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </Field>
          <Field label="Día" id="f-d">
            <select id="f-d" value={parts.d || 'end'} onChange={(e) => update({ d: e.target.value })}>
              <option value="end">Último</option>
              {Array.from({ length: daysInMonth }, (_, i) => (
                <option key={i} value={i + 1}>{i + 1}</option>
              ))}
            </select>
          </Field>
        </div>
        <p className="help">Si el envase solo indica mes y año (ej: 12/2026), se considera válido hasta el último día de ese mes (opción «Último» en Día).</p>

        {med.expiryDate && (
          <div className="date-preview">
            <CalendarCheck size={22} aria-hidden="true" />
            <div>
              <strong>{formatDate(med.expiryDate)}</strong>
              <span className="muted">{relativeExpiry(med.expiryDate)}</span>
            </div>
            <button
              className="text-btn"
              onClick={() => {
                setParts({ y: '', m: '', d: '' });
                set('expiryDate', '');
              }}
            >
              Quitar
            </button>
          </div>
        )}
      </section>

      {scanImage && <DateScanner image={scanImage} onResult={onResult} onClose={() => setScanImage(null)} />}
    </>
  );
}

/* ---------------- Paso 3: información ---------------- */

/** Completa los campos de información vacíos a partir del principio activo escrito. */
const normA = (x) => (x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

/** Aviso bajo "Principio activo": de dónde salió y que se puede corregir a mano. */
function ActiveHelp({ med, auto }) {
  const active = (med.activeIngredient || '').trim();
  if (auto.state === 'loading') return null;
  if (!active && (auto.state === 'none' || auto.state === 'done')) {
    return (
      <p className="help">
        No pudimos detectar el principio activo. Si lo conoces, escríbelo (suele estar bajo el nombre, en la caja) y
        completaremos la información.
      </p>
    );
  }
  if (active && med._autoActive && normA(active) === normA(med._autoActive)) {
    return <p className="help">Detectado automáticamente. Si no es correcto, cámbialo aquí.</p>;
  }
  return null;
}

/**
 * Plan B manual: con el principio activo escrito o corregido por el usuario
 * - completa los campos vacíos,
 * - si se corrigió el detectado, actualiza lo que se había completado automáticamente,
 * - o, si ya hay información, permite reemplazarla (con confirmación).
 */
function ActiveFill({ med, patch, always = false }) {
  const [state, setState] = useState({ step: 'idle' });
  const active = (med.activeIngredient || '').trim();
  const empty = INFO_KEYS.filter((k) => !(med[k] || '').trim());
  const corrected = Boolean(med._autoActive) && normA(active) !== normA(med._autoActive);
  const autoKeys = corrected ? (med._autoFields || []).filter((k) => (med[k] || '').trim()) : [];
  useEffect(() => setState({ step: 'idle' }), [active]);
  if (active.length < 4) return null;

  const mode = corrected && autoKeys.length ? 'update' : empty.length >= (always ? 1 : 2) ? 'fill' : always ? 'replace' : null;
  if (!mode && state.step === 'idle') return null;

  const run = async (targets) => {
    setState({ step: 'loading' });
    try {
      const found = await infoFromActive({ active, dosage: med.dosage, name: med.name.trim() });
      const fill = Object.fromEntries(Object.entries(found).filter(([k, v]) => v && targets.includes(k)));
      const n = Object.keys(fill).length;
      if (n) {
        patch((p) => ({
          ...fill,
          _autoActive: active,
          _autoFields: [...new Set([...(p._autoFields || []), ...Object.keys(fill)])],
        }));
      }
      setState({ step: n ? 'done' : 'none', n });
    } catch (e) {
      setState({ step: 'error', error: e.message });
    }
  };

  if (state.step === 'loading') {
    return (
      <p className="photo-status" role="status">
        <Loader2 className="spin" size={16} aria-hidden="true" /> Buscando información de {active}…
      </p>
    );
  }
  if (state.step === 'done') {
    return (
      <p className="photo-status ok" role="status">
        <BadgeCheck size={16} aria-hidden="true" /> Actualizamos {state.n} {state.n === 1 ? 'campo' : 'campos'} con información de {active}.
        {always ? '' : ' Revísalos en el paso Información.'}
      </p>
    );
  }
  if (state.step === 'none' || state.step === 'error') {
    return (
      <p className="photo-status warn" role="status">
        <CircleAlert size={16} aria-hidden="true" />{' '}
        {state.step === 'error' ? state.error : `No encontramos información de "${active}". Revisa cómo está escrito o completa los campos a mano.`}
      </p>
    );
  }
  if (state.step === 'confirm') {
    return (
      <div className="confirm-box" role="alert">
        <p>Se reemplazará la información actual (para qué sirve, dosis, contraindicaciones…) por la de {active}. Tus notas no cambian.</p>
        <div className="row">
          <button type="button" className="btn btn-outline grow" onClick={() => setState({ step: 'idle' })}>Cancelar</button>
          <button type="button" className="btn btn-primary grow" onClick={() => run(INFO_KEYS)}>Reemplazar</button>
        </div>
      </div>
    );
  }
  if (mode === 'update') {
    return (
      <button type="button" className="btn btn-primary" onClick={() => run([...new Set([...autoKeys, ...empty])])}>
        <RefreshCw size={18} aria-hidden="true" /> Actualizar la información con {active}
      </button>
    );
  }
  if (mode === 'fill') {
    return (
      <button type="button" className="btn btn-outline" onClick={() => run(empty)}>
        <Sparkles size={18} aria-hidden="true" /> Completar información con {active}
      </button>
    );
  }
  return (
    <button type="button" className="text-btn" onClick={() => setState({ step: 'confirm' })}>
      <RefreshCw size={16} aria-hidden="true" /> ¿La información no corresponde? Reemplazarla con la de {active}
    </button>
  );
}

function AutoStatus({ auto, med }) {
  if (auto.state === 'loading') {
    return (
      <p className="photo-status" role="status">
        <Loader2 className="spin" size={16} aria-hidden="true" /> Detectando el principio activo y buscando su información…
      </p>
    );
  }
  // Si el usuario cambió el principio activo detectado, este aviso ya no aplica.
  if (auto.state === 'done' && auto.detected && med && normA(med.activeIngredient) !== normA(auto.active)) return null;
  if (auto.state === 'none' && auto.active && auto.missing?.length) {
    return (
      <p className="photo-status warn" role="status">
        <CircleAlert size={16} aria-hidden="true" />{' '}
        {auto.some
          ? `No encontramos: ${auto.missing.join(', ')}. `
          : `No encontramos información de uso de ${auto.active} en las fuentes disponibles. `}
        Puedes completarlo a mano en el paso Información, por ejemplo con el folleto que viene en la caja.
      </p>
    );
  }
  if (auto.state === 'done') {
    return (
      <p className="photo-status ok" role="status">
        <BadgeCheck size={16} aria-hidden="true" />
        {auto.detected ? `Detectamos el principio activo: ${auto.active}. ` : ''}
        Completamos la información automáticamente; revísala y edita lo que necesites.
      </p>
    );
  }
  return null;
}

function StepInfo({ med, set, patch, auto }) {
  return (
    <section className="field-group">
      <AutoStatus auto={auto} med={med} />
      {auto.state !== 'loading' && (
        <>
          {!(med.activeIngredient || '').trim() && (
            <p className="help">
              Sin principio activo no podemos completar la información automáticamente. Escríbelo en el paso 1 o completa
              los campos a mano.
            </p>
          )}
          <ActiveFill med={med} patch={patch} always />
        </>
      )}
      {med.source && (
        <div className="source-note">
          <BadgeCheck size={18} aria-hidden="true" />
          <span>
            Información obtenida del prospecto oficial ({med.source.name}). Es un resumen: revisa y edita lo que necesites.
          </span>
          {med.prospectoUrl && (
            <a href={med.prospectoUrl} target="_blank" rel="noreferrer" className="text-btn">
              Ver completo <ExternalLink size={14} aria-hidden="true" />
            </a>
          )}
        </div>
      )}
      <Field label="Descripción breve" id="f-desc">
        <textarea id="f-desc" rows={2} value={med.description} onChange={(e) => set('description', e.target.value)} placeholder="Ej: Analgésico y antipirético de uso común" />
      </Field>
      <div className="row">
        <Field label="Categoría" id="f-cat">
          <input id="f-cat" list="cats" value={med.category} onChange={(e) => set('category', e.target.value)} placeholder="Ej: Analgésico" />
          <datalist id="cats">
            {['Analgésico', 'Antibiótico', 'Antiinflamatorio', 'Antialérgico', 'Antiácido', 'Antigripal', 'Vitamina / suplemento', 'Dermatológico', 'Cardiovascular', 'Respiratorio'].map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="Dónde lo guardo" id="f-loc">
          <input id="f-loc" value={med.location} onChange={(e) => set('location', e.target.value)} placeholder="Ej: Botiquín del baño" />
        </Field>
      </div>
      {INFO_FIELDS.map((f) => (
        <Field key={f.key} label={f.label} id={`f-${f.key}`} tone={f.tone}>
          <textarea id={`f-${f.key}`} rows={f.key === 'notes' ? 3 : 5} value={med[f.key]} onChange={(e) => set(f.key, e.target.value)} placeholder={f.placeholder} />
        </Field>
      ))}
      <p className="help">Todos los campos son opcionales.</p>
    </section>
  );
}

function Field({ label, id, required, error, small, tone, children }) {
  return (
    <div className={`field ${small ? 'small' : ''} ${error ? 'has-error' : ''} ${tone === 'warning' ? 'tone-warning' : ''}`}>
      <label htmlFor={id}>
        {label}
        {required && <span className="req" aria-hidden="true"> *</span>}
      </label>
      {children}
      {error && <span className="error-text" role="alert">{error}</span>}
    </div>
  );
}
