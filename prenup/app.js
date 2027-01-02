// Prenuptials Now!: the whole flow on one page.
// Order (James, 2026-12-19, same as Divorce Me!): quick walkthrough -> state and county -> scan ID ->
// pay $19.99 -> the rest of the questions -> PDF with signing, notary and filing instructions.
const $ = (id) => document.getElementById(id);
let cfg;
// STATIC is set by the browser-only build (GitHub site, Android app, Claude test link): PDFs are made on
// the device and payment is a test step. Without it the server takes payment through Stripe.
const STATIC = window.STATIC_CONFIG || null;
const NATIVE = window.PrenupApp || null; // the Android or iPhone app's bridge
const IOS = !!(NATIVE && NATIVE.platform === 'ios');
const IN_CLAUDE = !!(STATIC && window.claude && !NATIVE);

// ---------- saved progress ----------
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
let answers = load('prenupAnswers', {});
// stage: welcome | start (state+county) | id | pay | q (questions after paying) | done
let flow = load('prenupFlow', { stage: 'welcome', step: 1, paid: false });
const save = () => { store('prenupAnswers', answers); store('prenupFlow', flow); };

// ---------- language ----------
let lang = 'en';
try { lang = localStorage.getItem('prenupLang') || ((navigator.language || '').toLowerCase().startsWith('es') ? 'es' : 'en'); } catch (e) {}
if (lang !== 'es') lang = 'en';
// A sentence with a price in it. Before the store has told the app its price, the same sentence without one.
const tp = (k, p) => (p ? t(k, p) : t('withoutPrice', t(k, '¤')));
const t = (k, ...args) => { const v = (I18N[lang] || I18N.en)[k] ?? I18N.en[k]; return typeof v === 'function' ? v(...args) : v; };
const questions = () => (lang === 'es' && cfg.questionsEs ? localizeQuestions(cfg.questions, cfg.questionsEs) : cfg.questions);
const stName = (s) => (s ? (lang === 'es' && s.nameEs) || s.name : '');
const curState = () => cfg.states.find((s) => s.code === answers.state);
$('langBtn').onclick = () => {
  lang = lang === 'es' ? 'en' : 'es';
  try { localStorage.setItem('prenupLang', lang); } catch (e) {}
  show();
};

// ---------- look: light, dark or hot (fire) ----------
// Remembered on this device. Until someone picks, it follows the phone's light or dark setting.
let theme = null;
try { theme = localStorage.getItem('prenupTheme'); } catch (e) {}
function applyTheme() {
  const th = ['light', 'dark', 'fire'].includes(theme) ? theme : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.dataset.look = th;
  document.querySelectorAll('#looks button').forEach((b) => { b.setAttribute('aria-pressed', String(b.dataset.look === th)); b.title = t('theme' + b.dataset.look[0].toUpperCase() + b.dataset.look.slice(1)); });
  $('looks').setAttribute('aria-label', t('themeLabel'));
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = { light: '#3b1d4a', dark: '#0d0b10', fire: '#b81d00' }[th];
}
$('looks').onclick = (e) => {
  const b = e.target.closest('button[data-look]');
  if (!b) return;
  theme = b.dataset.look;
  try { localStorage.setItem('prenupTheme', theme); } catch (e) {}
  applyTheme();
};
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

// ---------- speech ----------
let Speech = NATIVE ? true : IN_CLAUDE ? null : (window.SpeechRecognition || window.webkitSpeechRecognition);
let dictation = null; // Claude-hosted pages: speech comes from the page host
if (IN_CLAUDE) claude.use('dictation').then((d) => { if (d) { dictation = d; Speech = true; if (cfg && flow.stage === 'q') render(); } }).catch(() => {});

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const visible = (f) => !f.showIf || Object.entries(f.showIf).every(([k, v]) => answers[k] === v);
const toTop = () => window.scrollTo(0, 0);

// ---------- screens ----------
function show() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  showPrices();
  $('langBtn').textContent = t('switchTo');
  $('langBtn').lang = t('switchLang');
  applyTheme();
  if (!cfg) return;
  const s = flow.stage;
  $('welcome').classList.toggle('hidden', s !== 'welcome');
  $('wizard').classList.toggle('hidden', s !== 'start' && s !== 'q');
  $('page').classList.toggle('hidden', !['id', 'pay', 'offer', 'done', 'return'].includes(s));
  if (flow.vaultCodeNew && s !== 'welcome') return renderVaultCode();
  if (s === 'start' || s === 'q') render();
  if (s === 'id') renderId();
  if (s === 'pay') renderPay();
  if (s === 'offer') renderVaultOffer(1);
  if (s === 'done') renderDone();
  if (s === 'return' && window.renderReturnForm) renderReturnForm();
}
const go = (stage, step) => { flow.stage = stage; if (step != null) flow.step = step; save(); show(); toTop(); };

$('ack').onchange = (e) => { $('start').disabled = !e.target.checked; };
$('start').onclick = () => { flow.startStep = 0; go('start'); };

// ---------- questions ----------
function fieldHtml(f) {
  const v = answers[f.id] ?? '';
  const req = f.required ? ' *' : '';
  let input;
  if (f.type === 'radio') {
    const st = curState();
    const opts = f.id === 'support' && st && st.supportWaiver === 'blocked' ? f.options.filter((o) => o.value === 'law') : f.options;
    input = opts.map((o) => `<label class="radio"><input type="radio" name="${f.id}" value="${esc(o.value)}" ${v === o.value ? 'checked' : ''}> ${esc(o.label)}</label>`).join('');
  } else if (f.type === 'state') {
    input = `<select name="${f.id}"><option value="">${esc(t('chooseState'))}</option>${cfg.states.map((s) => `<option value="${s.code}" ${v === s.code ? 'selected' : ''} ${s.available ? '' : 'disabled'}>${esc(stName(s))}${s.available ? '' : esc(t('notAvailable'))}</option>`).join('')}</select>`;
  } else if (f.type === 'county') {
    const list = (cfg.counties || {})[answers.state] || [];
    const other = v && !list.includes(v);
    input = list.length ? `<select name="${f.id}" data-county="1"><option value="">${esc(t('chooseCounty'))}</option>${list.map((c) => `<option ${c === v ? 'selected' : ''}>${esc(c)}</option>`).join('')}<option value="__other" ${other || answers.__countyOther ? 'selected' : ''}>${esc(t('otherCounty'))}</option></select>` : '';
    if (!list.length || other || answers.__countyOther) input += `<input type="text" name="${f.id}" value="${esc(v)}" placeholder="${esc(t('typeCounty'))}" style="margin-top:8px">`;
  } else if (f.type === 'license') {
    const done = answers.__bScanned;
    input = `<button type="button" class="filebtn secondary" data-cam="${f.party}">📷 ${esc(done ? t('idAgain') : t('idPartnerBtn'))}</button>
      <label class="linkish">${esc(t('idUpload'))}<input type="file" accept="image/*" data-lic="${f.party}" hidden></label>
      <span class="licstatus" id="lic-${f.party}">${done ? esc(t('idPartnerDone')) : ''}</span>`;
    return `<div class="field">${input}</div>`;
  } else if (f.type === 'textarea') {
    input = `<div class="voicewrap"><textarea name="${f.id}">${esc(v)}</textarea>${micBtn(f)}</div>`;
  } else {
    input = `<div class="voicewrap"><input type="${f.type}" name="${f.id}" value="${esc(v)}">${micBtn(f)}</div>`;
  }
  return `<div class="field" data-id="${f.id}"><label>${esc(f.label)}${req}</label>${hintFor(f)}${input}${noteFor(f)}</div>`;
}
// State-specific heads-up shown under a question.
// Extra help under some questions (James, 2026-12-20). Last 4 digits only: full account numbers don't belong in the PDF.
function hintFor(f) {
  const k = /Assets$/.test(f.id) ? 'hintAssets' : /Debts$/.test(f.id) ? 'hintDebts' : f.id === 'shortMarriage' ? 'hintShort' : '';
  return k ? `<p class="fine hint">${esc(t(k))}</p>` : '';
}
function noteFor(f) {
  const st = curState();
  if (!st) return '';
  let n = '';
  const name = stName(st);
  if (f.id === 'state' && !st.available) n = (lang === 'es' ? st.unavailableMessageEs : st.unavailableMessage) || t('notInState', name);
  if (f.id === 'marriageDate' && st.waitingPeriodDays) n = st.waitingRule === 'beforeWedding' ? t('waitWedding', name, st.waitingPeriodDays) : t('waitSigning', name, st.waitingPeriodDays);
  if (f.id === 'support' && st.supportWaiver === 'blocked') n = t('supportBlocked', name);
  if (f.id === 'support' && st.supportWaiver === 'counsel') n = t('supportCounsel', name);
  if (f.id === 'aLawyer' && answers.agreementType === 'postnup' && st.postnupNeedsLawyers) n = t('postnupLawyers', name);
  return n ? `<p class="note">${esc(n)}</p>` : '';
}
const micBtn = (f) => (f.voice && Speech ? `<button type="button" class="mic" data-for="${f.id}" title="${esc(t('mic'))}">🎤</button>` : '');

