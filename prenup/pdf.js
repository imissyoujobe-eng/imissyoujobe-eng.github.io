(function(){
// Builds the agreement PDF from the user's answers and the state rules.
const PDFDocument = typeof window !== 'undefined' ? window.PDFDocument : require('pdfkit');

const money = (n) => '$' + Number(n || 0).toLocaleString('en-US');
const fmtDate = (d) => {
  if (!d) return '____________';
  const dt = new Date(d + 'T12:00:00');
  return isNaN(dt) ? d : dt.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
};

function buildClauses(a, st) {
  const pre = a.agreementType !== 'postnup';
  const A = a.aName, B = a.bName;
  const c = [];

  c.push(['Purpose', pre
    ? `${A} and ${B} (together, "the Parties") plan to marry on or about ${fmtDate(a.marriageDate)}. They make this Agreement to decide now how their property, debts and support will be handled if the marriage ends by divorce, separation or death. This Agreement takes effect only when the Parties marry.`
    : `${A} and ${B} (together, "the Parties") were married on ${fmtDate(a.marriageDate)}. They make this Agreement to decide how their property, debts and support will be handled if the marriage ends by divorce, separation or death. This Agreement takes effect when both Parties have signed it.`]);

  c.push(['Full disclosure', `Each Party has given the other a fair and reasonable disclosure of their property, income and debts, summarized in Schedule A (${A}) and Schedule B (${B}). Each Party had the chance to ask questions and request more information before signing.`]);

  c.push(['Separate property', a.premaritalProperty === 'separate'
    ? `All property each Party owned before the ${pre ? 'marriage' : 'date of marriage'}, including the items listed in that Party's Schedule, and all gifts and inheritances received by one Party at any time, is that Party's separate property. It stays separate even if it is used for the family or held in a joint account, unless the owner states otherwise in a signed writing.`
    : `Property each Party owned before the marriage, as listed in the Schedules, will be treated as shared marital property and divided equally if the marriage ends.`]);

  c.push(['Growth in value', a.appreciation === 'owner'
    ? `Any increase in value of a Party's separate property, including increases from the work or effort of either Party, stays that Party's separate property.`
    : `Any increase in value of a Party's separate property during the marriage will be shared equally by the Parties.`]);

  const mi = {
    state: `Income earned and property acquired during the marriage will be treated according to the law of ${st.name}${st.communityProperty ? ', which is a community property state' : ''}.`,
    separate: `Income each Party earns during the marriage, and property bought with that income, is that Party's separate property. Property titled in both names is owned equally.`,
    shared: `All income earned and property acquired by either Party during the marriage is shared marital property, owned equally, regardless of whose name it is in.`
  };
  c.push(['Income and property during the marriage', mi[a.maritalIncome] || mi.state]);

  if (a.business) c.push(['Business interests', `The following business interests remain the separate property of the owning Party, including their growth in value: ${a.business}`]);
  if (a.home) c.push(['Residence', a.home]);

  c.push(['Debts', a.debts === 'own'
    ? `Each Party remains solely responsible for debts they had before the marriage, including those listed in their Schedule, and will protect the other Party from any claim on those debts.`
    : `The Parties will share responsibility for debts each had before the marriage.`]);

  const sup = {
    law: `This Agreement does not change either Party's right to ask for spousal support (alimony). Support, if any, will be decided under the law of ${st.name}.`,
    waive: `Each Party gives up any right to spousal support, alimony or maintenance from the other, now and in the future, to the fullest extent the law allows.`,
    limit: `Spousal support, alimony or maintenance will be limited as follows: ${a.supportDetails || '[describe]'}.`
  };
  c.push(['Spousal support', sup[a.support] || sup.law]);

  c.push(['Death of a Party', a.death === 'waive'
    ? `Each Party gives up all rights to the other's estate that they would have only because of the marriage, including any elective share, homestead, family allowance and right to serve as administrator. Either Party may still leave property to the other by will or beneficiary designation.`
    : `This Agreement does not change either Party's rights to inherit from the other under the law or under any will.`]);

  c.push(['Children', `Nothing in this Agreement decides child support, custody or parenting time. Those matters are always decided based on the best interests of the child at the time.`]);

  if (a.extra) c.push(['Other agreed terms', a.extra]);

  const gives = [];
  if (a.premaritalProperty === 'separate') gives.push('a share of the other Party\'s separate property');
  if (a.maritalIncome === 'separate') gives.push('a share of the other Party\'s income and what is bought with it during the marriage');
  if (a.appreciation === 'owner') gives.push('a share of any growth in value of the other Party\'s separate property');
  if (a.support === 'waive') gives.push('spousal support (alimony)');
  if (a.support === 'limit') gives.push('spousal support above the limit stated above');
  if (a.death === 'waive') gives.push('inheritance rights such as an elective share');
  c.push(['Rights each Party is giving up', gives.length
    ? `In plain language: by signing, each Party may be giving up rights they would otherwise have under ${st.name} law, including ${gives.join('; ')}. Each Party understands this.`
    : `This Agreement mostly follows ${st.name} law. Each Party understands which rights it changes, as described above.`]);

  const counsel = [a.aLawyer && `${A} was advised by ${a.aLawyer}.`, a.bLawyer && `${B} was advised by ${a.bLawyer}.`].filter(Boolean).join(' ');
  c.push(['Legal advice', `Each Party was told they may have their own independent lawyer review this Agreement before signing. ${counsel || 'Each Party chose to sign without a lawyer, and does so knowingly.'} Each Party signs voluntarily, free of pressure, and understands this Agreement.`]);

  c.push(['Governing law', `This Agreement is governed by the law of the State of ${st.name}${st.statute ? ` (${st.statute})` : ''}, regardless of where the Parties later live.`]);
  c.push(['Severability', `If a court finds any part of this Agreement unenforceable, the rest of the Agreement stays in effect.`]);
  c.push(['Entire agreement', `This is the Parties' complete agreement on these subjects. It can be changed or revoked only by a written agreement signed by both Parties${st.execution.notaryRequired ? ' and notarized' : ''}.`]);
  return c;
}

function instructions(a, st) {
  const ex = st.execution;
  const post = a.agreementType === 'postnup';
  const notary = ex.notaryRequired || (post && st.postnupNotary);
  let wait;
  if (ex.waitingPeriodDays && ex.waitingRule === 'beforeWedding') wait = `Sign at least ${ex.waitingPeriodDays} days before the wedding. Earlier is better.`;
  else if (ex.waitingPeriodDays) wait = `Wait at least ${ex.waitingPeriodDays} full calendar days after you both receive this final version before you sign. Write down the date you received it.`;
  else wait = post ? 'Give each other time to review it before signing.' : 'Give each other time to review. Signing well before the wedding (30+ days is common) makes the agreement much harder to challenge.';
  const steps = st.signingSteps.length ? st.signingSteps.slice() : [
    'Both of you read the full agreement and the Schedules. Make sure every name, number and description is correct.',
    wait,
    (post && st.postnupNeedsLawyers) ? `In ${st.name}, each spouse must have their own separate lawyer for a postnuptial agreement. Do not sign until both lawyers have reviewed it.` :
      'Strongly consider having each person\'s own lawyer review it. This is the single best protection against the agreement being thrown out later.',
    notary ? 'Sign in front of a notary public (required in your state). Both of you bring a government photo ID. Do not sign before you are in front of the notary.' : 'Sign in front of a notary public. It is not strictly required in your state, but it makes the agreement much harder to challenge.',
    ex.witnessesRequired ? `Have ${ex.witnessesRequired} adult witnesses who are not related to you and are not named in the agreement watch you both sign, and have them sign the witness lines.` : null,
    'Each of you initials the bottom of every page, including the Schedules.',
    'Make copies. Each of you keeps a signed original in a safe place.'
  ].filter(Boolean);
  const filing = st.filingSteps.length ? st.filingSteps.slice() : [
    st.filing.recordingRequired ? `${st.name} recording rule: ${st.filing.text}` : `Do not file it with a court and do not attach it to your marriage license. The ${a.county ? a.county + ' County' : 'county'} clerk does not need a copy. Keep the signed originals.`,
    st.filing.recordingRequired ? null : `What ${st.name} says about recording: ${st.filing.text}`,
    'Give a copy to your estate-planning lawyer, and update wills and beneficiary designations so they match this agreement.'
  ].filter(Boolean);
  return { steps, filing };
}

function generatePdf(a, st, { preview = false } = {}) {
  const doc = new PDFDocument({ size: 'LETTER', margins: { top: 72, bottom: 72, left: 72, right: 72 }, bufferPages: true });
  const pre = a.agreementType !== 'postnup';
  const title = pre ? 'PRENUPTIAL AGREEMENT' : 'POSTNUPTIAL AGREEMENT';
  const h = (t) => doc.moveDown(0.6).font('Times-Bold').fontSize(12).text(t).moveDown(0.2).font('Times-Roman').fontSize(11.5);

  doc.font('Times-Bold').fontSize(16).text(title, { align: 'center' });
  doc.font('Times-Roman').fontSize(11).text(`State of ${st.name}${a.county ? ' · County of ' + a.county : ''}`, { align: 'center' }).moveDown(1);
  doc.fontSize(11.5).text(`This ${pre ? 'Prenuptial' : 'Postnuptial'} Agreement ("Agreement") is made on ____________, 20____, between ${a.aName}, of ${a.aAddress}, and ${a.bName}, of ${a.bAddress}.`, { align: 'justify' });

  buildClauses(a, st).forEach(([t, body], i) => { h(`${i + 1}. ${t}`); doc.text(body, { align: 'justify' }); });

  // Signatures
  doc.addPage();
  doc.font('Times-Bold').fontSize(13).text('SIGNATURES', { align: 'center' }).moveDown(1).font('Times-Roman').fontSize(11.5);
  doc.text('By signing below, each Party confirms they have read and understand this Agreement and the Schedules, made a full disclosure, and sign voluntarily.').moveDown(1.5);
  for (const n of [a.aName, a.bName]) {
    doc.text('_____________________________________        Date: _______________');
    doc.text(n).moveDown(1.5);
  }
  for (let w = 0; w < (st.execution.witnessesRequired || 0); w++) {
    doc.text(`Witness ${w + 1}: _____________________________   Printed name: ____________________`).moveDown(1);
  }
  h('NOTARY ACKNOWLEDGMENT');
  for (const n of [a.aName, a.bName]) {
    doc.text(`State of ${st.name}, County of ____________________`).moveDown(0.3);
    doc.text(`On ____________, 20____, before me, the undersigned notary public, personally appeared ${n}, proven to me on the basis of satisfactory evidence to be the person whose name is signed on this Agreement, and acknowledged that they signed it voluntarily.`, { align: 'justify' }).moveDown(0.5);
    doc.text('Notary signature: _________________________   My commission expires: __________   (Seal)').moveDown(1.2);
  }

  // Notice and waiver of counsel for any party without a lawyer, where the state calls for one
  if (st.noLawyerWaiverForm) {
    for (const [n, lawyer] of [[a.aName, a.aLawyer], [a.bName, a.bLawyer]]) {
      if (lawyer) continue;
      doc.addPage();
      doc.font('Times-Bold').fontSize(13).text('NOTICE OF WAIVER OF RIGHTS AND WAIVER OF INDEPENDENT COUNSEL', { align: 'center' }).moveDown(1).font('Times-Roman').fontSize(11.5);
      doc.font('Times-Bold').text('IMPORTANT: READ BEFORE SIGNING.').font('Times-Roman').moveDown(0.4);
      doc.text(`I, ${n}, understand that this Agreement changes rights I would otherwise have under ${st.name} law, including rights described in the section "Rights each Party is giving up." I was told I have the right to have my own independent lawyer review this Agreement. I am choosing not to, knowingly and voluntarily. I received a written explanation of the terms and effect of this Agreement in a language I read well.`, { align: 'justify' }).moveDown(0.8);
      doc.text('This Agreement and explanation were prepared by: ______________________________________').moveDown(0.3);
      doc.text('Language of the explanation: ____________________   Date I received the final Agreement: ____________').moveDown(1.5);
      doc.text('_____________________________________        Date: _______________').text(n);
    }
  }

  // Schedules
  for (const [lbl, name, inc, assets, debts] of [['A', a.aName, a.aIncome, a.aAssets, a.aDebts], ['B', a.bName, a.bIncome, a.bAssets, a.bDebts]]) {
    doc.addPage();
    doc.font('Times-Bold').fontSize(13).text(`SCHEDULE ${lbl}: FINANCIAL DISCLOSURE OF ${name.toUpperCase()}`, { align: 'center' }).moveDown(1);
    h('Yearly income'); doc.text(money(inc));
    h('Property and assets'); doc.text(assets || 'None listed.');
    h('Debts'); doc.text(debts || 'None listed.');
    doc.moveDown(2).text(`Initials: ${a.aName.split(' ')[0]} ______   ${a.bName.split(' ')[0]} ______`);
  }

  // Instructions
  const ins = instructions(a, st);
  doc.addPage();
  doc.font('Helvetica-Bold').fontSize(14).text(`How to sign and file in ${st.name}`).moveDown(0.3);
  doc.font('Helvetica').fontSize(9).fillColor('#666').text('Keep these instruction pages; they are not part of the agreement.').fillColor('black').moveDown(0.8);
  const warns = st.warnings.concat(a.agreementType === 'postnup' && st.postnupRules ? ['Postnuptial agreements: ' + st.postnupRules] : []);
  if (warns.length) {
    doc.font('Helvetica-Bold').fontSize(11).text(`${st.name} rules to know`).font('Helvetica').fontSize(10.5);
    warns.forEach((w) => doc.text('•  ' + w, { indent: 6 }).moveDown(0.2));
    doc.moveDown(0.6);
  }
  doc.font('Helvetica-Bold').fontSize(11).text('Signing checklist').font('Helvetica').fontSize(10.5);
  ins.steps.forEach((s, i) => doc.text(`${i + 1}.  ${s}`, { indent: 6 }).moveDown(0.2));
  doc.moveDown(0.6).font('Helvetica-Bold').fontSize(11).text('Filing and storage').font('Helvetica').fontSize(10.5);
  ins.filing.forEach((s, i) => doc.text(`${i + 1}.  ${s}`, { indent: 6 }).moveDown(0.2));
  doc.moveDown(1).font('Helvetica-Oblique').fontSize(8.5).fillColor('#555').text(
    'This document was prepared from your answers by a self-help document service. We are not a law firm and do not give legal advice. Laws change and vary by state and county; a court may refuse to enforce an agreement that was signed under pressure, without full disclosure, or that is very unfair. Having a licensed attorney in your state review the agreement is strongly recommended.' +
    (st.verified ? '' : ' State-specific rules for this state are pending legal review.'));

  // Footer + watermark on every page
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(8).fillColor('#888').text(`Page ${i + 1} of ${range.count}`, 72, doc.page.height - 45, { align: 'center', width: doc.page.width - 144 });
    doc.page.margins.bottom = bottom;
    if (preview) {
      doc.save().rotate(-35, { origin: [306, 396] }).font('Helvetica-Bold').fontSize(64).fillColor('#d33', 0.18)
        .text('PREVIEW', 0, 360, { align: 'center', width: 612 }).restore();
    }
    doc.fillColor('black', 1);
  }
  doc.end();
  return doc;
}

// Browser helper: resolves to a PDF Blob.
function pdfBlob(a, st, opts) {
  return new Promise((resolve, reject) => {
    const doc = generatePdf(a, st, opts), parts = [];
    doc.on('data', (c) => parts.push(c));
    doc.on('end', () => resolve(new Blob(parts, { type: 'application/pdf' })));
    doc.on('error', reject);
  });
}

if (typeof module !== 'undefined') module.exports = { generatePdf, buildClauses, instructions };
else window.PrenupPdf = { generatePdf, pdfBlob };

})();