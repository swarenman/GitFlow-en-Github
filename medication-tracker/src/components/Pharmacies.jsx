import { useEffect, useState } from 'react';
import { ExternalLink, Loader2, ShoppingCart } from 'lucide-react';
import { PHARMACIES } from '../lib/prescription.js';
import { clp, fetchPrices, getPriceApi } from '../lib/prices.js';
import { navigate } from '../lib/router.js';

export function PharmacyLinks({ query, only }) {
  const list = only ? PHARMACIES.filter((p) => only.includes(p.id)) : PHARMACIES;
  if (!list.length) return null;
  return (
    <div className="rx-pharmacies">
      {list.map((p) => (
        <a key={p.id} className="pharmacy-btn" href={p.url(query)} target="_blank" rel="noreferrer" style={{ '--ph': p.color }}>
          <span className="ph-dot" aria-hidden="true" />
          {p.name}
          <ExternalLink size={14} aria-hidden="true" />
        </a>
      ))}
    </div>
  );
}

export function PharmacyPrices({ query }) {
  const api = getPriceApi();
  const [state, setState] = useState({ loading: Boolean(api) });

  useEffect(() => {
    if (!api) return undefined;
    let alive = true;
    setState({ loading: true });
    fetchPrices(query)
      .then((data) => alive && setState({ data }))
      .catch(() => alive && setState({ error: true }));
    return () => {
      alive = false;
    };
  }, [api, query]);

  if (!api || state.error) {
    return (
      <>
        <p className="rx-buy-title">
          <ShoppingCart size={16} aria-hidden="true" /> Ver precio en farmacias
        </p>
        {state.error && <p className="help">No pudimos obtener los precios ahora. Míralos en cada farmacia:</p>}
        <PharmacyLinks query={query} />
        {!api && (
          <button className="text-btn" onClick={() => navigate('settings')}>
            Ver precios aquí mismo: configurar en Ajustes
          </button>
        )}
      </>
    );
  }

  if (state.loading) {
    return (
      <p className="rx-buy-title" role="status">
        <Loader2 className="spin" size={16} aria-hidden="true" /> Buscando precios en farmacias…
      </p>
    );
  }

  const groups = state.data.pharmacies.filter((p) => p.items.length);
  // "Más barato" solo entre productos equivalentes (mismo nombre y dosis exacta).
  const cheapest = Math.min(...groups.flatMap((p) => p.items.filter((i) => i.match).map((i) => i.price)));
  const withoutPrice = state.data.pharmacies.filter((p) => !p.items.length).map((p) => p.id);

  return (
    <>
      <p className="rx-buy-title">
        <ShoppingCart size={16} aria-hidden="true" /> Precios en farmacias
      </p>
      {groups.map((g) => {
        const ph = PHARMACIES.find((p) => p.id === g.id) || {};
        return (
          <div key={g.id} className="price-group" style={{ '--ph': ph.color }}>
            <div className="price-group-head">
              <span className="ph-dot" aria-hidden="true" />
              <strong>{g.name}</strong>
              <a href={ph.url ? ph.url(query) : g.searchUrl} target="_blank" rel="noreferrer">
                Ver todo <ExternalLink size={12} aria-hidden="true" />
              </a>
            </div>
            {g.items.slice(0, 2).map((it) => (
              <a key={it.url} className="price-item" href={it.url} target="_blank" rel="noreferrer">
                <span className="price-thumb">{it.image ? <img src={it.image} alt="" loading="lazy" /> : null}</span>
                <span className="price-name">{it.name}</span>
                <span className="price-amount">
                  {it.match && it.price === cheapest && <span className="best">Más barato</span>}
                  <strong>{clp(it.price)}</strong>
                  {it.listPrice && <s>{clp(it.listPrice)}</s>}
                </span>
              </a>
            ))}
          </div>
        );
      })}
      {groups.length === 0 && <p className="help">No encontramos precios para “{query}”. Búscalo en cada farmacia:</p>}
      {withoutPrice.length > 0 && groups.length > 0 && <p className="help">Precio no disponible aquí, míralo en:</p>}
      <PharmacyLinks query={query} only={withoutPrice} />
    </>
  );
}
