import { useState } from 'react';
import {
  ArrowLeft, Loader2, Sparkles, Pencil, Trash2, Share2, Info, BadgeCheck, ExternalLink, Target, ClipboardList, TriangleAlert, Activity, StickyNote, MapPin, FlaskConical, Minus, Plus, PackagePlus, Boxes, ShoppingCart,
} from 'lucide-react';
import { Accordion, ExpiryBadge, FormIcon, Sheet, usePhotoURL } from '../components/ui.jsx';
import { formatDate } from '../lib/dates.js';
import { boxesOf, boxText, capacityOf, formLabel, stockStatus, stockText, unitOf } from '../lib/meds.js';
import { goBack, navigate } from '../lib/router.js';
import { autoComplete } from '../lib/autofill.js';
import { INFO_KEYS } from '../lib/chile.js';
import { PharmacyLinks, PharmacyPrices } from '../components/Pharmacies.jsx';
import { getPriceApi } from '../lib/prices.js';

const ICONS = {
  uses: Target, posology: ClipboardList, contraindications: TriangleAlert, sideEffects: Activity, notes: StickyNote,
};
const SECTIONS = [
  { key: 'uses', title: 'Para qué sirve', tone: 'primary' },
  { key: 'posology', title: 'Cómo tomarlo', tone: 'primary' },
  { key: 'contraindications', title: 'Contraindicaciones', tone: 'warning' },
  { key: 'sideEffects', title: 'Efectos secundarios', tone: 'neutral' },
  { key: 'notes', title: 'Notas', tone: 'neutral' },
];