// Sections marked stage "start" (state and county, then prenup or postnup) come before the ID scan and paying;
// the rest come after. flow.startStep counts through the first group, flow.step through the second.
const firstQ = () => cfg.questions.filter((x) => x.stage === 'start').length;
const secIndex = () => (flow.stage === 'start' ? (flow.startStep || 0) : Math.max(flow.step, firstQ()));
function render() {
  const qs = questions(), i = secIndex(), sec = qs[i];
  $('secTitle').textContent = sec.section;
  $('secIntro').textContent = flow.stage === 'q' && i === firstQ() && flow.justPaid ? t('paidNote') : (sec.intro || '');
  $('form').innerHTML = sec.fields.filter(visible).map(fieldHtml).join('');
  $('bar').style.width = `${flow.stage === 'start' ? 4 + i * 5 : 30 + ((i - firstQ()) / Math.max(1, qs.length - 1 - firstQ())) * 70}%`;
  $('next').textContent = flow.stage === 'q' && i === qs.length - 1 ? t('finish') : t('next');
  $('errors').textContent = '';
  // Every step can be skipped (James, 2027-01-01) except the state and prenup/postnup: they decide which form prints and its price.
  const st = curState();
  $('skip').classList.toggle('hidden', flow.stage === 'start' && !(i === 0 && st && st.available));
  // Long pages get the same button at the top too, so nobody has to scroll to find it.
  $('skipTop').classList.toggle('hidden', flow.stage !== 'q' || sec.fields.filter(visible).length < 3);
}

$('form').addEventListener('input', (e) => {
  const el = e.target;
  if (!el.name) return;
  if (el.dataset.county) {
    answers.__countyOther = el.value === '__other';
    answers.county = el.value === '__other' ? '' : el.value;
    save(); render(); return;
  }
  answers[el.name] = el.value;
  if (el.name === 'state') { answers.county = ''; answers.__countyOther = false; }
  save();
  if (el.type === 'radio' || el.tagName === 'SELECT') render(); // re-evaluate showIf fields and notes
});
$('form').addEventListener('change', (e) => {
  const f = e.target;
  if (f.dataset && f.dataset.lic && f.files && f.files[0]) scanInto(f.files[0], f.dataset.lic, $('lic-' + f.dataset.lic));
});

// Talk-to-text: tap mic, speak, words are added to the field.
let rec = null;
const addWords = (el, text) => {
  if (!el || !text) return;
  el.value = (el.value ? el.value.trim() + ' ' : '') + text.trim();
  answers[el.name] = el.value; save();
};
window.onNativeSpeech = (name, text) => addWords($('form').querySelector(`[name="${name}"]`), text);
$('form').addEventListener('click', (e) => {
  const cam = e.target.closest('[data-cam]');
  if (cam) { openCamera(cam.dataset.cam, $('lic-' + cam.dataset.cam)); return; }
  const btn = e.target.closest('.mic');
  if (!btn) return;
  if (rec) { rec.stop(); return; }
  const el = $('form').querySelector(`[name="${btn.dataset.for}"]`);
  if (dictation) {
    const offs = [];
    rec = { stop: () => dictation.stop().catch(() => {}) };
    btn.classList.add('on');
    offs.push(dictation.onFinal(({ text }) => addWords(el, text)));
    offs.push(dictation.onState(({ state }) => { if (state === 'idle') { btn.classList.remove('on'); rec = null; offs.forEach((o) => typeof o === 'function' && o()); } }));
    dictation.start().catch(() => { btn.classList.remove('on'); rec = null; });
    return;
  }
  if (NATIVE) { NATIVE.listen(el.name, lang === 'es' ? 'es-US' : 'en-US'); return; }
  rec = new Speech();
  rec.lang = lang === 'es' ? 'es-US' : 'en-US'; rec.interimResults = false; rec.continuous = el.tagName === 'TEXTAREA';
  btn.classList.add('on');
  rec.onresult = (ev) => addWords(el, Array.from(ev.results).slice(ev.resultIndex).map((r) => r[0].transcript).join(' '));
  rec.onend = rec.onerror = () => { btn.classList.remove('on'); rec = null; };
  rec.start();
});

function checkStep() {
  const qs = questions(), sec = qs[secIndex()];
  const st = curState();
  if (st && !st.available && sec.fields.some((f) => f.id === 'state')) { $('errors').textContent = (lang === 'es' ? st.unavailableMessageEs : st.unavailableMessage) || t('notInState', stName(st)); return false; }
  const missing = sec.fields.filter((f) => f.required && visible(f) && !String(answers[f.id] ?? '').trim());
  $('errors').textContent = missing.length ? t('pleaseAnswer') + missing.map((f) => f.label).join('; ') + ($('skip').classList.contains('hidden') ? '' : ' ' + t('orSkip')) : '';
  return !missing.length;
}

$('back').onclick = () => window.prenupBack();
// Next: this page is answered. Anything optional left empty means "none".
$('next').onclick = () => {
  if (!checkStep()) return;
  if (answers.__skipped) { for (const f of questions()[secIndex()].fields) delete answers.__skipped[f.id]; save(); }
  return advance();
};
// Skip: keep what was typed; whatever is empty on this page prints as blank lines or boxes to fill in by hand.
$('skip').onclick = $('skipTop').onclick = () => {
  const yrs = String(answers.shortMarriageYears ?? '').trim();
  const sec = questions()[secIndex()];
  if (sec.fields.some((f) => f.id === 'shortMarriageYears') && yrs && !(/^\d{1,2}$/.test(yrs) && +yrs >= 1 && +yrs <= 50)) answers.shortMarriageYears = '';
  answers.__skipped = answers.__skipped || {};
  for (const f of sec.fields) if (f.type !== 'license' && !String(answers[f.id] ?? '').trim()) answers.__skipped[f.id] = 1;
  save();
  return advance();
};
async function advance() {
  if (flow.stage === 'start') {
    if ((flow.startStep || 0) < firstQ() - 1) { flow.startStep = (flow.startStep || 0) + 1; return go('start'); }
    return go(flow.paid ? 'q' : 'id', flow.paid ? firstQ() : null);
  }
  const last = questions().length - 1;
  flow.justPaid = false;
  if (secIndex() < last) return go('q', secIndex() + 1);
  // Last page: check everything, then the agreement is ready.
  if (STATIC) {
    const errs = validateAnswers(answers, STATIC.stateRules, questions(), lang);
    if (errs.length) { $('errors').textContent = errs.join(' '); return; }
  } else {
    $('next').disabled = true;
    const r = await fetch(`/api/order/${encodeURIComponent(flow.orderId || '')}/answers`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...answers, lang }) }).catch(() => null);
    $('next').disabled = false;
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok) { $('errors').textContent = (d.errors || [t('notSaved')]).join(' '); return; }
  }
  go('done');
}

