import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera, CheckCircle2, ExternalLink, FileText, ImageUp, Keyboard, Loader2, Plus, RotateCcw, ScanText, ShoppingCart, TriangleAlert, X, XCircle,
} from 'lucide-react';
import { MedThumb } from '../components/ui.jsx';
import { readPackageText } from '../lib/ocr.js';
import { matchOwned, parsePrescription, PHARMACIES, pharmacyQuery } from '../lib/prescription.js';
import { stockText } from '../lib/meds.js';
import { formatDate } from '../lib/dates.js';
import { navigate } from '../lib/router.js';

const STORE = 'botiquin-receta';

function loadSaved() {
  try {
    return JSON.parse(localStorage.getItem(STORE)) || null;
  } catch {
    return null;
  }
}

export default function PrescriptionScreen({ meds }) {
  const saved = useMemo(loadSaved, []);
  const [items, setItems] = useState(saved?.items || null); // null = aún no hay receta
  const [savedAt, setSavedAt] = useState(saved?.at || null);
  const [state, setState] = useState({ step: 'idle' }); // idle | reading | error | manual
  const [rawText, setRawText] = useState('');

  useEffect(() => {
    try {
      if (items) localStorage.setItem(STORE, JSON.stringify({ items, at: savedAt }));
      else localStorage.removeItem(STORE);
    } catch {
      /* sin almacenamiento */
    }
  }, [items, savedAt]);

  const readPhoto = async (file) => {
    if (!file) return;
    setState({ step: 'reading', progress: 0 });
    try {
      // Formato de documento (psm 4: columna con líneas de distinto tamaño).
      let { text } = await readPackageText(file, { psm: '4', width: 2000, onProgress: (p) => setState({ step: 'reading', progress: p }) });
      let found = parsePrescription(text);
      if (!found.length) {
        ({ text } = await readPackageText(file, { psm: '11', width: 2000, onProgress: (p) => setState({ step: 'reading', progress: p }) }));
        found = parsePrescription(text);
      }
      setRawText(text);
      if (!found.length) {
        setState({ step: 'error' });
        return;
      }
      setItems(found);
      setSavedAt(new Date().toISOString());
      setState({ step: 'idle' });
    } catch (e) {
      console.error(e);
      setState({ step: 'error' });
    }
  };

  const fromText = () => {
    const found = parsePrescription(rawText).length
      ? parsePrescription(rawText)
      : rawText
          .split(/[\n,;]+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 2)
          .map((name, i) => ({ id: `${Date.now()}-${i}`, name, active: '', dosage: '', instructions: '' }));
    if (!found.length) return;
    setItems(found);
    setSavedAt(new Date().toISOString());
    setState({ step: 'idle' });
  };

  const results = useMemo(() => (items || []).map((it) => ({ item: it, match: matchOwned(it, meds) })), [items, meds]);
  const have = results.filter((r) => r.match?.ok);
  const check = results.filter((r) => r.match && !r.match.ok);
  const missing = results.filter((r) => !r.match);

  const update = (id, patch) => setItems((list) => list.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  const remove = (id) => setItems((list) => list.filter((it) => it.id !== id));
  const add = () => setItems((list) => [...list, { id: `${Date.now()}`, name: '', active: '', dosage: '', instructions: '', editing: true }]);

  return (
    <main className="screen">
      <header className="top-bar">
        <h1>Receta</h1>
        <p className="subtitle">Revisa si ya tienes lo que te recetaron</p>
      </header>

      {state.step === 'reading' && (
        <div className="card ocr-status" role="status">
          <Loader2 className="spin" size={22} aria-hidden="true" />
          <div>
            <strong>Leyendo la receta…</strong>
            <p className="help">Esto puede tardar unos segundos. Todo se procesa en tu teléfono.</p>
          </div>
          <div className="progress"><div style={{ width: `${(state.progress || 0) * 100}%` }} /></div>
        </div>
      )}

      {state.step === 'error' && (
        <div className="card ocr-status warn" role="alert">
          <TriangleAlert size={22} aria-hidden="true" />
          <div>
            <strong>No pudimos reconocer medicamentos</strong>
            <p className="help">
              Prueba con una foto más cercana, con buena luz y la receta plana. Las recetas escritas a mano suelen ser
              difíciles de leer: en ese caso escribe los nombres.
            </p>
          </div>
          <button className="btn btn-tonal sm" onClick={() => setState({ step: 'manual' })}>
            <Keyboard size={16} aria-hidden="true" /> Escribir
          </button>
        </div>
      )}

      {state.step === 'manual' && (
        <section className="card rx-manual">
          <div className="field">
            <label htmlFor="rx-text">Medicamentos de la receta</label>
            <textarea
              id="rx-text"
              rows={5}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={'Uno por línea, por ejemplo:\nAmoxicilina 500 mg\nParacetamol 1 g'}
              autoFocus
            />
          </div>
          <div className="sheet-actions">
            <button className="btn btn-outline" onClick={() => setState({ step: 'idle' })}>Cancelar</button>
            <button className="btn btn-primary" onClick={fromText} disabled={!rawText.trim()}>Revisar</button>
          </div>
        </section>
      )}

      {!items && state.step === 'idle' && <Intro onPhoto={readPhoto} onManual={() => setState({ step: 'manual' })} />}

      {items && state.step !== 'reading' && (
        <>
          <div className="rx-summary">
            <SummaryPill tone="ok" n={have.length} label="Los tienes" />
            <SummaryPill tone="soon" n={check.length} label="Revisar" />
            <SummaryPill tone="expired" n={missing.length} label="Te faltan" />
          </div>

          {results.length === 0 && (
            <div className="empty small">
              <FileText size={32} aria-hidden="true" />
              <p>La lista está vacía.</p>
            </div>
          )}

          <ul className="rx-list">
            {[...missing, ...check, ...have].map(({ item, match }) => (
              <RxItem key={item.id} item={item} match={match} onChange={(p) => update(item.id, p)} onRemove={() => remove(item.id)} />
            ))}
          </ul>

          <div className="rx-footer">
            <button className="btn btn-tonal" onClick={add}>
              <Plus size={18} aria-hidden="true" /> Agregar medicamento a la lista
            </button>
            <button
              className="btn btn-outline"
              onClick={() => {
                setItems(null);
                setRawText('');
                setState({ step: 'idle' });
              }}
            >
              <RotateCcw size={18} aria-hidden="true" /> Leer otra receta
            </button>
            {savedAt && <p className="help center">Receta leída el {formatDate(savedAt.slice(0, 10))}</p>}
          </div>

          <p className="disclaimer">
            <TriangleAlert size={16} aria-hidden="true" />
            Revisa que los nombres y dosis coincidan con tu receta. Ante dudas, consulta a tu médico o farmacéutico.
          </p>
        </>
      )}
    </main>
  );
}

function Intro({ onPhoto, onManual }) {
  const cam = useRef(null);
  const gal = useRef(null);
  return (
    <div className="rx-intro">
      <div className="empty">
        <div className="empty-art" aria-hidden="true">
          <ScanText size={56} />
        </div>
        <h2>Lee tu receta médica</h2>
        <p>
          Toma una foto de la receta: buscaremos cada medicamento en tu botiquín y, si no lo tienes, te mostraremos dónde
          comprarlo en Cruz Verde, Ahumada, Salcobrand y Dr. Simi.
        </p>
        <button className="btn btn-primary btn-lg" onClick={() => cam.current?.click()}>
          <Camera size={20} aria-hidden="true" /> Fotografiar receta
        </button>
        <div className="rx-intro-row">
          <button className="btn btn-tonal" onClick={() => gal.current?.click()}>
            <ImageUp size={18} aria-hidden="true" /> Desde galería
          </button>
          <button className="btn btn-outline" onClick={onManual}>
            <Keyboard size={18} aria-hidden="true" /> Escribir
          </button>
        </div>
        <p className="help">Funciona mejor con recetas impresas o electrónicas. La foto no se guarda ni se envía.</p>
      </div>
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => onPhoto(e.target.files?.[0])} />
      <input ref={gal} type="file" accept="image/*" hidden onChange={(e) => onPhoto(e.target.files?.[0])} />
    </div>
  );
}

