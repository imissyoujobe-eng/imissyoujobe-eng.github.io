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
    // Close when asked and after each use: an open connection holds up "Erase everything on this phone" and,
    // behind it, every later use of the vault until the app restarts.
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); res(r.result); }; r.onerror = () => rej(r.error);
  });
  const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('items', mode); const out = fn(t.objectStore('items')); t.oncomplete = () => { d.close(); res(out && out.result !== undefined ? out.result : out); }; t.onerror = t.onabort = () => { d.close(); rej(t.error); }; }); };
  const put = (item) => tx('readwrite', (s) => s.put(item));
  const all = () => tx('readonly', (s) => s.getAll());

  // ---- server ----
  // Works with both Supabase key types (the older "anon" key and the newer "publishable" key, which
  // must not be sent as a Bearer token): the key goes in apikey; Authorization only carries a sign-in token.
  const headers = (token, extra) => Object.assign({ apikey: CFG().anonKey }, token ? { Authorization: 'Bearer ' + token } : {}, extra || {});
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

  // ---- vault codes: proof of a vault purchase. Only a hash of the code is sent; the customer keeps the code. ----
  const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  async function codeHash(code) {
    const b = new TextEncoder().encode('prenup-vault:' + normCode(code));
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  function newCode() {
    // Three groups of 4 (James, 2026-12-20), e.g. JKT6-XEAD-8M7R. 32 letters/digits, no look-alikes (0/O, 1/I).
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = new Uint8Array(12); crypto.getRandomValues(r);
    const c = [...r].map((x) => A[x % A.length]).join('');
    return c.match(/.{4}/g).join('-');
  }
  const KEYQ = 'prenupVaultKeysPending';
  const keyQueue = () => { try { return JSON.parse(localStorage.getItem(KEYQ) || '[]'); } catch (e) { return []; } };
  async function rpc(fn, args) {
    const s = await session();
    const r = await fetch(`${CFG().url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: headers(s.access_token, { 'Content-Type': 'application/json' }), body: JSON.stringify(args) });
    if (!r.ok) { const body = await r.text().catch(() => ''); const e = new Error(fn + ' ' + r.status + ' ' + body); if (/locked/.test(body)) e.locked = true; throw e; }
    return r.json().catch(() => null);
  }
  // Record a code for a purchase (queued until the server is reachable).
  async function issueKey(code, meta) {
    const item = { code_hash: await codeHash(code), agreement_type: meta.type || 'prenup', play_order_id: meta.orderId || null, purchase_token: meta.token || null };
    localStorage.setItem(KEYQ, JSON.stringify(keyQueue().concat([item])));
    await flushKeys();
  }
  // Edge Functions verify-vault-purchase and verify-vault-purchase-apple (vault/functions): check the purchase
  // with Google Play or with Apple (iPhone purchases have a token that starts with "apple:").
  async function verifyPurchase(k) {
    const s = await session();
    const fn = /^apple:/.test(k.purchase_token) ? 'verify-vault-purchase-apple' : 'verify-vault-purchase';
    let r;
    try {
      r = await fetch(`${CFG().url}/functions/v1/${fn}`, { method: 'POST', headers: headers(s.access_token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ code_hash: k.code_hash, agreement_type: k.agreement_type, purchase_token: k.purchase_token, order_id: k.play_order_id }) });
    } catch (e) { return 'retry'; }
    if (r.ok) return 'done';
    if (r.status === 404) return 'fallback';                      // function not deployed yet
    const j = await r.json().catch(() => ({}));
    if (r.status === 500 && j.error === 'not set up') return 'fallback';
    if (r.status === 402 || r.status === 409 || r.status === 400) return 'refused';
    return 'retry';
  }
  async function flushKeys() {
    if (!ready() || !navigator.onLine) return;
    const left = [];
    for (const k of keyQueue()) {
      try {
        // A real purchase: ask the server to check it with the store and save the code as verified.
        if (k.purchase_token && k.purchase_token !== 'TEST') {
          const v = await verifyPurchase(k);
          if (v === 'done' || v === 'refused') continue;   // refused: the store says it isn't a paid vault purchase
          if (v === 'retry') { left.push(k); continue; }
          // 'fallback': the check isn't set up on the server yet, so save the code the plain way
        }
        await rpc('issue_vault_key', { p_code_hash: k.code_hash, p_agreement_type: k.agreement_type, p_play_order_id: k.play_order_id, p_purchase_token: k.purchase_token });
      } catch (e) { left.push(k); }
    }
    localStorage.setItem(KEYQ, JSON.stringify(left));
  }
  // Check a code a customer typed in. true / false, or null when the vault server can't be reached to check.
  async function redeem(code) {
    if (!ready() || !navigator.onLine) return null;
    await flushKeys();
    try { return !!(await rpc('redeem_vault_key', { p_code_hash: await codeHash(code) })); } catch (e) { return null; }
  }

  // ---- getting documents back: both full names, both birth dates and the payment date (James, 2026-12-20) ----
  // Either spouse can do it alone. Only a hash of these details is stored and sent. The vault copy is never removed.
  const normName = (n) => String(n || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z]+/g, ' ').trim();
  async function lookupHash(d) {
    const people = [[normName(d.aName), d.aDob], [normName(d.bName), d.bDob]].map((p) => p.join('/')).sort();
    const b = new TextEncoder().encode('prenup-lookup:' + people.join('|') + '|' + d.paidOn);
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  // [{id, file_path, agreement_type, party_a, party_b, created_at}], or 'locked' (too many tries), or null (can't reach the vault).
  // d.who: 'a' or 'b', the person getting their copy now. d.divorced: divorce date (YYYY-MM-DD) or ''.
  async function whoHash(name, dob) {
    const b = new TextEncoder().encode('prenup-person:' + normName(name) + '/' + dob);
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  async function find(d) {
    if (!ready() || !navigator.onLine) return null;
    const who = d.who === 'b' ? await whoHash(d.bName, d.bDob) : await whoHash(d.aName, d.aDob);
    try { return (await rpc('vault_find', { p_lookup_hash: await lookupHash(d), p_who_hash: who, p_divorce_date: d.divorced || null })) || []; }
    catch (e) { return /locked|429|P0001/.test(String(e.message)) || e.locked ? 'locked' : null; }
  }
  async function download(filePath) {
    const s = await session();
    const r = await fetch(`${CFG().url}/storage/v1/object/authenticated/${filePath}`, { headers: headers(s.access_token) });
    if (!r.ok) throw new Error('vault download ' + r.status);
    return r.blob();
  }
  // Both copies picked up: the vault copy is deleted (James, 2026-12-20).
  async function remove(filePath) {
    const s = await session();
    const r = await fetch(`${CFG().url}/storage/v1/object/${filePath}`, { method: 'DELETE', headers: headers(s.access_token) });
    return r.ok;
  }

  // Feedback from the app (James, 2026-12-20). Kept on this phone until the vault server is set up.
  async function feedback(row) {
    const q = (() => { try { return JSON.parse(localStorage.getItem('prenupFeedback') || '[]'); } catch (e) { return []; } })();
    q.push({ ...row, at: new Date().toISOString() });
    localStorage.setItem('prenupFeedback', JSON.stringify(q.slice(-20)));
    if (!ready() || !navigator.onLine) return false;
    const s = await session(), left = [];
    for (const f of q) {
      const r = await fetch(`${CFG().url}/rest/v1/feedback`, { method: 'POST', headers: headers(s.access_token, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }), body: JSON.stringify(f) }).catch(() => null);
      if (!r || !r.ok) left.push(f);
    }
    localStorage.setItem('prenupFeedback', JSON.stringify(left));
    return !left.length;
  }

  // "Delete my data": a request the owner handles by hand (the vault copy belongs to both spouses).
  // Names and birth dates are never sent, only the vault's lookup hash (when all details are given).
  async function deletionRequest(row) {
    if (!ready() || !navigator.onLine) return false;
    const s = await session();
    const r = await fetch(`${CFG().url}/rest/v1/deletion_requests`, { method: 'POST', headers: headers(s.access_token, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }), body: JSON.stringify(row) }).catch(() => null);
    return !!(r && r.ok);
  }
  // Erase everything this app keeps on this phone (answers, vault queue, sign-in).
  async function eraseLocal() {
    try { Object.keys(localStorage).filter((k) => /^prenup/i.test(k)).forEach((k) => localStorage.removeItem(k)); } catch (e) {}
    await new Promise((res) => { try { const r = indexedDB.deleteDatabase('prenup-vault'); r.onsuccess = r.onerror = r.onblocked = () => res(); setTimeout(res, 3000); } catch (e) { res(); } });
  }

  // Send everything still waiting. Returns how many are still waiting.
  async function flush() {
    if (!ready() || !navigator.onLine) return (await all()).filter((i) => !i.sent).length;
    await flushKeys();
    for (const item of (await all()).filter((i) => !i.sent)) { try { await send(item); } catch (e) { console.warn(e); } }
    return (await all()).filter((i) => !i.sent).length;
  }

  // Store a signed agreement. row: the vault_items fields (type, state, names, address...).
  async function store(pdfBlob, row, code) {
    if (code) row = { ...row, key_hash: await codeHash(code) };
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
  window.PrenupVault = { feedback, deletionRequest, eraseLocal, lookupHash, find, download, remove, ready, store, flush, all, updateAddress, newCode, normCode, issueKey, redeem, TERMS_VERSION };
})();
