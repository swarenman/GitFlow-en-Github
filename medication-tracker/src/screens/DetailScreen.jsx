import { useState } from 'react';
import {
  ArrowLeft, Pencil, Trash2, Share2, Info, BadgeCheck, ExternalLink, Target, ClipboardList, TriangleAlert, Activity, StickyNote, MapPin, FlaskConical,
} from 'lucide-react';
import { Accordion, ExpiryBadge, FormIcon, Sheet, usePhotoURL } from '../components/ui.jsx';
import { formatDate } from '../lib/dates.js';
import { formLabel } from '../lib/meds.js';
import { goBack, navigate } from '../lib/router.js';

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

export default function DetailScreen({ med, onDelete }) {
  const photo = usePhotoURL(med.photo);
  const [confirm, setConfirm] = useState(false);
  const [zoom, setZoom] = useState(false);
  const filled = SECTIONS.filter((s) => med[s.key]?.trim());

  const share = async () => {
    const text = [
      `💊 ${med.name}${med.dosage ? ` ${med.dosage}` : ''}`,
      med.expiryDate && `Vence: ${formatDate(med.expiryDate)}`,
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
          </div>
          {med.prospectoUrl && (
            <a className="btn btn-tonal sm" href={med.prospectoUrl} target="_blank" rel="noreferrer">
              Prospecto <ExternalLink size={14} aria-hidden="true" />
            </a>
          )}
        </div>
      )}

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
