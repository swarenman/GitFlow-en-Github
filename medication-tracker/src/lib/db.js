import { openDB } from 'idb';

const DB_NAME = 'mis-medicamentos';
const STORE = 'meds';

const dbPromise = openDB(DB_NAME, 1, {
  upgrade(db) {
    const store = db.createObjectStore(STORE, { keyPath: 'id' });
    store.createIndex('expiryDate', 'expiryDate');
  },
});

export function newId() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export async function getAllMeds() {
  return (await dbPromise).getAll(STORE);
}

export async function getMed(id) {
  return (await dbPromise).get(STORE, id);
}

export async function saveMed(med) {
  const now = new Date().toISOString();
  const record = { ...med, id: med.id || newId(), createdAt: med.createdAt || now, updatedAt: now };
  await (await dbPromise).put(STORE, record);
  return record;
}

export async function deleteMed(id) {
  await (await dbPromise).delete(STORE, id);
}

/* ---------- Respaldo (exportar / importar) ---------- */

function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

async function dataURLToBlob(url) {
  return (await fetch(url)).blob();
}

export async function exportBackup() {
  const meds = await getAllMeds();
  const out = [];
  for (const m of meds) {
    out.push({
      ...m,
      photo: m.photo ? await blobToDataURL(m.photo) : null,
    });
  }
  return new Blob([JSON.stringify({ app: DB_NAME, version: 1, meds: out }, null, 2)], {
    type: 'application/json',
  });
}

export async function importBackup(file) {
  const data = JSON.parse(await file.text());
  if (!data || !Array.isArray(data.meds)) throw new Error('Archivo de respaldo no válido');
  const db = await dbPromise;
  let count = 0;
  for (const m of data.meds) {
    if (!m || !m.name) continue;
    const photo = typeof m.photo === 'string' && m.photo.startsWith('data:') ? await dataURLToBlob(m.photo) : null;
    await db.put(STORE, { ...m, id: m.id || newId(), photo });
    count++;
  }
  return count;
}
