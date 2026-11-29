/* Navegación por hash: el botón "atrás" del teléfono funciona de forma natural. */
export function parseHash() {
  const parts = (window.location.hash.replace(/^#\/?/, '') || '').split('/');
  return { name: parts[0] || 'home', id: parts[1] };
}

export function navigate(path, replace = false) {
  const url = `#/${path}`;
  if (replace) window.location.replace(url);
  else window.location.hash = url;
}

export function goBack(fallback = 'home') {
  if (window.history.length > 1) window.history.back();
  else navigate(fallback, true);
}