export default function DetailScreen({ med, onDelete, onUpdate }) {
  const photo = usePhotoURL(med.photo);
  const [confirm, setConfirm] = useState(false);
  const [zoom, setZoom] = useState(false);
  const filled = SECTIONS.filter((s) => med[s.key]?.trim());
  const [auto, setAuto] = useState('idle');
  const missing = !med.activeIngredient?.trim() || INFO_KEYS.some((k) => !med[k]?.trim());
  const runAuto = async () => {
    setAuto('loading');
    try {
      const { update } = await autoComplete(med);
      if (Object.keys(update).length) {
        await onUpdate({ ...med, ...update });
        setAuto('done');
      } else setAuto('none');
    } catch {
      setAuto('none');
    }
  };

  const share = async () => {
    const text = [
      `💊 ${med.name}${med.dosage ? ` ${med.dosage}` : ''}`,
      med.expiryDate && `Vence: ${formatDate(med.expiryDate)}`,
      stockText(med),
      ...filled.map((s) => `${s.title}: ${med[s.key]}`),
    ]
      .filter(Boolean)
      .join('\n');
    try {
      if (navigator.share) await navigator.share({ title: med.name, text });
      else await navigator.clipboard.writeText(text);
    } catch {
      /* el usuario canceló */
    }
  };

  return (
    <main className="screen detail">
      <header className="top-bar sticky small-bar">
        <button className="icon-btn" onClick={() => goBack()} aria-label="Volver">
          <ArrowLeft size={24} />
        </button>
        <span className="top-bar-title">{med.name}</span>
        <button className="icon-btn" onClick={share} aria-label="Compartir">
          <Share2 size={22} />
        </button>
      </header>

      <div className="hero">
        {photo ? (
          <button className="hero-photo" onClick={() => setZoom(true)} aria-label="Ver foto ampliada">
            <img src={photo} alt={`Foto de ${med.name}`} />
          </button>
        ) : (
          <div className="hero-photo placeholder">
            <FormIcon form={med.form} size={64} />
          </div>
        )}
        <h1 className="hero-name">{med.name}</h1>
        <p className="hero-meta">
          {[med.activeIngredient, med.dosage, formLabel(med.form)].filter(Boolean).join(' · ')}
        </p>
        <ExpiryBadge date={med.expiryDate} large />
        {med.expiryDate && <p className="muted">Fecha de vencimiento: {formatDate(med.expiryDate)}</p>}
      </div>

      <div className="quick-actions">
        <button className="btn btn-tonal" onClick={() => navigate(`edit/${med.id}`)}>
          <Pencil size={18} aria-hidden="true" /> Editar
        </button>
        <button className="btn btn-outline danger" onClick={() => setConfirm(true)}>
          <Trash2 size={18} aria-hidden="true" /> Eliminar
        </button>
      </div>

      <StockCard med={med} onUpdate={onUpdate} />

      {(med.description || med.category || med.location) && (
        <div className="card info-card">
          {med.description && <p className="description">{med.description}</p>}
          <dl className="facts">
            {med.category && (
              <div>
                <dt><FlaskConical size={16} aria-hidden="true" /> Categoría</dt>
                <dd>{med.category}</dd>
              </div>
            )}
            {med.location && (
              <div>
                <dt><MapPin size={16} aria-hidden="true" /> Dónde lo guardo</dt>
                <dd>{med.location}</dd>
              </div>
            )}
          </dl>
        </div>
      )}

      {missing && navigator.onLine && auto !== 'done' && (
        <div className="card auto-card">
          {auto === 'loading' ? (
            <p className="photo-status" role="status">
              <Loader2 className="spin" size={16} aria-hidden="true" /> Detectando el principio activo y buscando su información…
            </p>
          ) : auto === 'none' ? (
            <p className="photo-status warn" role="status">
              <Info size={16} aria-hidden="true" /> No encontramos más información automáticamente. Puedes completarla en Editar.
            </p>
          ) : (
            <button className="btn btn-tonal" onClick={runAuto}>
              <Sparkles size={18} aria-hidden="true" /> Completar información automáticamente
            </button>
          )}
        </div>
      )}
      {auto === 'done' && (
        <p className="photo-status ok auto-done" role="status">
          <BadgeCheck size={16} aria-hidden="true" /> Información completada automáticamente. Revísala y edita lo que necesites.
        </p>
      )}

      <div className="sections">
        {filled.length === 0 ? (
          <div className="card empty small">
            <Info size={28} aria-hidden="true" />
            <p>Aún no agregaste información de uso, dosis ni contraindicaciones.</p>
            <button className="btn btn-tonal" onClick={() => navigate(`edit/${med.id}`)}>
              Completar información
            </button>
          </div>
        ) : (
          filled.map((s, i) => {
            const Icon = ICONS[s.key];
            return (
              <Accordion key={s.key} title={s.title} tone={s.tone} icon={<Icon size={20} />} defaultOpen={i < 2 || s.key === 'contraindications'}>
                <p className="prewrap">{med[s.key]}</p>
              </Accordion>
            );
          })
        )}
      </div>

      {(med.prospectoUrl || med.source) && (
        <div className="card source-card">
          <BadgeCheck size={20} aria-hidden="true" />
          <div>
            <strong>Fuente: {med.source?.name || 'prospecto oficial'}</strong>
            {med.officialName && <small>{med.officialName}{med.source?.lab ? ` · ${med.source.lab}` : ''}</small>}
            {med.source?.registro && <small>Registro ISP: {med.source.registro}</small>}
          </div>
          {med.prospectoUrl ? (
            <a className="btn btn-tonal sm" href={med.prospectoUrl} target="_blank" rel="noreferrer">
              Prospecto <ExternalLink size={14} aria-hidden="true" />
            </a>
          ) : (
            med.source?.url && (
              <a className="btn btn-tonal sm" href={med.source.url} target="_blank" rel="noreferrer">
                Ver producto <ExternalLink size={14} aria-hidden="true" />
              </a>
            )
          )}
        </div>
      )}

      <BuyAgain med={med} />

      <p className="disclaimer">
        <Info size={16} aria-hidden="true" />
        Información de referencia personal. No reemplaza el prospecto ni la indicación de tu médico o farmacéutico.
      </p>

      {confirm && (
        <Sheet title="¿Eliminar medicamento?" onClose={() => setConfirm(false)}>
          <p className="sheet-text">
            Se eliminará <strong>{med.name}</strong> de tu botiquín. Podrás deshacerlo durante unos segundos.
          </p>
          <div className="sheet-actions">
            <button className="btn btn-outline" onClick={() => setConfirm(false)}>Cancelar</button>
            <button className="btn btn-danger" onClick={() => onDelete(med)}>
              <Trash2 size={18} aria-hidden="true" /> Eliminar
            </button>
          </div>
        </Sheet>
      )}

      {zoom && photo && (
        <div className="lightbox" onClick={() => setZoom(false)} role="dialog" aria-label="Foto ampliada">
          <img src={photo} alt={`Foto de ${med.name}`} />
        </div>
      )}
    </main>
  );
}

