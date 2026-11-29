import { useEffect, useRef, useState } from 'react';
import { RotateCw, ScanText, X, Loader2, Maximize } from 'lucide-react';
import { scanExpiryDate } from '../lib/ocr.js';
import { cropRotateScale, loadImage } from '../lib/preprocess.js';

const MIN = 0.08;

/**
 * Pantalla completa para elegir la zona de la fecha (recuadro movible/redimensionable),
 * girar la imagen y leer la fecha con OCR.
 */
export default function DateScanner({ image, onResult, onClose }) {
  const [rotation, setRotation] = useState(0);
  const [url, setUrl] = useState(null);
  const [rect, setRect] = useState({ x: 0.1, y: 0.35, w: 0.8, h: 0.3 });
  const [busy, setBusy] = useState(null);
  const boxRef = useRef();
  const drag = useRef(null);

  /* Imagen de vista previa ya girada: el recuadro siempre se dibuja sobre lo que se ve. */
  useEffect(() => {
    let alive = true;
    let objectUrl;
    (async () => {
      const img = await loadImage(image);
      const longSide = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
      const canvas = cropRotateScale(img, undefined, rotation, Math.min(1400, longSide));
      canvas.toBlob((b) => {
        if (!alive || !b) return;
        objectUrl = URL.createObjectURL(b);
        setUrl(objectUrl);
      }, 'image/jpeg', 0.85);
    })();
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [image, rotation]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => (document.body.style.overflow = prev);
  }, []);

  const onPointerDown = (mode) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { mode, x: e.clientX, y: e.clientY, start: rect };
  };

  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d || !boxRef.current) return;
    const b = boxRef.current.getBoundingClientRect();
    const dx = (e.clientX - d.x) / b.width;
    const dy = (e.clientY - d.y) / b.height;
    const s = d.start;
    let { x, y, w, h } = s;
    if (d.mode === 'move') {
      x = Math.min(1 - w, Math.max(0, s.x + dx));
      y = Math.min(1 - h, Math.max(0, s.y + dy));
    } else {
      if (d.mode.includes('l')) { x = Math.min(s.x + s.w - MIN, Math.max(0, s.x + dx)); w = s.w + (s.x - x); }
      if (d.mode.includes('r')) w = Math.min(1 - s.x, Math.max(MIN, s.w + dx));
      if (d.mode.includes('t')) { y = Math.min(s.y + s.h - MIN, Math.max(0, s.y + dy)); h = s.h + (s.y - y); }
      if (d.mode.includes('b')) h = Math.min(1 - s.y, Math.max(MIN, s.h + dy));
    }
    setRect({ x, y, w, h });
  };

  const onPointerUp = () => (drag.current = null);

  /* El recuadro se dibuja sobre la imagen ya girada; lo convertimos a coordenadas de la original. */
  const toSourceRect = (r) => {
    switch (rotation) {
      case 90: return { x: r.y, y: 1 - r.x - r.w, w: r.h, h: r.w };
      case 180: return { x: 1 - r.x - r.w, y: 1 - r.y - r.h, w: r.w, h: r.h };
      case 270: return { x: 1 - r.y - r.h, y: r.x, w: r.h, h: r.w };
      default: return r;
    }
  };

  const read = async (full = false) => {
    setBusy({ progress: 0 });
    try {
      const res = await scanExpiryDate(image, {
        rect: full ? undefined : toSourceRect(rect),
        rotation,
        onProgress: (p) => setBusy({ progress: p }),
      });
      onResult(res);
    } catch (e) {
      console.error(e);
      onResult({ dates: [], error: true });
    }
  };

  const rotate = () => {
    setRotation((r) => (r + 90) % 360);
    setRect({ x: 0.1, y: 0.35, w: 0.8, h: 0.3 });
  };

  const handles = ['tl', 'tr', 'bl', 'br', 't', 'b', 'l', 'r'];

  return (
    <div className="scanner" role="dialog" aria-modal="true" aria-label="Escanear fecha de vencimiento">
      <div className="scanner-top">
        <button className="icon-btn light" onClick={onClose} aria-label="Cerrar" disabled={!!busy}>
          <X size={24} />
        </button>
        <span>Ajusta el recuadro sobre la fecha</span>
        <button className="icon-btn light" onClick={rotate} aria-label="Girar imagen" disabled={!!busy}>
          <RotateCw size={22} />
        </button>
      </div>

      <div className="scanner-stage" onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        {url && (
          <div className="scanner-img" ref={boxRef}>
            <img src={url} alt="Foto para leer la fecha" draggable={false} />
            <div className="crop-shade" style={{ clipPath: shadePath(rect) }} />
            <div
              className="crop-box"
              style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` }}
              onPointerDown={onPointerDown('move')}
            >
              {handles.map((h) => (
                <span key={h} className={`crop-handle h-${h}`} onPointerDown={onPointerDown(h)} />
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="scanner-bottom">
        {busy ? (
          <div className="scanner-progress" role="status">
            <Loader2 className="spin" size={20} aria-hidden="true" />
            <span>Leyendo la fecha… {Math.round(busy.progress * 100)}%</span>
            <div className="progress"><div style={{ width: `${busy.progress * 100}%` }} /></div>
          </div>
        ) : (
          <>
            <p className="scanner-tip">Encierra solo la línea de VENC / EXP. Si el texto está de lado, usa el botón de girar.</p>
            <div className="row">
              <button className="btn btn-outline light grow" onClick={() => read(true)}>
                <Maximize size={18} aria-hidden="true" /> Toda la foto
              </button>
              <button className="btn btn-primary grow" onClick={() => read(false)}>
                <ScanText size={20} aria-hidden="true" /> Leer fecha
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function shadePath(r) {
  const x0 = r.x * 100, y0 = r.y * 100, x1 = (r.x + r.w) * 100, y1 = (r.y + r.h) * 100;
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${x0}% ${y0}%, ${x0}% ${y1}%, ${x1}% ${y1}%, ${x1}% ${y0}%, ${x0}% ${y0}%)`;
}
