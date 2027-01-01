(function(){
// Checks answers against the questions and state rules. Shared by the server and the browser-only build.
const MSG = {
  en: {
    missing: 'Missing answers', pick: 'Pick a state', na: (s) => `Not available in ${s}.`,
    required: (l) => `"${l}" is required`, long: (l) => `"${l}" is too long`,
    years: 'Enter a whole number of years from 1 to 50 for the short-marriage option.',
    blocked: (s) => `${s} law does not allow a prenup to waive or limit spousal support. Please choose "Leave it to the court".`,
    counsel: (s) => `In ${s}, a spousal support waiver or limit only holds up if each person has their own lawyer. Add both lawyers' names, or choose "Leave it to the court".`,
    postnup: (s) => `In ${s}, each spouse needs their own lawyer for a postnuptial agreement. Add both lawyers' names to continue.`
  },
  es: {
    missing: 'Faltan respuestas', pick: 'Elija un estado', na: (s) => `No disponible en ${s}.`,
    required: (l) => `"${l}" es obligatorio`, long: (l) => `"${l}" es demasiado largo`,
    years: 'Escriba un número entero de años, del 1 al 50, para la opción de matrimonio corto.',
    blocked: (s) => `La ley de ${s} no permite que un acuerdo prenupcial elimine o limite la pensión conyugal. Elija "Que lo decida el tribunal".`,
    counsel: (s) => `En ${s}, renunciar a la pensión conyugal o limitarla solo es válido si cada persona tiene su propio abogado. Agregue los nombres de ambos abogados o elija "Que lo decida el tribunal".`,
    postnup: (s) => `En ${s}, cada cónyuge necesita su propio abogado para un acuerdo posnupcial. Agregue los nombres de ambos abogados para continuar.`
  }
};

// Before paying only the state and county are needed.
function validateStart(a, STATES, lang = 'en') {
  const M = MSG[lang] || MSG.en;
  if (!a || typeof a !== 'object') return [M.missing];
  const st = STATES[a.state];
  if (!st) return [M.pick];
  if (st.available === false) return [(lang === 'es' && st.es && st.es.unavailableMessage) || st.unavailableMessage || M.na(st.name)];
  const skip = a.__skipped || {};
  if (!String(a.county || '').trim() && !skip.county) return [lang === 'es' ? 'Elija su condado' : 'Pick your county'];
  if (a.agreementType !== 'prenup' && a.agreementType !== 'postnup') return [lang === 'es' ? 'Elija prenupcial o posnupcial' : 'Pick prenup or postnup'];
  for (const k of ['county', 'aName', 'aAddress', 'bName', 'bAddress']) if (a[k] != null && String(a[k]).length > 300) return [M.long(k)];
  return [];
}

// Lays the Spanish labels (data/questions.es.json) over the English question list.
function localizeQuestions(Q, E) {
  if (!E) return Q;
  return Q.map((sec, i) => ({ ...sec, ...(E.sections[i] || {}), fields: sec.fields.map((f) => {
    const e = E.fields[f.id] || {};
    return { ...f, label: e.label || f.label, options: f.options && f.options.map((o) => ({ ...o, label: (e.options && e.options[o.value]) || o.label })) };
  }) }));
}

// QUESTIONS should be in the same language as lang, so error messages quote the labels the person saw.
function validateAnswers(a, STATES, QUESTIONS, lang = 'en') {
  const M = MSG[lang] || MSG.en;
  const errs = [];
  const skip = (a && a.__skipped) || {}; // skipped on purpose: printed blank, to fill in by hand
  if (!a || typeof a !== 'object') return [M.missing];
  if (!STATES[a.state]) errs.push(M.pick);
  else if (STATES[a.state].available === false) { const x = STATES[a.state]; errs.push((lang === 'es' && x.es && x.es.unavailableMessage) || (lang !== 'es' && x.unavailableMessage) || M.na(lang === 'es' && x.es ? x.es.name : x.name)); }
  for (const sec of QUESTIONS) for (const f of sec.fields) {
    const shown = !f.showIf || Object.entries(f.showIf).every(([k, v]) => a[k] === v);
    if (f.required && shown && !skip[f.id] && !String(a[f.id] ?? '').trim()) errs.push(M.required(f.label));
    if (a[f.id] != null && String(a[f.id]).length > 5000) errs.push(M.long(f.label));
  }
  if (a.shortMarriage === 'custom' && String(a.shortMarriageYears ?? '').trim() && !(/^\d{1,2}$/.test(String(a.shortMarriageYears).trim()) && +a.shortMarriageYears >= 1 && +a.shortMarriageYears <= 50)) errs.push(M.years);
  const st = STATES[a.state];
  if (st) {
    const name = lang === 'es' && st.es ? st.es.name : st.name;
    if (st.supportWaiver === 'blocked' && a.support && a.support !== 'law') errs.push(M.blocked(name));
    if (st.supportWaiver === 'counsel' && a.support && a.support !== 'law' && !(a.aLawyer && a.bLawyer)) errs.push(M.counsel(name));
    if (a.agreementType === 'postnup' && st.postnupNeedsLawyers && !((a.aLawyer || skip.aLawyer) && (a.bLawyer || skip.bLawyer))) errs.push(M.postnup(name));
  }
  return errs;
}

if (typeof module !== 'undefined') module.exports = { validateAnswers, validateStart, localizeQuestions };
else { window.validateAnswers = validateAnswers; window.localizeQuestions = localizeQuestions; }

})();