function SummaryPill({ tone, n, label }) {
  return (
    <div className={`rx-pill rx-pill-${tone}`}>
      <strong>{n}</strong>
      <span>{label}</span>
    </div>
  );
}

function RxItem({ item, match, onChange, onRemove }) {
  const [editing, setEditing] = useState(Boolean(item.editing) || !item.name);
  const status = !match ? 'missing' : match.ok ? 'have' : 'check';
  const Icon = { have: CheckCircle2, check: TriangleAlert, missing: XCircle }[status];
  const label = { have: 'Lo tienes', check: 'Lo tienes, pero revisa', missing: 'No lo tienes' }[status];

  if (editing) {
    return (
      <li className="card rx-item rx-edit">
        <div className="field">
          <label htmlFor={`rx-n-${item.id}`}>Nombre o principio activo</label>
          <input id={`rx-n-${item.id}`} value={item.name} onChange={(e) => onChange({ name: e.target.value, active: '' })} autoFocus placeholder="Ej: Amoxicilina" />
        </div>
        <div className="field">
          <label htmlFor={`rx-d-${item.id}`}>Concentración (opcional)</label>
          <input id={`rx-d-${item.id}`} value={item.dosage} onChange={(e) => onChange({ dosage: e.target.value })} placeholder="Ej: 500 mg" />
        </div>
        <div className="sheet-actions">
          <button className="btn btn-outline danger" onClick={onRemove}>Quitar</button>
          <button
            className="btn btn-primary"
            disabled={!item.name.trim()}
            onClick={() => {
              onChange({ editing: false });
              setEditing(false);
            }}
          >
            Listo
          </button>
        </div>
      </li>
    );
  }

  const query = pharmacyQuery(item);
  return (
    <li className={`card rx-item rx-${status}`}>
      <div className="rx-head">
        <div className="rx-title">
          <button className="rx-name" onClick={() => setEditing(true)} aria-label={`Editar ${item.name}`}>
            {item.name} {item.dosage && <span className="rx-dose">{item.dosage}</span>}
          </button>
          {item.active && item.active !== item.name && <small className="muted">{item.active}</small>}
          {item.instructions && <small className="rx-instr">{item.instructions}</small>}
        </div>
        <button className="icon-btn sm" onClick={onRemove} aria-label={`Quitar ${item.name} de la lista`}>
          <X size={18} />
        </button>
      </div>

      <p className={`rx-status rx-status-${status}`}>
        <Icon size={18} aria-hidden="true" /> {label}
      </p>

      {match && (
        <button className="rx-owned" onClick={() => navigate(`med/${match.med.id}`)}>
          <MedThumb med={match.med} size={44} />
          <span>
            <strong>{match.med.name}</strong>
            <small>
              {[match.med.dosage, match.med.expiryDate && `vence ${formatDate(match.med.expiryDate)}`, stockText(match.med, { short: true })]
                .filter(Boolean)
                .join(' · ')}
            </small>
            {match.issues.map((s) => (
              <small key={s} className="rx-issue">{s}</small>
            ))}
          </span>
        </button>
      )}

      {status !== 'have' && (
        <div className="rx-buy">
          <p className="rx-buy-title">
            <ShoppingCart size={16} aria-hidden="true" /> Ver precio en farmacias
          </p>
          <div className="rx-pharmacies">
            {PHARMACIES.map((p) => (
              <a key={p.id} className="pharmacy-btn" href={p.url(query)} target="_blank" rel="noreferrer" style={{ '--ph': p.color }}>
                <span className="ph-dot" aria-hidden="true" />
                {p.name}
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            ))}
          </div>
          {!match && (
            <button className="text-btn" onClick={() => navigate(`new/${encodeURIComponent(item.name)}`)}>
              <Plus size={16} aria-hidden="true" /> Ya lo compré: agregar a mi botiquín
            </button>
          )}
        </div>
      )}
    </li>
  );
}
