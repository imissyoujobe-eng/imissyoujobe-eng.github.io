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

// Language: English or Spanish. Remembered on this device.
let lang = 'en';
try { lang = localStorage.getItem('prenupLang') || ((navigator.language || '').toLowerCase().startsWith('es') ? 'es' : 'en'); } catch (e) {}
if (lang !== 'es') lang = 'en';
const t = (k, ...args) => { const v = (I18N[lang] || I18N.en)[k] ?? I18N.en[k]; return typeof v === 'function' ? v(...args) : v; };
// Questions in the current language (Spanish labels laid over the English structure).
function questions() {
  return lang === 'es' && cfg.questionsEs ? localizeQuestions(cfg.questions, cfg.questionsEs) : cfg.questions;
}
const stName = (s) => (lang === 'es' && s.nameEs) || s.name;
function applyLang() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    let k = el.dataset.i18n;
    if (STATIC && (k === 'pay' || k === 'testNote')) k += 'Static';
    el.textContent = t(k);
  });
  $('langBtn').textContent = t('switchTo');
  $('langBtn').lang = t('switchLang');
  if (cfg && !$('wizard').classList.contains('hidden')) render();
  if (cfg && !$('review').classList.contains('hidden')) { loadPreview(); showEnCopy(); }
}
$('langBtn').onclick = () => {
  lang = lang === 'es' ? 'en' : 'es';
  try { localStorage.setItem('prenupLang', lang); } catch (e) {}
  applyLang();
};
const showEnCopy = () => $('enCopyWrap').classList.toggle('hidden', lang !== 'es');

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
    input = `<select name="${f.id}"><option value="">${esc(t('chooseState'))}</option>${cfg.states.map((s) => `<option value="${s.code}" ${v === s.code ? 'selected' : ''} ${s.available ? '' : 'disabled'}>${esc(stName(s))}${s.available ? '' : esc(t('notAvailable'))}</option>`).join('')}</select>`;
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
  const name = stName(st);
  if (f.id === 'state' && !st.available) n = (lang === 'es' ? st.unavailableMessageEs : st.unavailableMessage) || t('notInState', name);
  if (f.id === 'marriageDate' && st.waitingPeriodDays) n = st.waitingRule === 'beforeWedding' ? t('waitWedding', name, st.waitingPeriodDays) : t('waitSigning', name, st.waitingPeriodDays);
  if (f.id === 'support' && st.supportWaiver === 'blocked') n = t('supportBlocked', name);
  if (f.id === 'support' && st.supportWaiver === 'counsel') n = t('supportCounsel', name);
  if (f.id === 'aLawyer' && answers.agreementType === 'postnup' && st.postnupNeedsLawyers) n = t('postnupLawyers', name);
  return n ? `<p class="note">${esc(n)}</p>` : '';
}
const micBtn = (f) => (f.voice && Speech ? `<button type="button" class="mic" data-for="${f.id}" title="${esc(t('mic'))}">🎤</button>` : '');

function render() {
  const qs = questions(), sec = qs[step];
  $('secTitle').textContent = sec.section;
  $('secIntro').textContent = sec.intro || '';
  $('form').innerHTML = sec.fields.filter(visible).map(fieldHtml).join('');
  $('bar').style.width = `${(step / qs.length) * 100}%`;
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
  if (NATIVE) { NATIVE.listen(el.name, lang === 'es' ? 'es-US' : 'en-US'); return; }
  rec = new Speech();
  rec.lang = lang === 'es' ? 'es-US' : 'en-US'; rec.interimResults = false; rec.continuous = el.tagName === 'TEXTAREA';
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
  const qs = questions();
  const missing = qs[step].fields.filter((f) => f.required && visible(f) && !String(answers[f.id] ?? '').trim());
  const st = cfg.states.find((s) => s.code === answers.state);
  if (st && !st.available && qs[step].fields.some((f) => f.id === 'state')) { $('errors').textContent = (lang === 'es' ? st.unavailableMessageEs : st.unavailableMessage) || t('notInState', stName(st)); return false; }
  $('errors').textContent = missing.length ? t('pleaseAnswer') + missing.map((f) => f.label).join('; ') : '';
  return !missing.length;
}

$('start').onclick = () => { $('welcome').classList.add('hidden'); $('wizard').classList.remove('hidden'); render(); };
$('back').onclick = () => { step--; render(); };
$('next').onclick = () => {
  if (!checkStep()) return;
  if (step < cfg.questions.length - 1) { step++; render(); window.scrollTo(0, 0); return; }
  showEnCopy();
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
async function makePdf(preview, pdfLang = lang) {
  const errs = window.validateAnswers(answers, STATIC.stateRules, questions(), lang);
  if (errs.length) throw errs;
  return PrenupPdf.pdfBlob(answers, STATIC.stateRules[answers.state], { preview, lang: pdfLang });
}
const pdfName = (l) => answers.agreementType === 'postnup'
  ? (l === 'es' ? 'acuerdo-posnupcial.pdf' : 'postnuptial-agreement.pdf')
  : (l === 'es' ? 'acuerdo-prenupcial.pdf' : 'prenuptial-agreement.pdf');
const body = () => JSON.stringify({ ...answers, lang });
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
    const r = await fetch('/api/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body() });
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
  if (STATIC) saveFile(previewBlob, lang === 'es' ? 'vista-previa.pdf' : 'preview.pdf').catch(() => {});
  else window.open(previewUrl, '_blank');
};
// Spanish users can also save the same agreement in English (US courts work in English).
$('enCopy').onclick = async () => {
  $('payErrors').textContent = '';
  if (!STATIC) { // server version: the English copy comes with the paid download page
    $('payErrors').textContent = t('englishCopyNote');
    return;
  }
  try { await saveFile(await makePdf(false, 'en'), pdfName('en')); } catch (e) { $('payErrors').textContent = Array.isArray(e) ? e.join('; ') : t('notSaved'); }
};
$('agree').onchange = (e) => { $('pay').disabled = !e.target.checked; };
$('pay').onclick = async () => {
  $('pay').disabled = true; $('payErrors').textContent = '';
  if (STATIC) {
    try {
      const blob = await makePdf(false);
      await saveFile(blob, pdfName(lang));
      $('payErrors').textContent = NATIVE ? t('savedNative') : t('created');
    } catch (e) { $('payErrors').textContent = Array.isArray(e) ? e.join('; ') : t('notSaved'); }
    $('pay').disabled = false;
    return;
  }
  const r = await fetch('/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body() });
  const d = await r.json().catch(() => ({ errors: [t('payStartFail')] }));
  if (!r.ok) { $('payErrors').textContent = (d.errors || []).join('; '); $('pay').disabled = false; return; }
  location.href = d.url;
};

(STATIC ? Promise.resolve(STATIC.config) : fetch('/api/config').then((r) => r.json())).then((c) => {
  cfg = c;
  if (c.testMode) $('testNote').classList.remove('hidden');
  applyLang();
});

// Installable app (home screen). Not on Claude-hosted pages or inside the Android app.
if (!IN_CLAUDE && !NATIVE && 'serviceWorker' in navigator) navigator.serviceWorker.register(STATIC ? 'sw.js' : '/sw.js').catch(() => {});
