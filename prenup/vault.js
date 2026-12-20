// Secure document vault: stores a copy of the signed agreement on the vault server (Supabase).
// The phone signs in anonymously, so each phone can only add and read its own files (see vault/supabase-setup.sql).
// Until the server is set up (VAULT_CONFIG empty), or while offline, the copy waits on this phone and is sent later.
(function () {
  const CFG = () => window.VAULT_CONFIG || {};
  const ready = () => !!(CFG().url && CFG().anonKey);
  const TERMS_VERSION = '2026-12-20';
  const SESSION = 'prenupVaultSession';

  // ---- small IndexedDB queue (PDFs are too big for localStorage) ----
  const db = () => new Promise((res, rej) => {
    const r = indexedDB.open('prenup-vault', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('items', mode); const out = fn(t.objectStore('items')); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); }); };
  const put = (item) => tx('readwrite', (s) => s.put(item));
  const all = () => tx('readonly', (s) => s.getAll());

  // ---- server ----
  const headers = (token, extra) => Object.assign({ apikey: CFG().anonKey, Authorization: 'Bearer ' + (token || CFG().anonKey) }, extra || {});
  async function session() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(SESSION) || 'null'); } catch (e) {}
    const now = Date.now() / 1000;
    if (s && s.expires_at > now + 60) return s;
    let r;
    if (s && s.refresh_token) {
      r = await fetch(CFG().url + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: headers(null, { 'Content-Type': 'application/json' }), body: JSON.stringify({ refresh_token: s.refresh_token }) });
    }
    if (!r || !r.ok) {
      r = await fetch(CFG().url + '/auth/v1/signup', { method: 'POST', headers: headers(null, { 'Content-Type': 'application/json' }), body: JSON.stringify({ data: {} }) });
    }
    if (!r.ok) throw new Error('vault sign-in ' + r.status);
    const j = await r.json();
    s = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || now + (j.expires_in || 3600), user_id: (j.user || {}).id };
    localStorage.setItem(SESSION, JSON.stringify(s));
    return s;
  }

  async function send(item) {
    const s = await session();
    const path = `${s.user_id}/${item.id}.pdf`;
    let r = await fetch(`${CFG().url}/storage/v1/object/vault/${path}`, { method: 'POST', headers: headers(s.access_token, { 'Content-Type': 'application/pdf', 'x-upsert': 'false' }), body: item.pdf });
    if (!r.ok && r.status !== 409) throw new Error('vault upload ' + r.status); // 409: already uploaded on an earlier try
    r = await fetch(`${CFG().url}/rest/v1/vault_items`, { method: 'POST', headers: headers(s.access_token, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }), body: JSON.stringify({ ...item.row, id: item.id, user_id: s.user_id, file_path: 'vault/' + path, terms_version: TERMS_VERSION }) });
    if (!r.ok && r.status !== 409) throw new Error('vault record ' + r.status);
    item.sent = new Date().toISOString(); delete item.pdf;
    await put(item);
  }

  // Send everything still waiting. Returns how many are still waiting.
  async function flush() {
    if (!ready() || !navigator.onLine) return (await all()).filter((i) => !i.sent).length;
    for (const item of (await all()).filter((i) => !i.sent)) { try { await send(item); } catch (e) { console.warn(e); } }
    return (await all()).filter((i) => !i.sent).length;
  }

  // Store a signed agreement. row: the vault_items fields (type, state, names, address...).
  async function store(pdfBlob, row) {
    const id = (crypto.randomUUID && crypto.randomUUID()) || 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));
    await put({ id, pdf: pdfBlob, row, savedAt: new Date().toISOString() });
    const waiting = await flush();
    return { id, sent: waiting === 0 };
  }

  // Change the mailing address on file (on the server too, once it's there).
  async function updateAddress(id, fields) {
    const items = await all(), item = items.find((i) => i.id === id);
    if (!item) return false;
    Object.assign(item.row, fields); await put(item);
    if (item.sent && ready()) {
      const s = await session();
      const r = await fetch(`${CFG().url}/rest/v1/vault_items?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', headers: headers(s.access_token, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }), body: JSON.stringify({ ...fields, updated_at: new Date().toISOString() }) });
      return r.ok;
    }
    return true;
  }

  window.addEventListener('online', () => { flush().catch(() => {}); });
  window.PrenupVault = { ready, store, flush, all, updateAddress, TERMS_VERSION };
})();
