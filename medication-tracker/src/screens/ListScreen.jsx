import { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, BriefcaseMedical, Camera, Check, Plus, Search, X } from 'lucide-react';
import { ExpiryBadge, MedThumb, Sheet } from '../components/ui.jsx';
import { expiryStatus, formatDate } from '../lib/dates.js';
import { countByStatus, formLabel, matchesQuery, sortMeds, stockStatus, stockText } from '../lib/meds.js';
import { navigate } from '../lib/router.js';

const FILTERS = [
  { id: 'all', label: 'Todos' },
  { id: 'soon', label: 'Por vencer' },
  { id: 'expired', label: 'Vencidos' },
  { id: 'ok', label: 'Vigentes' },
  { id: 'low', label: 'Quedan pocas' },
];

const SORTS = [
  { id: 'expiry', label: 'Vencen antes' },
  { id: 'name', label: 'Nombre (A–Z)' },
  { id: 'recent', label: 'Agregados recientemente' },
];

function usePersisted(key, initial) {
  const [v, setV] = useState(() => {
    try {
      return sessionStorage.getItem(key) ?? initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(key, v);
    } catch {
      /* sin almacenamiento disponible */
    }
  }, [key, v]);
  return [v, setV];
}

export default function ListScreen({ meds }) {
  const [query, setQuery] = usePersisted('q', '');
  const [filter, setFilter] = usePersisted('filter', 'all');
  const [sort, setSort] = usePersisted('sort', 'expiry');
  const [sortOpen, setSortOpen] = useState(false);
  const [compactFab, setCompactFab] = useState(false);

  useEffect(() => {
    const onScroll = () => setCompactFab(window.scrollY > 80);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const counts = useMemo(
    () => ({ ...countByStatus(meds), low: meds.filter((m) => ['low', 'empty'].includes(stockStatus(m))).length }),
    [meds]
  );
  const visible = useMemo(
    () =>
      sortMeds(
        meds.filter((m) => matchesQuery(m, query) &&
            (filter === 'all' ||
              (filter === 'low' ? ['low', 'empty'].includes(stockStatus(m)) : expiryStatus(m.expiryDate) === filter))),
        sort
      ),
    [meds, query, filter, sort]
  );

  if (meds.length === 0) {
    return (
      <main className="screen">
        <header className="top-bar">
          <h1>Mi botiquín</h1>
        </header>
        <div className="empty">
          <div className="empty-art" aria-hidden="true">
            <BriefcaseMedical size={56} />
          </div>
          <h2>Tu botiquín está vacío</h2>
          <p>Agrega tu primer medicamento tomando una foto del envase. Te avisaremos cuando esté por vencer.</p>
          <button className="btn btn-primary btn-lg" onClick={() => navigate('new')}>
            <Camera size={20} aria-hidden="true" /> Agregar mi primer medicamento
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="screen">
      <header className="top-bar">
        <h1>Mi botiquín</h1>
        <p className="subtitle">
          {counts.all} {counts.all === 1 ? 'medicamento' : 'medicamentos'}
        </p>
      </header>

      <div className="search-wrap">
        <label className="search">
          <Search size={20} aria-hidden="true" />
          <input
            type="search"
            placeholder="Buscar por nombre, uso o principio activo"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Buscar medicamentos"
            enterKeyHint="search"
          />
          {query && (
            <button className="icon-btn sm" onClick={() => setQuery('')} aria-label="Borrar búsqueda">
              <X size={18} />
            </button>
          )}
        </label>
      </div>

      <div className="chips" role="toolbar" aria-label="Filtrar por estado">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            className={`chip chip-${f.id} ${filter === f.id ? 'selected' : ''}`}
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
          >
            {filter === f.id && <Check size={16} aria-hidden="true" />}
            {f.label}
            <span className="chip-count">{counts[f.id]}</span>
          </button>
        ))}
      </div>

      <div className="list-toolbar">
        <span className="muted">
          {visible.length} {visible.length === 1 ? 'resultado' : 'resultados'}
        </span>
        <button className="text-btn" onClick={() => setSortOpen(true)}>
          <ArrowUpDown size={16} aria-hidden="true" /> {SORTS.find((s) => s.id === sort)?.label}
        </button>
      </div>

      {visible.length === 0 ? (
        <div className="empty small">
          <Search size={36} aria-hidden="true" />
          <p>No encontramos medicamentos{query ? ` para "${query}"` : ' con este filtro'}.</p>
          <button
            className="btn btn-tonal"
            onClick={() => {
              setQuery('');
              setFilter('all');
            }}
          >
            Limpiar filtros
          </button>
        </div>
      ) : (
        <ul className="med-list">
          {visible.map((m) => (
            <li key={m.id}>
              <button className="med-card" onClick={() => navigate(`med/${m.id}`)}>
                <MedThumb med={m} />
                <span className="med-card-body">
                  <span className="med-name">{m.name}</span>
                  <span className="med-meta">
                    {[m.dosage, formLabel(m.form)].filter(Boolean).join(' · ')}
                  </span>
                  {stockText(m) && <span className={`med-stock stock-${stockStatus(m)}`}>{stockText(m, { short: true })}</span>}
                  <span className="med-date">{m.expiryDate ? `Vence: ${formatDate(m.expiryDate)}` : 'Sin fecha de vencimiento'}</span>
                </span>
                <ExpiryBadge date={m.expiryDate} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <button
        className={`fab ${compactFab ? 'compact' : ''}`}
        onClick={() => navigate('new')}
        aria-label="Agregar medicamento"
      >
        <Plus size={24} aria-hidden="true" />
        <span className="fab-label">Agregar</span>
      </button>

      {sortOpen && (
        <Sheet title="Ordenar por" onClose={() => setSortOpen(false)}>
          <div className="option-list" role="radiogroup">
            {SORTS.map((s) => (
              <button
                key={s.id}
                role="radio"
                aria-checked={sort === s.id}
                className={`option ${sort === s.id ? 'selected' : ''}`}
                onClick={() => {
                  setSort(s.id);
                  setSortOpen(false);
                }}
              >
                {s.label}
                {sort === s.id && <Check size={20} aria-hidden="true" />}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </main>
  );
}