const normQ = (x) => (x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Comprar de nuevo: links a las farmacias (y precios, si hay servidor configurado). */
function BuyAgain({ med }) {
  const dose = (med.dosage || '').replace(/\s+/g, '');
  const byName = [med.name.trim(), dose].filter(Boolean).join(' ');
  const active = (med.activeIngredient || '').trim();
  // Por principio activo aparecen otras marcas y genéricos (suelen ser más baratos).
  const byActive = active && !normQ(med.name).includes(normQ(active)) ? [active, dose].filter(Boolean).join(' ') : '';
  const [query, setQuery] = useState(byName);
  const [prices, setPrices] = useState(false);
  const status = stockStatus(med);
  const hasApi = Boolean(getPriceApi());
  if (!med.name.trim()) return null;
  return (
    <section className={`card buy-card${status === 'empty' || status === 'low' ? ' buy-urgent' : ''}`} aria-label="Comprar de nuevo">
      <h2 className="buy-title">
        <ShoppingCart size={20} aria-hidden="true" /> {status === 'empty' ? 'Se te acabó: cotiza en farmacias' : 'Comprar de nuevo'}
      </h2>
      {byActive && (
        <div className="chips wrap" role="group" aria-label="Buscar por">
          <button type="button" className={`chip${query === byName ? ' selected' : ''}`} aria-pressed={query === byName} onClick={() => setQuery(byName)}>
            {med.name.trim()}
          </button>
          <button type="button" className={`chip${query === byActive ? ' selected' : ''}`} aria-pressed={query === byActive} onClick={() => setQuery(byActive)}>
            {active} (otras marcas)
          </button>
        </div>
      )}
      {prices ? (
        <PharmacyPrices query={query} />
      ) : (
        <>
          <p className="help">Busca “{query}” en:</p>
          <PharmacyLinks query={query} />
          {hasApi ? (
            <button type="button" className="btn btn-tonal" onClick={() => setPrices(true)}>
              <ShoppingCart size={18} aria-hidden="true" /> Ver precios aquí
            </button>
          ) : (
            <button type="button" className="text-btn" onClick={() => navigate('settings')}>
              Ver precios aquí mismo: configurar el servidor de precios en Ajustes
            </button>
          )}
        </>
      )}
    </section>
  );
}

function StockCard({ med, onUpdate }) {
  const status = stockStatus(med);
  const hasPack = med.packSize !== null && med.packSize !== undefined && med.packSize !== '';
  if (status === 'none' && !hasPack) {
    return (
      <button className="card stock-card empty-stock" onClick={() => navigate(`edit/${med.id}`)}>
        <Boxes size={22} aria-hidden="true" />
        <span>
          <strong>Agregar cantidad</strong>
          <small>Lleva la cuenta de lo que te queda ({unitOf(med)})</small>
        </span>
        <Plus size={20} aria-hidden="true" />
      </button>
    );
  }
  const remaining = status === 'none' ? null : Number(med.remaining);
  const boxes = boxesOf(med);
  const capacity = capacityOf(med);
  const pct = hasPack && remaining !== null ? Math.max(0, Math.min(100, (remaining / capacity) * 100)) : null;
  // Las cajas se recalculan con lo que queda: al terminar una caja, deja de contarse.
  const change = (n) => {
    const r = Math.max(0, n);
    const pack = Number(med.packSize);
    const nb = hasPack && pack > 0 ? Math.max(1, Math.ceil(r / pack)) : med.boxes;
    onUpdate({ ...med, remaining: r, boxes: nb });
  };
  const detail = boxText(med);
  return (
    <section className={`card stock-card stock-${status}`} aria-label="Cantidad">
      <div className="stock-head">
        <Boxes size={20} aria-hidden="true" />
        <span className="stock-title">Cantidad</span>
        {status === 'low' && <span className="badge badge-soon">Quedan pocas</span>}
        {status === 'empty' && <span className="badge badge-expired">Se acabó</span>}
      </div>
      <p className="stock-count" aria-live="polite">
        <strong>{remaining ?? '—'}</strong>
        <span>
          {hasPack ? ` de ${capacity} ` : ' '}
          {unitOf(med)}
          {boxes > 1 ? ` · ${boxes} cajas` : ''}
        </span>
      </p>
      {detail && <p className="stock-detail">{detail}</p>}
      {pct !== null && (
        <div className="stock-bar" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ width: `${pct}%` }} />
        </div>
      )}
      <div className="stock-actions">
        <button className="btn btn-primary" onClick={() => change((remaining ?? 0) - 1)} disabled={!remaining}>
          <Minus size={18} aria-hidden="true" /> Tomé 1
        </button>
        <button className="btn btn-tonal" onClick={() => change((remaining ?? 0) + 1)} aria-label="Sumar una unidad">
          <Plus size={18} aria-hidden="true" /> 1
        </button>
        {hasPack && (
          <button className="btn btn-outline" onClick={() => change((remaining ?? 0) + Number(med.packSize))}>
            <PackagePlus size={18} aria-hidden="true" /> Compré otra caja
          </button>
        )}
      </div>
    </section>
  );
}
