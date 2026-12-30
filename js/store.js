// Projekte liegen in IndexedDB auf dem Gerät. Der DB-Name ist eindeutig, weil sich alle
// GitHub-Pages-Seiten eines Nutzers denselben Speicher teilen.
const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('box-control-app', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('projects', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
let db;
async function run(mode, fn) {
  db ||= open().catch(e => { db = null; throw e; });
  const tx = (await db).transaction('projects', mode), rq = fn(tx.objectStore('projects'));
  return new Promise((ok, no) => {
    tx.oncomplete = () => ok(rq.result);
    tx.onerror = tx.onabort = () => no(tx.error || rq.error);
  });
}
export const save = p => run('readwrite', s => s.put(p));
export const load = id => run('readonly', s => s.get(id));
export const remove = id => run('readwrite', s => s.delete(id));
export const list = async () => (await run('readonly', s => s.getAll())).sort((a, b) => b.updated - a.updated);