// Phone back button (Android app) and the Back buttons. Returns false when there's nowhere to go.
// Text for the Android app's "exit?" question when Back is pressed on the first screen.
window.prenupExitText = () => ({ title: t('exitH'), text: t('exitText'), yes: t('exitYes'), no: t('exitNo') });
window.prenupBack = () => {
  if (stopCam || !$('cam').classList.contains('hidden')) { closeCamera(); return true; }
  const s = flow.stage;
  if (s === 'welcome') return false;
  if (s === 'start') { if (flow.startStep > 0) { flow.startStep--; go('start'); } else go('welcome'); }
  else if (s === 'id') { if (flow.idParty === 'b') { flow.idParty = 'a'; go('id'); } else { flow.startStep = firstQ() - 1; go('start'); } }
  else if (s === 'pay') { flow.idParty = 'b'; go('id'); }
  else if (s === 'offer') { $('offerNo').click(); }
  else if (s === 'return') { const b = $('pgBack'); if (b) b.click(); else go('welcome'); }
  else if (s === 'q') { if (secIndex() > firstQ()) go('q', secIndex() - 1); else { flow.startStep = firstQ() - 1; go('start'); } }
  else if (s === 'done') { const b = $('sgBack') || $('pgBack'); if (b) b.click(); else if (flow.signed) return false; else go('q', questions().length - 1); }
  return true;
};

