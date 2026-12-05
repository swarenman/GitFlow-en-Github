import { useEffect, useRef, useState } from 'react';
import { Download, Upload, Moon, Sun, SunMoon, ShieldCheck, Smartphone, ChevronRight, Store, Loader2 } from 'lucide-react';
import { exportBackup, importBackup } from '../lib/db.js';
import { cleanApiUrl, clp, fetchPrices, getPriceApi, setPriceApi } from '../lib/prices.js';

const THEMES = [
  { id: 'system', label: 'Sistema', Icon: SunMoon },
  { id: 'light', label: 'Claro', Icon: Sun },
  { id: 'dark', label: 'Oscuro', Icon: Moon },
];

export function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  else delete root.dataset.theme;
}

export default function SettingsScreen({ meds, onImported, notify }) {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('theme') || 'system';
    } catch {
      return 'system';
    }
  });
  const fileRef = useRef();

  useEffect(() => {
    applyTheme(theme);
    try {
      localStorage.setItem('theme', theme);
    } catch {
      /* sin almacenamiento */
    }
  }, [theme]);

  const doExport = async () => {
    const blob = await exportBackup();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `mis-medicamentos-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    notify('Respaldo descargado');
  };

  const doImport = async (file) => {
    try {
      const n = await importBackup(file);
      await onImported();
      notify(`${n} medicamentos restaurados`);
    } catch (e) {
      notify(e.message || 'No se pudo importar el archivo');
    }
  };

  return (
    <main className="screen">
      <header className="top-bar">
        <h1>Ajustes</h1>
      </header>

      <section className="settings-group">
        <h2 className="group-title">Apariencia</h2>
        <div className="segmented" role="radiogroup" aria-label="Tema">
          {THEMES.map(({ id, label, Icon }) => (
            <button key={id} role="radio" aria-checked={theme === id} className={theme === id ? 'selected' : ''} onClick={() => setTheme(id)}>
              <Icon size={18} aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
      </section>

      <section className="settings-group">
        <h2 className="group-title">Mis datos</h2>
        <div className="card list-card">
          <button className="list-row" onClick={doExport} disabled={!meds.length}>
            <Download size={22} aria-hidden="true" />
            <span>
              <strong>Exportar respaldo</strong>
              <small>Guarda tus {meds.length} medicamentos y fotos en un archivo</small>
            </span>
            <ChevronRight size={20} aria-hidden="true" />
          </button>
          <button className="list-row" onClick={() => fileRef.current.click()}>
            <Upload size={22} aria-hidden="true" />
            <span>
              <strong>Importar respaldo</strong>
              <small>Restaura desde un archivo exportado antes</small>
            </span>
            <ChevronRight size={20} aria-hidden="true" />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) doImport(f);
            }}
          />
        </div>
      </section>

      <PriceServer notify={notify} />

      <section className="settings-group">
        <h2 className="group-title">Acerca de</h2>
        <div className="card list-card">
          <div className="list-row static">
            <ShieldCheck size={22} aria-hidden="true" />
            <span>
              <strong>Privado</strong>
              <small>Tus datos y fotos se guardan solo en este teléfono. No hay cuentas ni servidores.</small>
            </span>
          </div>
          <div className="list-row static">
            <Smartphone size={22} aria-hidden="true" />
            <span>
              <strong>Instalar en el teléfono</strong>
              <small>Android: menú ⋮ del navegador → "Instalar app". iPhone: Compartir → "Agregar a inicio".</small>
            </span>
          </div>
        </div>
      </section>
    </main>
  );
}

function PriceServer({ notify }) {
  const [value, setValue] = useState(getPriceApi);
  const [state, setState] = useState(getPriceApi() ? 'saved' : 'idle'); // idle | testing | saved | error

  const save = async () => {
    const url = cleanApiUrl(value);
    if (!url) {
      setPriceApi('');
      setValue('');
      setState('idle');
      notify('Servidor de precios quitado');
      return;
    }
    setValue(url);
    setState('testing');
    try {
      const data = await fetchPrices('paracetamol', url);
      setPriceApi(url);
      setState('saved');
      const best = data.pharmacies.flatMap((p) => p.items.map((i) => ({ ...i, ph: p.name }))).sort((a, b) => a.price - b.price)[0];
      notify(best ? `Conectado: paracetamol desde ${clp(best.price)} en ${best.ph}` : 'Conectado al servidor de precios');
    } catch {
      setState('error');
    }
  };

  return (
    <section className="settings-group">
      <h2 className="group-title">Precios en farmacias</h2>
      <div className="card price-server">
        <div className="list-row static">
          <Store size={22} aria-hidden="true" />
          <span>
            <strong>Servidor de precios</strong>
            <small>Dirección de tu servidor en Cloudflare para ver precios al leer una receta.</small>
          </span>
        </div>
        <div className="input-action">
          <input
            type="url"
            inputMode="url"
            placeholder="https://precios-botiquin.tu-usuario.workers.dev"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setState('idle');
            }}
            aria-label="Dirección del servidor de precios"
          />
          <button className="btn btn-primary sm" onClick={save} disabled={state === 'testing'}>
            {state === 'testing' ? <Loader2 className="spin" size={16} aria-hidden="true" /> : 'Guardar'}
          </button>
        </div>
        {state === 'saved' && <p className="help ok-text">✓ Conectado. Verás precios en la pestaña Receta.</p>}
        {state === 'error' && (
          <p className="help error-text">No pudimos conectar. Revisa la dirección y que el servidor esté publicado.</p>
        )}
      </div>
    </section>
  );
}
