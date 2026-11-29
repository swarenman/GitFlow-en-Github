import { useEffect, useState } from 'react';
import {
  Pill, Tablets, Droplet, Droplets, Syringe, Wind, Package, FlaskConical,
  CircleCheck, Clock, OctagonAlert, CalendarX, ChevronDown, X,
} from 'lucide-react';
import { expiryStatus, formatDate, relativeExpiry } from '../lib/dates.js';

const FORM_ICONS = {
  tableta: Tablets, capsula: Pill, jarabe: FlaskConical, gotas: Droplets, crema: Droplet,
  inyeccion: Syringe, inhalador: Wind, sobre: Package, otro: Pill,
};

export function FormIcon({ form, size = 24 }) {
  const Icon = FORM_ICONS[form] || Pill;
  return <Icon size={size} aria-hidden="true" />;
}

/** URL temporal para mostrar una foto guardada como Blob. */
export function usePhotoURL(blob) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!blob) return setUrl(null);
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

export function MedThumb({ med, size = 56 }) {
  const url = usePhotoURL(med.photo);
  return (
    <div className="thumb" style={{ width: size, height: size }}>
      {url ? <img src={url} alt="" /> : <FormIcon form={med.form} size={size * 0.45} />}
    </div>
  );
}

const STATUS = {
  ok: { label: 'Vigente', Icon: CircleCheck },
  soon: { label: 'Por vencer', Icon: Clock },
  expired: { label: 'Vencido', Icon: OctagonAlert },
  none: { label: 'Sin fecha', Icon: CalendarX },
};

export function ExpiryBadge({ date, large = false }) {
  const status = expiryStatus(date);
  const { label, Icon } = STATUS[status];
  const text = large ? relativeExpiry(date) : label;
  return (
    <span
      className={`badge badge-${status} ${large ? 'badge-lg' : ''}`}
      aria-label={date ? `${label}. ${relativeExpiry(date)}, ${formatDate(date)}` : label}
    >
      <Icon size={large ? 18 : 14} aria-hidden="true" />
      {text}
    </span>
  );
}

export function Accordion({ title, icon, tone = 'neutral', defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={`accordion tone-${tone} ${open ? 'open' : ''}`}>
      <button className="accordion-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="accordion-icon">{icon}</span>
        <span className="accordion-title">{title}</span>
        <ChevronDown className="chev" size={20} aria-hidden="true" />
      </button>
      {open && <div className="accordion-body">{children}</div>}
    </section>
  );
}

export function Sheet({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="scrim" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" aria-hidden="true" />
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Cerrar">
            <X size={22} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Snackbar({ message, actionLabel, onAction, onDone }) {
  useEffect(() => {
    const t = setTimeout(onDone, 5000);
    return () => clearTimeout(t);
  }, [message, onDone]);
  return (
    <div className="snackbar" role="status">
      <span>{message}</span>
      {actionLabel && (
        <button onClick={() => { onAction(); onDone(); }}>{actionLabel}</button>
      )}
    </div>
  );
}