// ---------- ID scan ----------
const fullName = (p) => [p.first, p.middle, p.last].filter(Boolean).join(' ');
const oneLine = (p) => [p.street, p.city, [p.state, p.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
const fmtDob = (d) => { if (!d) return ''; const x = new Date(d + 'T12:00:00'); return isNaN(x) ? d : x.toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', { year: 'numeric', month: 'long', day: 'numeric' }); };
async function scanInto(file, party, status) {
  const say = (k, err) => { if (status) { status.className = 'licstatus' + (err ? ' err' : ''); status.textContent = t(k); } };
  say('idReading');
  let got = null;
  try { got = await window.LicenseScan.decodeImageFile(file); } catch (e) { got = null; }
  // Barcode damaged (hole-punched, worn) or this is a photo of the front: read the printed text instead.
  if (!got) { say('idFrontReading'); got = window.LicenseScan.parseFront(await readFrontText(file)); }
  if (!got) return say('idFail', true);
  if (sameAsOther(got, party)) return say('idSame', true);
  useId(got, party);
}
// Text on the front of an ID. Android app: the phone's own text reader. Website: Tesseract (in ocr/, loaded only
// when needed). The photo never leaves the phone. Returns the text, or null.
let ocrScript = null;
async function readFrontText(blob) {
  try {
    if (NATIVE && NATIVE.readText) {
      const b64 = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
      return await new Promise((res) => { const tm = setTimeout(() => res(null), 30000); window.onNativeText = (x) => { clearTimeout(tm); res(x); }; NATIVE.readText(b64); });
    }
    if (!STATIC || IN_CLAUDE) return null;
    if (!window.Tesseract) {
      ocrScript = ocrScript || new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'ocr/tesseract.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
      await ocrScript;
    }
    const w = await Tesseract.createWorker('eng', 1, { workerPath: 'ocr/worker.min.js', corePath: 'ocr/', langPath: 'ocr/', gzip: true });
    try { return (await w.recognize(blob)).data.text; } finally { w.terminate(); }
  } catch (e) { console.warn(e); return null; }
}
// Live camera: full-screen view of the back camera with a guide box; closes itself when the barcode reads.
let stopCam = null;
function closeCamera() {
  if (window.closeShootPages) { const c = window.closeShootPages; window.closeShootPages = null; return c(); }
  if (stopCam) stopCam(); stopCam = null; $('cam').classList.add('hidden'); document.body.classList.remove('camopen'); }
async function openCamera(party, status) {
  $('camHint').textContent = t('camHint');
  $('camCancel').textContent = t('camCancel');
  $('cam').classList.remove('hidden'); document.body.classList.add('camopen');
  $('camCancel').onclick = closeCamera;
  // Barcode won't read (hole-punched or worn)? After a few seconds offer to read the front of the ID instead.
  let front = false;
  const fb = $('camFront'), shot = $('camShot');
  fb.textContent = t('camFrontBtn'); fb.classList.add('hidden'); shot.classList.add('hidden');
  const offer = setTimeout(() => { if (!$('cam').classList.contains('hidden')) fb.classList.remove('hidden'); }, 6000);
  fb.onclick = () => { front = true; fb.classList.add('hidden'); shot.classList.remove('hidden'); $('camHint').textContent = t('camFrontHint'); };
  shot.onclick = () => {
    const v = $('camVideo'); if (!v.videoWidth) return;
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
    c.toBlob(async (b) => {
      closeCamera(); if (!b) return;
      if (status) { status.className = 'licstatus'; status.textContent = t('idFrontReading'); }
      const got = window.LicenseScan.parseFront(await readFrontText(b));
      if (!got) { if (status) { status.className = 'licstatus err'; status.textContent = t('idFail'); } return; }
      if (sameAsOther(got, party)) { if (status) { status.className = 'licstatus err'; status.textContent = t('idSame'); } return; }
      useId(got, party);
    }, 'image/jpeg', 0.92);
  };
  const cleanup = () => { clearTimeout(offer); fb.classList.add('hidden'); shot.classList.add('hidden'); };
  const stop0 = await window.LicenseScan.startCamera($('camVideo'), (got) => {
    if (front) return false; // reading the front now: ignore barcodes
    // Same card as the other person's? Keep the camera open and ask for the other ID.
    if (sameAsOther(got, party)) { $('camHint').textContent = t('idSameCam'); return false; }
    closeCamera(); useId(got, party);
  }, (why) => {
    closeCamera();
    if (status) { status.className = 'licstatus err'; status.textContent = t(why === 'denied' ? 'camDenied' : 'camNone'); }
  });
  const stop = () => { cleanup(); stop0(); };
  // Closed (cancel, back, error or a scan) while the camera was starting: turn it off now.
  if ($('cam').classList.contains('hidden')) stop(); else stopCam = stop;
}
// A short fingerprint of an ID (name, birth date, last 4 of the ID number) to catch the same card scanned for both people.
const idKey = (g) => [fullName(g), g.dob || '', String(g.dl || '').slice(-4)].join('|').toLowerCase();
function sameAsOther(got, party) {
  const other = party === 'b' ? flow.idKeyA : flow.idKeyB;
  return !!other && other === idKey(got);
}
function useId(got, party) {
  // Only the name and address go into the agreement. Birth date and the last 4 of the ID number are only shown.
  const name = fullName(got), addr = oneLine(got);
  const shown = { name, addr, dob: got.dob, dl: got.dl ? '••••' + String(got.dl).slice(-4) : '', front: !!got.fromFront };
  if (party === 'a') { answers.aName = name; answers.aAddress = addr; flow.idShown = shown; flow.idKeyA = idKey(got); }
  else { answers.bName = name; answers.bAddress = addr; answers.__bScanned = true; flow.idShownB = shown; flow.idKeyB = idKey(got); }
  save();
  if (flow.stage === 'id') renderId(); else render();
}
// Two ID pages before payment: yours (flow.idParty 'a'), then your partner's ('b').
// Scanning is the main button. Skipping is allowed but has to be chosen; the details are typed in after paying.
function renderId() {
  const party = flow.idParty === 'b' ? 'b' : 'a', B = party === 'b';
  const p = B ? flow.idShownB : flow.idShown;
  $('page').innerHTML = `<div class="progress"><div style="width:${B ? 20 : 15}%"></div></div>
    <h2>${esc(t(B ? 'idHB' : 'idH'))}</h2><p class="muted">${esc(t(B ? 'idIntroB' : 'idIntro'))}</p>
    <div class="btnrow"><button type="button" class="filebtn" id="idCam">📷 ${esc(p ? t('idAgain') : t(B ? 'idBtnB' : 'idBtn'))}</button>
    <label class="linkish">${esc(t('idUpload'))}<input type="file" accept="image/*" id="idFile" hidden></label></div>
    <p class="licstatus" id="idStatus"></p>
    ${p ? `<div class="idcard"><div class="muted">${esc(t(B ? 'idFromB' : 'idFrom'))}</div><div class="big">${esc(p.name)}</div>
      <table>${[[t('idDob'), fmtDob(p.dob)], [t('idAddr'), p.addr], [t('idNum'), p.dl]].filter((r) => r[1]).map((r) => `<tr><th>${esc(r[0])}</th><td>${esc(r[1])}</td></tr>`).join('')}</table>
      ${p.front ? `<p class="fine"><b>${esc(t('idFrontCheck'))}</b></p>` : ''}<p class="fine">${esc(t('idEdit'))}</p></div>` : `<p class="fine">${esc(t('idWhy'))}</p>`}
    <div class="nav"><button type="button" id="idBack">${esc(t('back'))}</button>${p
      ? `<button type="button" class="primary" id="idNext">${esc(t('cont'))}</button>` : '<span></span>'}</div>
    ${p ? '' : `<button type="button" class="skipbtn skipstep" id="idNext">${esc(t('skipBtn'))}</button>`}`;
  $('idFile').onchange = (e) => e.target.files[0] && scanInto(e.target.files[0], party, $('idStatus'));
  $('idCam').onclick = () => openCamera(party, $('idStatus'));
  $('idBack').onclick = () => window.prenupBack();
  $('idNext').onclick = () => {
    if (!B) { flow.idParty = 'b'; go('id'); return; }
    if (flow.paid) go('q', firstQ()); else go('pay');
  };
}

// ---------- pay ----------
// Prenup $19.99, postnup $22.99 (James, 2026-12-19). The server charges the same prices.
const PRICES = { prenup: 1999, postnup: 2299 };
// How the pay step works:
//   play  - Android app from the Play Store: Google Play payment. iPhone app: Apple in-app purchase
//   test  - side-loaded test APK, or the website before the Play listing is live: free, marked as a test
//   store - website once the Play listing is live: send people to the Play Store app to pay
//   server- Node server version (Stripe), not used for now
const PLAY_URL = 'https://play.google.com/store/apps/details?id=io.github.imissyoujobe.prenup';
// Where "Share" and "Rate" point. iPhone: the App Store page once it exists, the website until then.
const STORE_URL = IOS ? NATIVE.storeUrl || 'https://imissyoujobe-eng.github.io/prenup/' : PLAY_URL;
const PAY_MODE = NATIVE && NATIVE.payMode ? NATIVE.payMode() : STATIC ? (STATIC.config.playLive ? 'store' : 'test') : 'server';
let playPrices = {};
try { if (PAY_MODE === 'play') playPrices = JSON.parse(NATIVE.prices() || '{}'); } catch (e) {}
window.onNativePrices = (p) => {
  const same = JSON.stringify(p || {}) === JSON.stringify(playPrices);
  playPrices = p || {};
  if (same) return;
  showPrices();
  if (flow.stage === 'pay') renderPay();
  else if ($('offerYes')) renderVaultOffer(flow.stage === 'offer' ? 1 : 2);
  else if ($('vaultLater')) { $('vaultLaterH').textContent = '🔒 ' + tp('vaultLaterH', vaultPriceText()); $('vaultLater').textContent = tp('offerYes', vaultPriceText()); }
};
// In the phone apps, only the store's own price is shown, never a typed-in one: a sale or a price change in
// App Store Connect or Play Console must show the same here as on the store's payment sheet.
const ownPrice = (type) => (PAY_MODE === 'play' ? playPrices[type] || '' : money(PRICES[type.split('_')[0]]));
// The prices on the first screen.
function showPrices() {
  if (PAY_MODE !== 'play') return;
  const a = playPrices.prenup, b = playPrices.postnup, num = (x) => parseFloat(x.replace(/[^\d.]/g, ''));
  const price = document.querySelector('[data-i18n="price"]'), step = document.querySelector('[data-i18n="step3"]');
  if (price) price.textContent = a && b ? t('priceFrom', num(b) < num(a) ? b : a) : t('priceNone');
  if (step) step.textContent = a && b ? t('step3Store', a, b) : t('step3None');
}
// The pay page only sells the paperwork. The secure document vault is a separate purchase offered right AFTER
// that payment, and once more before the paperwork is handed over (James, 2026-12-20): prenup +$19.99, postnup +$22.99.
const kind = () => (answers.agreementType === 'postnup' ? 'postnup' : 'prenup');
const money = (c) => '$' + (c / 100).toFixed(2);
const vaultPriceText = () => ownPrice(kind() + '_vaultonly');
// The vault price and whether they have it, for the signing steps in the app, PDF and Word copy. The phone apps
// leave the price out: on paper, a sale price would still be there after the sale.
const pdfExtras = () => ({ noCode: IOS, vault: !!flow.vault, vaultPrice: PAY_MODE === 'play' ? '' : vaultPriceText() });
// The day they paid for the paperwork (YYYY-MM-DD, phone's own date). Part of how they get vault documents back.
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmtDay = (d) => { if (!d) return ''; const x = new Date(d + 'T12:00:00'); return isNaN(x) ? d : x.toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', { year: 'numeric', month: 'long', day: 'numeric' }); };
const priceText = () => ownPrice(kind());
// After the paperwork payment: the first vault offer, then the questions.
const afterPaid = () => go(STATIC && !flow.vault && !flow.vaultOffer1Seen ? 'offer' : 'q', firstQ());
// Each vault purchase gets a vault code. The customer needs it to upload their signed paperwork (James, 2026-12-20).
function giveVaultCode(type, orderId, token) {
  if (flow.vaultCode || !window.PrenupVault) return;
  flow.vaultCode = PrenupVault.newCode(); flow.vaultCodeNew = true; save();
  PrenupVault.issueKey(flow.vaultCode, { type: kind(), orderId, token }).catch(() => {});
}
// Buy the vault on its own (after paying for the agreement).
async function buyVaultOnly(errBox, before) {
  if (PAY_MODE === 'play') { if (errBox) errBox.textContent = ''; NATIVE.buy(kind() + '_vaultonly'); return; }
  // Test version: a practice payment screen, no charge.
  if (!(await testCheckout(t('sheetVault', answers.agreementType === 'postnup'), vaultPriceText()))) { if (errBox) errBox.textContent = t('playCanceled'); return; }
  if (before) before();
  flow.vault = true; save(); giveVaultCode(kind() + '_vaultonly', 'TEST', ''); show(); toTop();
}
// Test version only: a practice payment sheet that looks and works like the real one, but charges nothing.
// The real Google Play sheet only opens in the app installed from Google Play.
function testCheckout(title, price) {
  return new Promise((done) => {
    const box = document.createElement('div');
    box.className = 'sheetwrap';
    box.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">
      <div class="sheetbar"></div>
      <div class="sheettest">${esc(t('sheetTest'))}</div>
      <div class="sheetrow"><img src="icon-192.png" alt="" class="sheeticon"><div><b>${esc(title)}</b><div class="fine">${esc(t('sheetApp'))}</div></div><div class="sheetprice">${esc(price)}</div></div>
      <div class="sheetrow pm"><span class="pmcard">💳</span><div>${esc(t('sheetCard'))}<div class="fine">${esc(t('sheetNoCharge'))}</div></div></div>
      <p class="fine">${esc(t('sheetFine'))}</p>
      <button type="button" class="primary big sheetbuy">${esc(t('sheetBuy'))}</button>
      <button type="button" class="linkish sheetcancel">${esc(t('sheetCancel'))}</button></div>`;
    document.body.appendChild(box);
    const end = (ok) => { box.remove(); done(ok); };
    box.querySelector('.sheetcancel').onclick = () => end(false);
    box.onclick = (e) => { if (e.target === box) end(false); };
    box.querySelector('.sheetbuy').onclick = (e) => {
      e.target.disabled = true; e.target.textContent = t('sheetWorking');
      setTimeout(() => {
        box.querySelector('.sheet').innerHTML = `<div class="sheetdone">✓</div><h3>${esc(t('sheetOk'))}</h3><p class="fine">${esc(t('sheetNoCharge'))}</p>`;
        setTimeout(() => end(true), 1200);
      }, 1100);
    };
  });
}
// iPhone test copies (TestFlight) before the App Store products exist: the practice payment, no charge.
// The app only calls this in test copies, never in the version from the App Store.
window.prenupPracticePay = async (type) => {
  const post = /^postnup/.test(type), vault = /_vaultonly$/.test(type);
  const title = t(vault ? 'sheetVault' : flow.buyingCopy ? 'sheetCopy' : 'sheetPaper', post);
  const ok = await testCheckout(title, money(PRICES[post ? 'postnup' : 'prenup']));
  window.onNativePurchase(type, ok ? 'ok' : 'canceled', ok ? 'TEST' : '', ok ? 'TEST' : '');
};
// The store's answer (Google Play or Apple). The purchase is saved here first, then the store is told to finish it.
window.onNativePurchase = (type, status, orderId, token) => {
  const err = $('payErr') || $('offerErr') || $('doneMsg'), btn = $('payBtn') || $('offerYes');
  if (status === 'ok') {
    if (/_vaultonly$/.test(type)) {
      // The vault on its own, bought later (offer before the paperwork, or any time on the done page)
      if (!flow.vault) { flow.vault = true; flow.vaultOrder = orderId; save(); giveVaultCode(type, orderId, token); }
      if (NATIVE.finishPurchase) NATIVE.finishPurchase(token);
      if (flow.stage === 'done' || flow.stage === 'offer') { show(); toTop(); }
      return;
    }
    if (flow.paid && flow.buyingCopy) {
      if (NATIVE.finishPurchase) NATIVE.finishPurchase(token);
      gotAnotherCopy();
      return;
    }
    if (!flow.paid) {
      flow.paid = true; flow.justPaid = true; flow.paidAt = today(); flow.playOrder = orderId; flow.paidType = type; save();
    }
    if (NATIVE.finishPurchase) NATIVE.finishPurchase(token);
    if (flow.stage === 'pay') afterPaid();
    return;
  }
  if (btn) btn.disabled = false;
  if (flow.buyingCopy) { flow.buyingCopy = false; save(); }
  if (err) err.textContent = t(status === 'pending' ? 'playPending' : status === 'canceled' ? 'playCanceled' : 'playFail');
};
function renderPay() {
  const st = curState(), s = stName(st), post = answers.agreementType === 'postnup', p = priceText();
  const row = (l, v) => `<div class="fp-row"><span class="fp-lbl">${esc(l)}</span><span class="fp-val ${v ? '' : 'fp-empty'}">${esc(v || '')}</span></div>`;
  const county = answers.county ? (lang === 'es' ? 'Condado de ' + answers.county : answers.county + (/(county|city|borough|area|parish)$/i.test(answers.county) ? '' : ' County')) : '';
  $('page').innerHTML = `<div class="progress"><div style="width:25%"></div></div>
    <h2>${esc(t('payH'))}</h2><p class="muted">${esc(t('payIntro', s))}</p>
    <div class="fp" aria-label="${esc(t('fpTag'))}"><div class="fp-tag">${esc(t('fpTag'))}</div>
      <div class="fp-title">${esc(t('fpTitle', answers.agreementType === 'postnup'))}</div><div class="fp-sub">${esc(t('fpPlace', s, county))}</div>
      ${row(t('fpA'), answers.aName)}${row(t('fpAddr'), answers.aAddress)}${row(t('fpB'), answers.bName)}${row(t('fpAddr'), answers.bAddress)}
</div>
    ${p ? `<div class="bigprice">${esc(p)}</div>` : ''}
    <p>${esc(t('payText', s, p, post))}</p>
    ${PAY_MODE === 'test' || (PAY_MODE === 'server' && cfg.testMode) ? `<div class="notice">${t('payTest')}</div>` : ''}
    ${PAY_MODE === 'store' ? `<div class="notice">${esc(t('payInApp'))}</div>` : ''}
    <div class="errors" id="payErr"></div>
    <div class="nav"><button type="button" id="payBack">${esc(t('back'))}</button><button type="button" class="primary" id="payBtn">${esc(PAY_MODE === 'store' ? t('payGetApp') : tp('payBtn', p))}</button></div>
    <p class="fine">${esc(t('payAfter'))}</p>`;
  $('payBack').onclick = () => window.prenupBack();
  $('payBtn').onclick = async () => {
    if (PAY_MODE === 'test') { // test version: practice payment screen, no charge
      if (!(await testCheckout(t('sheetPaper', answers.agreementType === 'postnup'), priceText()))) { $('payErr').textContent = t('playCanceled'); return; }
      flow.paid = true; flow.justPaid = true; flow.paidAt = today(); save(); return afterPaid();
    }
    if (PAY_MODE === 'store') { location.href = PLAY_URL; return; }
    if (PAY_MODE === 'play') { $('payBtn').disabled = true; $('payErr').textContent = ''; NATIVE.buy(kind()); return; }
    $('payBtn').disabled = true;
    const r = await fetch('/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...answers, lang }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok || !d.url) { $('payErr').textContent = (d.errors || [t('payStartFail')]).join(' '); $('payBtn').disabled = false; return; }
    flow.orderId = d.orderId; save();
    location.href = d.url;
  };
}
// Back from Stripe (server version): /?order=<id>
let payPending = false;
async function checkReturn() {
  const id = new URLSearchParams(location.search).get('order');
  if (!id || STATIC) return;
  history.replaceState(null, '', location.pathname);
  const r = await fetch('/api/order/' + encodeURIComponent(id)).catch(() => null);
  const o = r && r.ok ? await r.json() : null;
  if (o && o.paid) { flow.paid = true; flow.justPaid = true; flow.paidAt = flow.paidAt || today(); flow.orderId = id; flow.stage = 'q'; flow.step = firstQ(); save(); }
  else if (o) { flow.stage = 'pay'; payPending = true; save(); }
}

// ---------- done ----------
const pdfName = (l) => answers.agreementType === 'postnup'
  ? (l === 'es' ? 'acuerdo-posnupcial.pdf' : 'postnuptial-agreement.pdf')
  : (l === 'es' ? 'acuerdo-prenupcial.pdf' : 'prenuptial-agreement.pdf');
// The Android app tells the page whether a save, print or share really happened
// (window.onNativeSaved / onNativePrinted / onNativeShared). A newer request replaces an older one.
const nativeWaits = {};
function nativeAnswer(fn) {
  if (nativeWaits[fn]) nativeWaits[fn](false);
  return new Promise((res) => { nativeWaits[fn] = res; window[fn] = (ok) => { delete nativeWaits[fn]; res(!!ok); }; });
}
async function saveFile(blob, filename) {
  if (NATIVE) {
    const b64 = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
    const saved = nativeAnswer('onNativeSaved');
    if (NATIVE.saveFile) NATIVE.saveFile(b64, filename, blob.type || 'application/pdf'); else NATIVE.savePdf(b64, filename);
    if (!(await saved)) throw new Error('not saved');
    return true;
  }
  const dl = IN_CLAUDE ? await claude.use('downloads').catch(() => null) : null;
  if (dl) return dl.save({ filename, data: blob });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click();
}
// The vault offer (James, 2026-12-20). n=1: right after the paperwork payment. n=2: once more before the
// paperwork is handed over, if they said no the first time. Saying no is always fine.
function renderVaultOffer(n) {
  const p = vaultPriceText(), first = n === 1;
  if (flow.vault) return first ? go('q', firstQ()) : renderDone();
  const next = () => (first ? go('q', firstQ()) : (show(), toTop()));
  $('page').innerHTML = `<div class="progress"><div style="width:${first ? 30 : 96}%"></div></div>
    ${first ? `<p class="okmsg">✓ ${esc(t('paidOk'))}</p>` : ''}
    ${first ? `<p class="offerlead">${esc(t('offer1Lead'))}</p>` : ''}
    <h2>🔒 ${esc(t(first ? 'offer1H' : 'offerH'))}</h2>
    <p>${esc(tp(first ? 'offer1Text' : 'offerText', p))}</p>
    <ul class="offerlist">${t('offerPoints').map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    ${p ? `<div class="bigprice">${esc(p)}</div>` : ''}
    <p class="fine">${esc(t('offerSeparate'))}</p>
    <p class="errors" id="offerErr"></p>
    <div class="btnrow col"><button type="button" class="primary big" id="offerYes">${esc(tp('offerYes', p))}</button>
    <button type="button" class="skipbtn" id="offerNo">${esc(t(first ? 'offer1No' : 'offerNo'))}</button></div>
    <details class="terms"><summary>${esc(t('vaultTermsH'))}</summary><ul>${t('vaultTerms').map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>`;
  const seen = () => { if (first) flow.vaultOffer1Seen = true; else flow.vaultOfferSeen = true; save(); };
  $('offerYes').onclick = () => {
    seen();
    if (PAY_MODE === 'play') { $('offerYes').disabled = true; return buyVaultOnly($('offerErr')); }
    buyVaultOnly($('offerErr'), () => { if (first) flow.stage = 'q'; });
  };
  $('offerNo').onclick = () => { seen(); flow.vaultDeclined = true; save(); next(); };
  toTop();
}
// The vault code, shown once right after the vault is bought. They need it to upload their signed paperwork.
function renderVaultCode() {
  $('wizard').classList.add('hidden'); $('page').classList.remove('hidden');
  const c = flow.vaultCode;
  $('page').innerHTML = `<h2>🔑 ${esc(t('codeH'))}</h2>
    <p>${esc(t('codeText'))}</p>
    <div class="vaultcode" id="codeBox">${esc(c)}</div>
    ${flow.paidAt ? `<p class="paidon">${esc(t('codePaidOn', fmtDay(flow.paidAt)))}</p>` : ''}
    <p class="warn"><b>${esc(t('codeWarn'))}</b></p>
    <div class="btnrow"><button type="button" id="codeCopy">${esc(t('codeCopy'))}</button><button type="button" id="codeSave">${esc(t('codeSave'))}</button></div>
    <p class="fine" id="codeMsg"></p>
    <label class="check"><input type="checkbox" id="codeOk"> <span>${esc(t('codeAck'))}</span></label>
    <div class="nav"><span></span><button type="button" class="primary" id="codeNext" disabled>${esc(t('next'))}</button></div>`;
  $('codeOk').onchange = (e) => { $('codeNext').disabled = !e.target.checked; };
  $('codeCopy').onclick = async () => { try { await navigator.clipboard.writeText(c); $('codeMsg').textContent = t('codeCopied'); } catch (e) { $('codeMsg').textContent = t('codeCopyFail'); } };
  $('codeSave').onclick = () => saveFile(new Blob([t('codeFile', c, fmtDay(flow.paidAt))], { type: 'text/plain' }), 'vault-code.txt').then(() => { $('codeMsg').textContent = t('codeSaved'); }).catch(() => {});
  $('codeNext').onclick = () => { flow.vaultCodeNew = false; save(); show(); toTop(); };
  toTop();
}
async function printAgreement() {
  $('doneMsg').textContent = '';
  try {
    const blob = await PrenupPdf.pdfBlob(answers, STATIC.stateRules[answers.state], { lang, ...pdfExtras() });
    if (NATIVE && NATIVE.printPdf) {
      const b64 = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
      const printed = nativeAnswer('onNativePrinted');
      NATIVE.printPdf(b64, pdfName(lang));
      return await printed;
    }
    const w = window.open(URL.createObjectURL(blob)); if (!w) await saveFile(blob, pdfName(lang));
    return true;
  } catch (e) { $('doneMsg').textContent = t('notSaved'); return false; }
}
// "Send a copy": the phone's share screen with the agreement PDF, so they can send it to anyone.
async function sendCopy(l) {
  $('doneMsg').textContent = '';
  try {
    const blob = await PrenupPdf.pdfBlob(answers, STATIC.stateRules[answers.state], { lang: l, ...pdfExtras() });
    const name = pdfName(l);
    if (NATIVE && NATIVE.shareFile) {
      const b64 = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
      const shared = nativeAnswer('onNativeShared');
      NATIVE.shareFile(b64, name, 'application/pdf', t('sendCopyText'));
      return await shared;
    }
    const file = new File([blob], name, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name, text: t('sendCopyText') }); return true; } catch (e) { return false; /* closed the share screen */ }
    }
    await saveFile(blob, name);
    $('doneMsg').textContent = t('sendCopySaved');
    return true;
  } catch (e) { if (!/not saved/.test(e && e.message)) $('doneMsg').textContent = t('notSaved'); return false; }
}
async function download(l) {
  $('doneMsg').textContent = '';
  if (!STATIC) { location.href = `/api/download/${encodeURIComponent(flow.orderId || '')}?lang=${l}`; return; }
  try {
    const blob = await PrenupPdf.pdfBlob(answers, STATIC.stateRules[answers.state], { lang: l, ...pdfExtras() });
    await saveFile(blob, pdfName(l));
    if (NATIVE) $('doneMsg').textContent = t('savedNative');
    return true;
  } catch (e) { if (!/not saved/.test(e && e.message)) $('doneMsg').textContent = t('notSaved'); return false; }
}
async function downloadWord() {
  try {
    await saveFile(PrenupPdf.agreementDoc(answers, STATIC.stateRules[answers.state], lang, pdfExtras()), pdfName(lang).replace('.pdf', '.doc'));
    return true;
  } catch (e) { return false; }
}

// ---------- one download and one send per purchase ----------
// What a purchase includes: one copy out (download, Word or print), one send, and (after e-signing)
// one download of the signed copy. Spanish buyers also get the English copy once. A use counts only
// once the file was really saved, printed or sent. After that, another copy is bought again.
const ONCE_KINDS = ['dl', 'send', 'signed', 'en'];
const usesLeft = (k) => !flow.uses || !flow.uses[k];
async function useOnce(k, run) {
  if (!STATIC) return run();
  if (!usesLeft(k)) return buyAnotherCopy(k);
  if (!(await onceSheet(t('onceH_' + k), tp('onceText_' + k, priceText()), t('onceGo'), t('onceCancel')))) return false;
  const ok = await run();
  if (ok) { flow.uses = { ...(flow.uses || {}), [k]: 1 }; save(); if (flow.stage === 'done') { const m = $('doneMsg') ? $('doneMsg').textContent : ''; show(); if ($('doneMsg')) $('doneMsg').textContent = m; } }
  return ok;
}
function onceSheet(title, text, okLabel, cancelLabel) {
  return new Promise((done) => {
    const box = document.createElement('div');
    box.className = 'sheetwrap';
    box.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="sheetbar"></div>
      <h3>${esc(title)}</h3><p>${esc(text)}</p>
      <button type="button" class="primary big sheetbuy">${esc(okLabel)}</button>
      <button type="button" class="linkish sheetcancel">${esc(cancelLabel)}</button></div>`;
    document.body.appendChild(box);
    const end = (ok) => { box.remove(); done(ok); };
    box.querySelector('.sheetcancel').onclick = () => end(false);
    box.onclick = (e) => { if (e.target === box) end(false); };
    box.querySelector('.sheetbuy').onclick = () => end(true);
  });
}
async function buyAnotherCopy(k) {
  const p = priceText();
  if (!(await onceSheet(t('usedH_' + k), tp('usedText', p), tp('usedBuy', p), t('onceCancel')))) return false;
  if (PAY_MODE === 'play') { flow.buyingCopy = true; save(); NATIVE.buy(kind()); return false; }
  if (!(await testCheckout(t('sheetCopy', answers.agreementType === 'postnup'), p))) { if ($('doneMsg')) $('doneMsg').textContent = t('playCanceled'); return false; }
  gotAnotherCopy();
  return false;
}
function gotAnotherCopy() {
  flow.uses = {}; flow.buyingCopy = false; save();
  if (flow.stage === 'done') { show(); if ($('doneMsg')) $('doneMsg').textContent = t('copyBought'); }
}
function renderDone() {
  if (flow.signing && window.resumeSigning) return resumeSigning();
  if (STATIC && !flow.vault && !flow.vaultOfferSeen) return renderVaultOffer(2);
  if (STATIC && flow.vault && flow.vaultCode && !flow.codeEndOk) return renderCodeEnd();
  const st = curState(), s = stName(st);
  const blank = STATIC && window.PrenupPdf && !flow.signed ? PrenupPdf.blanks(answers, STATIC.stateRules[answers.state]) : [];
  const steps = STATIC && window.PrenupPdf && PrenupPdf.instructions ? PrenupPdf.instructions(answers, STATIC.stateRules[answers.state], lang, pdfExtras()).steps : [];
  $('page').innerHTML = `<div class="progress"><div style="width:100%"></div></div>
    <h2>${esc(t('doneH'))}</h2><p>${esc(t('doneIntro', s))}</p>
    ${blank.length ? `<div class="notice" id="blankNote">${esc(t('blankNote'))} <button type="button" class="linkish" id="blankGo">${esc(t('blankGo'))}</button></div>` : ''}
    <div class="btnrow"><button type="button" class="primary big" id="dlBtn">${esc(t('download'))}</button>
    ${lang === 'es' ? `<button type="button" id="dlEn">${esc(t('englishCopy'))}</button>` : ''}</div>
    ${STATIC ? `<div class="btnrow"><button type="button" id="sendCopy">📤 ${esc(t('sendCopy'))}</button></div><p class="fine">${esc(t('sendCopyHint'))}</p>
    <p class="fine usage">${esc(t('usage', usesLeft('dl'), usesLeft('send')))}</p>` : ''}
    ${STATIC ? `<p class="fine">${esc(t('otherFormats'))} <button type="button" class="linkish" id="dlWord">${esc(t('dlWord'))}</button> · <button type="button" class="linkish" id="dlPrint">${esc(t('dlPrint'))}</button></p>` : ''}
    ${STATIC && !flow.vault ? `<div class="vaultpick"><b id="vaultLaterH">🔒 ${esc(tp('vaultLaterH', vaultPriceText()))}</b><p class="fine">${esc(t('vaultLaterText'))}</p><button type="button" id="vaultLater">${esc(tp('offerYes', vaultPriceText()))}</button></div>` : ''}
    ${lang === 'es' ? `<p class="fine">${esc(t('englishCopyNote'))}</p>` : ''}
    <p class="errors" id="doneMsg"></p>
    <div id="signSection"></div>
    ${steps.length ? `<h3>${esc(t('nextH'))}</h3><ol class="steps">${steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}
    ${STATIC ? `<div class="likebox"><h3>${esc(t('likeH'))}</h3><div class="btnrow"><button type="button" id="shareBtn">📤 ${esc(t('shareBtn'))}</button><button type="button" id="rateBtn">⭐ ${esc(t('rateBtn'))}</button><button type="button" id="fbBtn">💬 ${esc(t('fbBtn'))}</button></div></div>` : ''}
    <div class="nav">${flow.signed ? '' : `<button type="button" id="doneEdit">${esc(t('editAnswers'))}</button>`}<button type="button" id="doneNew">${esc(t('startOver'))}</button></div>`;
  if (STATIC && window.renderSignSection) renderSignSection($('signSection'));
  $('dlBtn').onclick = () => useOnce('dl', () => download(lang));
  if ($('sendCopy')) $('sendCopy').onclick = () => useOnce('send', () => sendCopy(lang));
  if ($('dlWord')) $('dlWord').onclick = () => useOnce('dl', downloadWord);
  if ($('dlPrint')) $('dlPrint').onclick = () => useOnce('dl', printAgreement);
  if ($('vaultLater')) $('vaultLater').onclick = () => buyVaultOnly($('doneMsg'));
  wireLike();
  if ($('dlEn')) $('dlEn').onclick = () => useOnce('en', () => download('en'));
  // Back to the first page that still has something blank (the county is on the very first page).
  if ($('blankGo')) $('blankGo').onclick = () => {
    const i = cfg.questions.findIndex((sec) => sec.fields.some((f) => blank.includes(f.id)));
    if (i >= firstQ()) go('q', i); else { flow.startStep = Math.max(0, i); go('start'); }
  };
  if ($('doneEdit')) $('doneEdit').onclick = () => go('q', firstQ());
  let armed = false;
  $('doneNew').onclick = () => {
    if (!armed) { armed = true; $('doneMsg').textContent = t('startOverConfirm'); return; }
    answers = {}; flow = { stage: 'welcome', step: 1, paid: false }; save(); $('ack').checked = false; $('start').disabled = true; show(); toTop();
  };
}

// The vault code and payment date once more at the very end, with a button they must tap (James, 2026-12-20).
function renderCodeEnd() {
  const c = flow.vaultCode;
  $('page').innerHTML = `<div class="progress"><div style="width:98%"></div></div>
    <h2>🔑 ${esc(t('codeEndH'))}</h2><p>${esc(t('codeEndText'))}</p>
    <div class="vaultcode">${esc(c)}</div>
    ${flow.paidAt ? `<p class="paidon">${esc(t('codePaidOn', fmtDay(flow.paidAt)))}</p>` : ''}
    <div class="btnrow"><button type="button" id="ceSave">${esc(t('codeSave'))}</button></div><p class="fine" id="ceMsg"></p>
    <p class="warn"><b>${esc(t('codeCertify'))}</b></p>
    <div class="btnrow col"><button type="button" class="primary big" id="ceOk">${esc(t('codeCertifyBtn'))}</button></div>`;
  $('ceSave').onclick = () => saveFile(new Blob([t('codeFile', c, fmtDay(flow.paidAt))], { type: 'text/plain' }), 'vault-code.txt').then(() => { $('ceMsg').textContent = t('codeSaved'); }).catch(() => {});
  $('ceOk').onclick = () => { flow.codeEndOk = true; save(); show(); toTop(); };
  toTop();
}
// ---------- share, rate, feedback ----------
const shareText = () => t('shareText', STORE_URL);
async function shareApp(msgBox) {
  try {
    if (NATIVE && NATIVE.share) return NATIVE.share(shareText());
    if (navigator.share) return await navigator.share({ title: 'Prenuptials Now!', text: shareText() });
    await navigator.clipboard.writeText(shareText()); if (msgBox) msgBox.textContent = t('shareCopied');
  } catch (e) { /* closed the share screen */ }
}
function rateApp() {
  if (NATIVE && NATIVE.rate) return NATIVE.rate();
  window.open(STORE_URL, '_blank');
}
function renderFeedback() {
  const back = flow.stage;
  $('welcome').classList.add('hidden'); $('wizard').classList.add('hidden'); $('page').classList.remove('hidden');
  $('page').innerHTML = `<h2>💬 ${esc(t('fbH'))}</h2><p>${esc(t('fbText'))}</p>
    <div class="field"><textarea id="fbMsg" rows="5"></textarea></div>
    <div class="field"><label>${esc(t('fbEmail'))}</label><input type="email" id="fbEmail" value="${esc(answers.email || '')}"></div>
    <p class="errors" id="fbErr"></p>
    <div class="nav"><button type="button" id="fbBack">${esc(t('back'))}</button><button type="button" class="primary" id="fbSend">${esc(t('fbSend'))}</button></div>
    <p class="fine">${legalLinks()}</p>`;
  $('fbBack').onclick = () => { flow.stage = back; show(); toTop(); };
  $('fbSend').onclick = async () => {
    const msg = $('fbMsg').value.trim(); if (msg.length < 3) { $('fbErr').textContent = t('fbNeed'); return; }
    $('fbSend').disabled = true;
    if (window.PrenupVault && PrenupVault.feedback) await PrenupVault.feedback({ message: msg.slice(0, 4000), email: $('fbEmail').value.trim().slice(0, 200) || null, lang, app_version: IOS ? 'ios' : NATIVE ? 'android' : 'web' }).catch(() => {});
    $('page').innerHTML = `<h2>🙏 ${esc(t('fbThanks'))}</h2><div class="nav"><span></span><button type="button" class="primary" id="fbDone">${esc(t('cont'))}</button></div>`;
    $('fbDone').onclick = () => { flow.stage = back; show(); toTop(); };
  };
  toTop();
}
// ---------- privacy policy, terms, "Delete my data" ----------
const PRIVACY_URL = 'https://imissyoujobe-eng.github.io/prenup/privacy.html';
const TERMS_URL = 'https://imissyoujobe-eng.github.io/prenup/terms.html';
const SUPPORT_EMAIL = 'mcguirepixelart@gmail.com';
const legalLinks = () => `<a href="${PRIVACY_URL}" target="_blank" rel="noopener">${esc(t('privacyLink'))}</a> · <a href="${TERMS_URL}" target="_blank" rel="noopener">${esc(t('termsLink'))}</a>`;
function wireLegal() {
  document.querySelectorAll('a.privacyLink').forEach((a) => { a.href = PRIVACY_URL; });
  document.querySelectorAll('a.termsLink').forEach((a) => { a.href = TERMS_URL; });
}
function renderDelete() {
  const back = flow.stage;
  $('welcome').classList.add('hidden'); $('wizard').classList.add('hidden'); $('page').classList.remove('hidden');
  $('page').innerHTML = `<h2>🗑️ ${esc(t('delH'))}</h2><p>${esc(t('delIntro'))}</p>
    <h3>${esc(t('delPhoneH'))}</h3><p class="fine">${esc(t('delPhoneText'))}</p>
    <div class="btnrow"><button type="button" id="delPhone">${esc(t('delPhoneBtn'))}</button></div>
    <p class="errors" id="delPhoneMsg"></p>
    <h3>${esc(t('delServerH'))}</h3><p class="fine">${esc(t('delServerText'))}</p>
    <div class="field"><label>${esc(t('delEmail'))}</label><input type="email" id="delEmail" value="${esc(answers.email || '')}" autocomplete="email"></div>
    <details class="terms"><summary>${esc(t('delVaultH'))}</summary>
      <p class="fine">${esc(t('delVaultText'))}</p>
      <div class="field"><label>${esc(t('findNameA'))}</label><input type="text" id="delA" value="${esc(answers.aName || '')}"></div>
      <div class="field"><label>${esc(t('findDob'))}</label><input type="date" id="delDobA"></div>
      <div class="field"><label>${esc(t('findNameB'))}</label><input type="text" id="delB" value="${esc(answers.bName || '')}"></div>
      <div class="field"><label>${esc(t('findDob'))}</label><input type="date" id="delDobB"></div>
      <div class="field"><label>${esc(t('vaultPaidOn'))}</label><input type="date" id="delPaid" value="${esc(flow.paidAt || '')}"></div>
    </details>
    <div class="field"><label>${esc(t('delMsg'))}</label><textarea id="delNote" rows="3"></textarea></div>
    <p class="errors" id="delErr"></p>
    <div class="nav"><button type="button" id="delBack">${esc(t('back'))}</button><button type="button" class="primary" id="delSend">${esc(t('delSend'))}</button></div>
    <p class="fine">${esc(t('delOrEmail', SUPPORT_EMAIL))}</p>
    <p class="fine">${legalLinks()}</p>`;
  $('delBack').onclick = () => { flow.stage = back; show(); toTop(); };
  let armed = false;
  $('delPhone').onclick = async () => {
    if (!armed) { armed = true; $('delPhone').textContent = t('delPhoneSure'); $('delPhoneMsg').textContent = t('delPhoneWarn'); return; }
    if (window.PrenupVault && PrenupVault.eraseLocal) await PrenupVault.eraseLocal();
    try { Object.keys(localStorage).filter((k) => /^prenup/i.test(k)).forEach((k) => localStorage.removeItem(k)); } catch (e) {}
    answers = {}; flow = { stage: 'welcome', step: 1, paid: false };
    $('page').innerHTML = `<h2>✓ ${esc(t('delPhoneDone'))}</h2><div class="nav"><span></span><button type="button" class="primary" id="delOk">${esc(t('cont'))}</button></div>`;
    $('delOk').onclick = () => { location.hash = ''; location.reload(); };
  };
  $('delSend').onclick = async () => {
    const email = $('delEmail').value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { $('delErr').textContent = t('delNeedEmail'); return; }
    const d = { aName: $('delA').value.trim(), aDob: $('delDobA').value, bName: $('delB').value.trim(), bDob: $('delDobB').value, paidOn: $('delPaid').value };
    const full = d.aName && d.aDob && d.bName && d.bDob && d.paidOn;
    $('delSend').disabled = true; $('delErr').textContent = '';
    let ok = false;
    try {
      ok = window.PrenupVault && PrenupVault.deletionRequest && await PrenupVault.deletionRequest({
        email: email.slice(0, 200), lookup_hash: full ? await PrenupVault.lookupHash(d) : null,
        message: $('delNote').value.trim().slice(0, 2000) || null, lang });
    } catch (e) { ok = false; }
    $('delSend').disabled = false;
    if (!ok) { $('delErr').textContent = t('delFail', SUPPORT_EMAIL); return; }
    $('page').innerHTML = `<h2>✓ ${esc(t('delSentH'))}</h2><p>${esc(t('delSentText'))}</p><div class="nav"><span></span><button type="button" class="primary" id="delOk">${esc(t('cont'))}</button></div>`;
    $('delOk').onclick = () => { flow.stage = back; show(); toTop(); };
  };
  toTop();
}
if ($('wDel')) $('wDel').onclick = renderDelete;
wireLegal();
window.addEventListener('hashchange', () => { if (location.hash === '#delete') renderDelete(); });
function wireLike() {
  if ($('shareBtn')) $('shareBtn').onclick = () => shareApp($('doneMsg'));
  if ($('rateBtn')) $('rateBtn').onclick = rateApp;
  if ($('fbBtn')) $('fbBtn').onclick = renderFeedback;
}
if ($('wShare')) $('wShare').onclick = () => shareApp(null);
if ($('wFb')) $('wFb').onclick = renderFeedback;
// Returning customer with a vault code (sign.js draws that screen).
if ($('findBtn')) $('findBtn').onclick = () => { if (window.renderFind) { $('welcome').classList.add('hidden'); $('page').classList.remove('hidden'); renderFind(); } };
// iPhone: no screen for typing a vault code (see sign.js). Those customers upload from the finished page.
if (IOS && $('returnBtn')) $('returnBtn').classList.add('hidden');
if ($('returnBtn')) $('returnBtn').onclick = () => { if (window.renderReturn) { $('welcome').classList.add('hidden'); $('page').classList.remove('hidden'); renderReturn(); } };

// ---------- start ----------
(STATIC ? Promise.resolve(STATIC.config) : fetch('/api/config').then((r) => r.json())).then(async (c) => {
  cfg = c;
  await checkReturn();
  if (['q', 'offer', 'done'].includes(flow.stage) && !flow.paid) flow.stage = 'pay';
  // A Google Play payment that went through while the app was closed: hand it over now.
  if (PAY_MODE === 'play' && NATIVE.checkPurchases) NATIVE.checkPurchases();
  show();
  if (payPending && $('payErr')) $('payErr').textContent = t('payPending');
  if (location.hash === '#delete') renderDelete();   // web link for data deletion requests
});
show();

// Installable app (home screen). Not on Claude-hosted pages or inside the Android app.
if (!IN_CLAUDE && !NATIVE && 'serviceWorker' in navigator) navigator.serviceWorker.register(STATIC ? 'sw.js' : '/sw.js').catch(() => {});
