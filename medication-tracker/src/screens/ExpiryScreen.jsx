import { CalendarCheck } from 'lucide-react';
import { ExpiryBadge, MedThumb } from '../components/ui.jsx';
import { daysUntil, formatDate, relativeExpiry } from '../lib/dates.js';
import { sortMeds } from '../lib/meds.js';
import { navigate } from '../lib/router.js';

const GROUPS = [
  { id: 'expired', title: 'Vencidos', hint: 'Llévalos a un punto limpio o farmacia para desecharlos', test: (d) => d < 0 },
  { id: 'month', title: 'Vencen este mes', test: (d) => d >= 0 && d <= 30 },
  { id: 'quarter', title: 'En los próximos 3 meses', test: (d) => d > 30 && d <= 90 },
  { id: 'later', title: 'Más adelante', test: (d) => d > 90 },
];

export default function ExpiryScreen({ meds }) {
  const sorted = sortMeds(meds.filter((m) => m.expiryDate), 'expiry');
  const noDate = meds.filter((m) => !m.expiryDate);

  return (
    <main className="screen">
      <header className="top-bar">
        <h1>Vencimientos</h1>
        <p className="subtitle">Revisa qué medicamentos debes reponer o desechar</p>
      </header>

      {sorted.length === 0 && (
        <div className="empty">
          <div className="empty-art" aria-hidden="true">
            <CalendarCheck size={56} />
          </div>
          <h2>Sin fechas registradas</h2>
          <p>Cuando agregues fechas de vencimiento a tus medicamentos aparecerán aquí, ordenadas por urgencia.</p>
        </div>
      )}

      {GROUPS.map((g) => {
        const items = sorted.filter((m) => g.test(daysUntil(m.expiryDate)));
        if (!items.length) return null;
        return (
          <section key={g.id} className={`group group-${g.id}`}>
            <h2 className="group-title">
              {g.title} <span className="chip-count">{items.length}</span>
            </h2>
            {g.hint && <p className="help">{g.hint}</p>}
            <ul className="med-list">
              {items.map((m) => (
                <li key={m.id}>
                  <button className="med-card" onClick={() => navigate(`med/${m.id}`)}>
                    <MedThumb med={m} size={48} />
                    <span className="med-card-body">
                      <span className="med-name">{m.name}</span>
                      <span className="med-meta">{formatDate(m.expiryDate)} · {relativeExpiry(m.expiryDate)}</span>
                    </span>
                    <ExpiryBadge date={m.expiryDate} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {noDate.length > 0 && (
        <section className="group">
          <h2 className="group-title">
            Sin fecha <span className="chip-count">{noDate.length}</span>
          </h2>
          <ul className="med-list">
            {noDate.map((m) => (
              <li key={m.id}>
                <button className="med-card" onClick={() => navigate(`edit/${m.id}`)}>
                  <MedThumb med={m} size={48} />
                  <span className="med-card-body">
                    <span className="med-name">{m.name}</span>
                    <span className="med-meta link">Agregar fecha de vencimiento</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
