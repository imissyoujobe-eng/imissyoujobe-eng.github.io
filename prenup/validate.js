(function(){
// Checks answers against the questions and state rules. Shared by the server and the browser-only build.
function validateAnswers(a, STATES, QUESTIONS) {
  const errs = [];
  if (!a || typeof a !== 'object') return ['Missing answers'];
  if (!STATES[a.state]) errs.push('Pick a state');
  else if (STATES[a.state].available === false) errs.push(STATES[a.state].unavailableMessage || `Not available in ${STATES[a.state].name}.`);
  for (const sec of QUESTIONS) for (const f of sec.fields) {
    const shown = !f.showIf || Object.entries(f.showIf).every(([k, v]) => a[k] === v);
    if (f.required && shown && !String(a[f.id] ?? '').trim()) errs.push(`"${f.label}" is required`);
    if (a[f.id] != null && String(a[f.id]).length > 5000) errs.push(`"${f.label}" is too long`);
  }
  const st = STATES[a.state];
  if (st) {
    if (st.supportWaiver === 'blocked' && a.support && a.support !== 'law') errs.push(`${st.name} law does not allow a prenup to waive or limit spousal support. Please choose "Leave it to the court".`);
    if (st.supportWaiver === 'counsel' && a.support && a.support !== 'law' && !(a.aLawyer && a.bLawyer)) errs.push(`In ${st.name}, a spousal support waiver or limit only holds up if each person has their own lawyer. Add both lawyers' names, or choose "Leave it to the court".`);
    if (a.agreementType === 'postnup' && st.postnupNeedsLawyers && !(a.aLawyer && a.bLawyer)) errs.push(`In ${st.name}, each spouse needs their own lawyer for a postnuptial agreement. Add both lawyers' names to continue.`);
  }
  return errs;
}

if (typeof module !== 'undefined') module.exports = { validateAnswers };
else window.validateAnswers = validateAnswers;

})();