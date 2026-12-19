// Guided Q&A wizard with talk-to-text, preview and checkout.
const $ = (id) => document.getElementById(id);
let cfg, step = 0;
// STATIC is set by the browser-only build (no server): PDFs are made on the device, payment is skipped.
const STATIC = window.STATIC_CONFIG || null;
let answers = {};
try { answers = JSON.parse(localStorage.getItem('prenupAnswers') || '{}'); } catch (e) {}
const save = () => { try { localStorage.setItem('prenupAnswers', JSON.stringify(answers)); } catch (e) {} };
// Where the app runs: the Android app (native bridge), a Claude-hosted page, or a normal browser.
const NATIVE = window.PrenupApp || null;
const IN_CLAUDE = !!(STATIC && window.claude && !NATIVE);
let Speech = NATIVE ? true : IN_CLAUDE ? null : (window.SpeechRecognition || window.webkitSpeechRecognition);
let dictation = null; // Claude-hosted pages: speech comes from the page host instead of the browser
if (IN_CLAUDE) {
  claude.use('dictation').then((d) => { if (d) { dictation = d; Speech = true; if (cfg && !$('wizard').classList.contains('hidden')) render(); } }).catch(() => {});
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const visible = (f) => !f.showIf || Object.entries(f.showIf).every(([k, v]) => answers[k] === v);

function fieldHtml(f) {
  const v = answers[f.id] ?? '';
  const req = f.required ? ' *' : '';
  let input;
  if (f.type === 'radio') {
    const st = cfg.states.find((s) => s.code === answers.state);
    const opts = f.id === 'support' && st && st.supportWaiver === 'blocked' ? f.options.filter((o) => o.value === 'law') : f.options;
    input = opts.map((o) => `<label class="radio"><input type="radio" name="${f.id}" value="${esc(o.value)}" ${v === o.value ? 'checked' : ''}> ${esc(o.label)}</label>`).join('');
  } else if (f.type === 'state') {
    input = `<select name="${f.id}"><option value="">Choose a state…</option>${cfg.states.map((s) => `<option value="${s.code}" ${v === s.code ? 'selected' : ''} ${s.available ? '' : 'disabled'}>${esc(s.name)}${s.available ? '' : ' (not available)'}</option>`).join('')}</select>`;
  } else if (f.type === 'textarea') {
    input = `<div class="voicewrap"><textarea name="${f.id}">${esc(v)}</textarea>${micBtn(f)}</div>`;
  } else {
    input = `<div class="voicewrap"><input type="${f.type}" name="${f.id}" value="${esc(v)}">${micBtn(f)}</div>`;
  }
  return `<div class="field" data-id="${f.id}"><label>${esc(f.label)}${req}</label>${input}${noteFor(f)}</div>`;
}
// State-specific heads-up shown under a question.
function noteFor(f) {
  const st = cfg.states.find((s) => s.code === answers.state);
  if (!st) return '';
  let n = '';
  if (f.id === 'state' && !st.available) n = st.unavailableMessage || `Sorry, we're not available in ${st.name} yet.`;
  if (f.id === 'marriageDate' && st.waitingPeriodDays) n = st.waitingRule === 'beforeWedding' ? `${st.name}: you must sign at least ${st.waitingPeriodDays} days before the wedding.` : `${st.name}: you must wait ${st.waitingPeriodDays} days between getting the final agreement and signing it.`;
  if (f.id === 'support' && st.supportWaiver === 'blocked') n = `${st.name} law doesn't let a prenup waive or limit spousal support, so this follows state law.`;
  if (f.id === 'support' && st.supportWaiver === 'counsel') n = `${st.name}: a support waiver or limit only holds up if each of you has your own lawyer.`;
  if (f.id === 'aLawyer' && answers.agreementType === 'postnup' && st.postnupNeedsLawyers) n = `${st.name} requires each spouse to have their own lawyer for a postnup.`;
  return n ? `<p class="note">${esc(n)}</p>` : '';
}
const micBtn = (f) => (f.voice && Speech ? `<button type="button" class="mic" data-for="${f.id}" title="Tap and talk">🎤</button>` : '');

function render() {
  const sec = cfg.questions[step];
  $('secTitle').textContent = sec.section;
  $('secIntro').textContent = sec.intro || '';
  $('form').innerHTML = sec.fields.filter(visible).map(fieldHtml).join('');
  $('bar').style.width = `${(step / cfg.questions.length) * 100}%`;
  $('back').style.visibility = step === 0 ? 'hidden' : 'visible';
  $('errors').textContent = '';
}

$('form').addEventListener('input', (e) => {
  if (!e.target.name) return;
  answers[e.target.name] = e.target.value;
  save();
  if (e.target.type === 'radio' || e.target.tagName === 'SELECT') render(); // re-evaluate showIf fields
});

// Talk-to-text: tap mic, speak, words are appended to the field.
let rec = null;
$('form').addEventListener('click', (e) => {
  const btn = e.target.closest('.mic');
  if (!btn) return;
  if (rec) { rec.stop(); return; }
  const el = $('form').querySelector(`[name="${btn.dataset.for}"]`);
  if (dictation) { dictate(btn, el); return; }
  if (NATIVE) { NATIVE.listen(el.name); return; }
  rec = new Speech();
  rec.lang = 'en-US'; rec.interimResults = false; rec.continuous = el.tagName === 'TEXTAREA';
  btn.classList.add('on');
  rec.onresult = (ev) => {
    const said = Array.from(ev.results).slice(ev.resultIndex).map((r) => r[0].transcript).join(' ').trim();
    el.value = (el.value ? el.value.trim() + ' ' : '') + said;
    answers[el.name] = el.value; save();
  };
  rec.onend = rec.onerror = () => { btn.classList.remove('on'); rec = null; };
  rec.start();
});

// The Android app sends recognized speech back here.
window.onNativeSpeech = (name, text) => {
  const el = $('form').querySelector(`[name="${name}"]`);
  if (!el || !text) return;
  el.value = (el.value ? el.value.trim() + ' ' : '') + text.trim();
  answers[name] = el.value; save();
};

function dictate(btn, el) {
  const offs = [];
  rec = { stop: () => dictation.stop().catch(() => {}) };
  btn.classList.add('on');
  offs.push(dictation.onFinal(({ text }) => {
    el.value = (el.value ? el.value.trim() + ' ' : '') + text.trim();
    answers[el.name] = el.value; save();
  }));
  offs.push(dictation.onState(({ state }) => {
    if (state === 'idle') { btn.classList.remove('on'); rec = null; offs.forEach((o) => typeof o === 'function' && o()); }
  }));
  dictation.start().catch(() => { btn.classList.remove('on'); rec = null; });
}

function checkStep() {
  const missing = cfg.questions[step].fields.filter((f) => f.required && visible(f) && !String(answers[f.id] ?? '').trim());
  const st = cfg.states.find((s) => s.code === answers.state);
  if (st && !st.available && cfg.questions[step].fields.some((f) => f.id === 'state')) { $('errors').textContent = st.unavailableMessage || `Sorry, we're not available in ${st.name} yet.`; return false; }
  $('errors').textContent = missing.length ? 'Please answer: ' + missing.map((f) => f.label).join('; ') : '';
  return !missing.length;
}

$('start').onclick = () => { $('welcome').classList.add('hidden'); $('wizard').classList.remove('hidden'); render(); };
$('back').onclick = () => { step--; render(); };
$('next').onclick = () => {
  if (!checkStep()) return;
  if (step < cfg.questions.length - 1) { step++; render(); window.scrollTo(0, 0); return; }
  $('wizard').classList.add('hidden'); $('review').classList.remove('hidden'); loadPreview();
};
// Phone back button (Android app): step back through the questions. Returns false when there's nowhere to go.
window.prenupBack = () => {
  if (!$('review').classList.contains('hidden')) { $('review').classList.add('hidden'); $('wizard').classList.remove('hidden'); render(); return true; }
  if (!$('wizard').classList.contains('hidden')) {
    if (step > 0) { step--; render(); } else { $('wizard').classList.add('hidden'); $('welcome').classList.remove('hidden'); }
    return true;
  }
  return false;
};
$('editBtn').onclick = () => { step = 0; $('review').classList.add('hidden'); $('wizard').classList.remove('hidden'); render(); };

let previewUrl;
let previewBlob;
async function makePdf(preview) {
  const errs = window.validateAnswers(answers, STATIC.stateRules, cfg.questions);
  if (errs.length) throw errs;
  return PrenupPdf.pdfBlob(answers, STATIC.stateRules[answers.state], { preview });
}
async function saveFile(blob, filename) {
  if (NATIVE) {
    const b64 = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
    NATIVE.savePdf(b64, filename);
    return;
  }
  const dl = IN_CLAUDE ? await claude.use('downloads').catch(() => null) : null;
  if (dl) return dl.save({ filename, data: blob });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click();
}
async function loadPreview() {
  $('payErrors').textContent = '';
  let blob;
  if (STATIC) {
    try { blob = await makePdf(true); } catch (e) { $('payErrors').textContent = [].concat(e).join('; '); return; }
  } else {
    const r = await fetch('/api/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(answers) });
    if (!r.ok) { $('payErrors').textContent = ((await r.json()).errors || []).join('; '); return; }
    blob = await r.blob();
  }
  previewBlob = blob;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(blob);
  if (NATIVE) $('previewFrame').classList.add('hidden'); // Android's WebView can't show PDFs inline; "Open free preview" saves it
  else $('previewFrame').src = previewUrl;
}
$('previewBtn').onclick = () => {
  if (!previewBlob) return;
  if (STATIC) saveFile(previewBlob, 'preview.pdf').catch(() => {});
  else window.open(previewUrl, '_blank');
};
$('agree').onchange = (e) => { $('pay').disabled = !e.target.checked; };
$('pay').onclick = async () => {
  $('pay').disabled = true; $('payErrors').textContent = '';
  if (STATIC) {
    try {
      const blob = await makePdf(false);
      await saveFile(blob, (answers.agreementType === 'postnup' ? 'postnuptial' : 'prenuptial') + '-agreement.pdf');
      $('payErrors').textContent = NATIVE ? 'Choose where to save your PDF.' : 'Your PDF was created. No payment was taken.';
    } catch (e) { $('payErrors').textContent = Array.isArray(e) ? e.join('; ') : 'The download was not saved.'; }
    $('pay').disabled = false;
    return;
  }
  const r = await fetch('/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(answers) });
  const d = await r.json();
  if (!r.ok) { $('payErrors').textContent = (d.errors || []).join('; '); $('pay').disabled = false; return; }
  location.href = d.url;
};

(STATIC ? Promise.resolve(STATIC.config) : fetch('/api/config').then((r) => r.json())).then((c) => {
  cfg = c;
  if (c.testMode) $('testNote').classList.remove('hidden');
});

// Installable app (home screen). Not on Claude-hosted pages or inside the Android app.
if (!IN_CLAUDE && !NATIVE && 'serviceWorker' in navigator) navigator.serviceWorker.register(STATIC ? 'sw.js' : '/sw.js').catch(() => {});
