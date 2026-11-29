import { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, Camera, Check, ImagePlus, Loader2, ScanText, Trash2, CalendarCheck, Sparkles,
} from 'lucide-react';
import { FormIcon, usePhotoURL } from '../components/ui.jsx';
import { compressImage } from '../lib/image.js';
import { readExpiryFromImage } from '../lib/ocr.js';
import { formatDate, relativeExpiry } from '../lib/dates.js';
import { emptyMed, FORMS, INFO_FIELDS } from '../lib/meds.js';
import { goBack } from '../lib/router.js';

const STEPS = ['Foto y nombre', 'Vencimiento', 'Información'];
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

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

export default function FormScreen({ initial, onSave }) {
  const editing = Boolean(initial);
  const [med, setMed] = useState(() => ({ ...emptyMed(), ...initial }));
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setMed((p) => ({ ...p, [k]: v }));

  const nameError = touched && !med.name.trim() ? 'Escribe el nombre del medicamento' : '';

  const next = () => {
    if (step === 0 && !med.name.trim()) {
      setTouched(true);
      document.getElementById('f-name')?.focus();
      return;
    }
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
    await onSave({ ...med, name: med.name.trim() });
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
        {step === 0 && <StepPhoto med={med} set={set} nameError={nameError} />}
        {step === 1 && <StepExpiry med={med} set={set} />}
        {step === 2 && <StepInfo med={med} set={set} />}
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

/* ---------------- Paso 1: foto + datos básicos ---------------- */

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

function StepPhoto({ med, set, nameError }) {
  const url = usePhotoURL(med.photo);
  const pick = async (file) => set('photo', await compressImage(file));

  return (
    <>
      <section className="field-group">
        <h2 className="section-title">Foto del medicamento</h2>
        <div className={`photo-box ${url ? 'has-photo' : ''}`}>
          {url ? (
            <img src={url} alt="Foto del medicamento" />
          ) : (
            <div className="photo-empty">
              <FormIcon form={med.form} size={40} />
              <span>Toma una foto clara del envase para reconocerlo rápido</span>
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
            <button className="icon-btn outlined" onClick={() => set('photo', null)} aria-label="Quitar foto">
              <Trash2 size={20} />
            </button>
          )}
        </div>
      </section>

      <section className="field-group">
        <Field label="Nombre del medicamento" required error={nameError} id="f-name">
          <input
            id="f-name"
            value={med.name}
            onChange={(e) => set('name', e.target.value)}
            placeholder="Ej: Paracetamol"
            autoComplete="off"
            aria-invalid={Boolean(nameError)}
          />
        </Field>
        <div className="row">
          <Field label="Principio activo" id="f-active">
            <input id="f-active" value={med.activeIngredient} onChange={(e) => set('activeIngredient', e.target.value)} placeholder="Ej: Acetaminofén" />
          </Field>
          <Field label="Concentración" id="f-dose" small>
            <input id="f-dose" value={med.dosage} onChange={(e) => set('dosage', e.target.value)} placeholder="500 mg" />
          </Field>
        </div>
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
    </>
  );
}

/* ---------------- Paso 2: fecha de vencimiento ---------------- */

function StepExpiry({ med, set }) {
  const [parts, setParts] = useState(() => splitDate(med.expiryDate));
  const [ocr, setOcr] = useState({ state: 'idle' });
  const years = useMemo(() => {
    const y = new Date().getFullYear();
    return Array.from({ length: 16 }, (_, i) => y - 5 + i);
  }, []);
  const daysInMonth = parts.y && parts.m ? new Date(Number(parts.y), Number(parts.m), 0).getDate() : 31;

  const update = (patch) => {
    const p = { ...parts, ...patch };
    setParts(p);
    set('expiryDate', joinDate(p));
  };

  const applyIso = (iso) => {
    setParts(splitDate(iso));
    set('expiryDate', iso);
  };

  const scan = async (image) => {
    setOcr({ state: 'loading', progress: 0 });
    try {
      const src = image instanceof Blob ? await compressImage(image, 2000, 0.92) : image;
      const { dates } = await readExpiryFromImage(src, (p) => setOcr({ state: 'loading', progress: p }));
      if (dates.length) {
        applyIso(dates[0]);
        setOcr({ state: 'found', dates });
      } else setOcr({ state: 'notfound' });
    } catch (e) {
      console.error(e);
      setOcr({ state: 'error' });
    }
  };

  return (
    <>
      <section className="field-group">
        <h2 className="section-title">Leer la fecha con la cámara</h2>
        <p className="help">
          Enfoca de cerca la zona donde dice <strong>VENC.</strong>, <strong>VTO.</strong>, <strong>EXP.</strong> o <strong>CAD.</strong>, con buena luz.
        </p>
        <div className="row">
          <PhotoPicker onPick={scan} className="btn btn-primary grow">
            <ScanText size={20} aria-hidden="true" /> Escanear fecha
          </PhotoPicker>
          {med.photo && (
            <button className="btn btn-tonal grow" onClick={() => scan(med.photo)} disabled={ocr.state === 'loading'}>
              <Sparkles size={20} aria-hidden="true" /> Usar foto del envase
            </button>
          )}
        </div>

        {ocr.state === 'loading' && (
          <div className="ocr-status" role="status">
            <Loader2 className="spin" size={20} aria-hidden="true" />
            <span>Leyendo la fecha… {Math.round((ocr.progress || 0) * 100)}%</span>
            <div className="progress"><div style={{ width: `${(ocr.progress || 0) * 100}%` }} /></div>
          </div>
        )}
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
        {ocr.state === 'notfound' && (
          <p className="ocr-status warn" role="status">No pudimos leer una fecha. Intenta con una foto más cercana o ingrésala manualmente.</p>
        )}
        {ocr.state === 'error' && (
          <p className="ocr-status warn" role="status">No se pudo procesar la imagen . Ingresa la fecha manualmente.</p>
        )}
      </section>

      <section className="field-group">
        <h2 className="section-title">O ingrésala manualmente</h2>
        <div className="row three">
          <Field label="Mes" id="f-m">
            <select id="f-m" value={parts.m} onChange={(e) => update({ m: e.target.value })}>
              <option value="">Mes</option>
              {MONTHS.map((n, i) => (
                <option key={n} value={i + 1}>{n}</option>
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
    </>
  );
}

/* ---------------- Paso 3: información ---------------- */

function StepInfo({ med, set }) {
  return (
    <section className="field-group">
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
          <textarea id={`f-${f.key}`} rows={3} value={med[f.key]} onChange={(e) => set(f.key, e.target.value)} placeholder={f.placeholder} />
        </Field>
      ))}
      <p className="help">Puedes copiar esta información del prospecto (el papel que viene en la caja). Todos los campos son opcionales.</p>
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
