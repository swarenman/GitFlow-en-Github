import { useCallback, useEffect, useState } from 'react';
import { BriefcaseMedical, CalendarClock, ScanText, Settings } from 'lucide-react';
import { deleteMed, getAllMeds, saveMed } from './lib/db.js';
import { Snackbar } from './components/ui.jsx';
import ListScreen from './screens/ListScreen.jsx';
import DetailScreen from './screens/DetailScreen.jsx';
import FormScreen from './screens/FormScreen.jsx';
import ExpiryScreen from './screens/ExpiryScreen.jsx';
import SettingsScreen from './screens/SettingsScreen.jsx';
import PrescriptionScreen from './screens/PrescriptionScreen.jsx';
import { navigate, parseHash } from './lib/router.js';

export default function App() {
  const [route, setRoute] = useState(parseHash);
  const [meds, setMeds] = useState(null);
  const [snack, setSnack] = useState(null);

  const reload = useCallback(async () => setMeds(await getAllMeds()), []);

  useEffect(() => {
    reload();
    const onHash = () => {
      setRoute(parseHash());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [reload]);

  const handleSave = async (med) => {
    const saved = await saveMed(med);
    await reload();
    setSnack({ message: med.id ? 'Cambios guardados' : 'Medicamento agregado' });
    navigate(`med/${saved.id}`, true);
  };

  // Cambios rápidos desde la ficha (ej: descontar una toma) sin salir de la pantalla.
  const handleQuickUpdate = async (med) => {
    setMeds((list) => list.map((m) => (m.id === med.id ? { ...med } : m)));
    await saveMed(med);
    await reload();
  };

  const handleDelete = async (med) => {
    await deleteMed(med.id);
    await reload();
    navigate('home', true);
    setSnack({
      message: `"${med.name}" eliminado`,
      actionLabel: 'Deshacer',
      onAction: async () => {
        await saveMed(med);
        await reload();
      },
    });
  };

  const closeSnack = useCallback(() => setSnack(null), []);

  if (meds === null) return <div className="loading" aria-busy="true" />;

  const current = meds.find((m) => m.id === route.id);
  const tab = ['expiry', 'recipe', 'settings'].includes(route.name) ? route.name : 'home';
  const showNav = ['home', 'expiry', 'recipe', 'settings'].includes(route.name);

  let screen;
  switch (route.name) {
    case 'med':
      screen = current ? (
        <DetailScreen med={current} onDelete={handleDelete} onUpdate={handleQuickUpdate} />
      ) : (
        <NotFound />
      );
      break;
    case 'new':
      screen = <FormScreen onSave={handleSave} prefill={route.id ? { name: safeDecode(route.id) } : undefined} />;
      break;
    case 'edit':
      screen = current ? <FormScreen initial={current} onSave={handleSave} /> : <NotFound />;
      break;
    case 'expiry':
      screen = <ExpiryScreen meds={meds} />;
      break;
    case 'recipe':
      screen = <PrescriptionScreen meds={meds} />;
      break;
    case 'settings':
      screen = <SettingsScreen meds={meds} onImported={reload} notify={(message) => setSnack({ message })} />;
      break;
    default:
      screen = <ListScreen meds={meds} />;
  }

  return (
    <div className={`app ${showNav ? 'with-nav' : ''}`}>
      {screen}
      {showNav && (
        <nav className="bottom-nav" aria-label="Navegación principal">
          <NavItem icon={BriefcaseMedical} label="Botiquín" active={tab === 'home'} onClick={() => navigate('home')} />
          <NavItem icon={CalendarClock} label="Vencimientos" active={tab === 'expiry'} onClick={() => navigate('expiry')} />
          <NavItem icon={ScanText} label="Receta" active={tab === 'recipe'} onClick={() => navigate('recipe')} />
          <NavItem icon={Settings} label="Ajustes" active={tab === 'settings'} onClick={() => navigate('settings')} />
        </nav>
      )}
      {snack && <Snackbar {...snack} onDone={closeSnack} />}
    </div>
  );
}

function NavItem({ icon: Icon, label, active, onClick }) {
  return (
    <button className={`nav-item ${active ? 'active' : ''}`} aria-current={active ? 'page' : undefined} onClick={onClick}>
      <span className="nav-pill">
        <Icon size={22} aria-hidden="true" />
      </span>
      <span className="nav-label">{label}</span>
    </button>
  );
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function NotFound() {
  return (
    <main className="screen empty">
      <p>Este medicamento ya no existe.</p>
      <button className="btn btn-primary" onClick={() => navigate('home', true)}>
        Volver al botiquín
      </button>
    </main>
  );
}
