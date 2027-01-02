// Signing and the document vault, shown on the "done" page. Loaded after app.js and uses its helpers
// (answers, flow, save, t, esc, $, saveFile, pdfName, STATIC, NATIVE, lang, curState, stName, toTop).
//
// E-sign in the app where the state's e-signature law covers prenups (states.json esign === 'ok').
// Everywhere else: print, sign on paper (notary/witnesses as the state requires), then upload photos or a scan.
// With the vault add-on, the signed copy goes to the secure vault along with a mailing address on file.
(function () {
  const rules = () => STATIC.stateRules[answers.state] || {};
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z\u00c0-\u024f]+/g, ' ').trim();
  // California: a party without a lawyer signs the separate counsel waiver in ink, so the whole thing goes on paper.
  const hasBlanks = () => !!answers.state && PrenupPdf.blanks(answers, rules()).length > 0; // nobody signs on screen with parts still blank
  const canESign = () => rules().esign === 'ok' && !hasBlanks() && !(answers.state === 'CA' && (!answers.aLawyer || !answers.bLawyer));
  const parties = () => [['a', answers.aName], ['b', answers.bName]];
  let pages = [];          // photos of signed pages (paper path), in order
  let signedBlob = null;   // the final signed PDF for this session

  // ---------- the section on the done page ----------
  window.renderSignSection = function (box) {
    const st = curState(), s = stName(st), signed = flow.signed;
    let html = `<div class="signbox"><h3>${esc(t('signH'))}</h3>`;
    if (signed) {
      html += `<p class="okmsg">✓ ${esc(t(signed.how === 'esign' ? 'signedE' : 'signedPaper'))}</p>`;
      if (signed.how === 'esign') html += `<div class="btnrow"><button type="button" class="primary" id="sgDl">${esc(t('dlSigned'))}</button></div>`;
    } else if (canESign()) {
      html += `<p>${esc(t('signEIntro', s))}</p>
        <div class="btnrow"><button type="button" class="primary big" id="sgStart">✍️ ${esc(t('signEBtn'))}</button></div>
        <p class="fine">${esc(t('signENotary'))} <button type="button" class="linkish" id="sgPaper">${esc(t('signPaperInstead'))}</button></p>`;
    } else {
      html += `<p>${esc(t(rules().esign === 'ok' && hasBlanks() ? 'signBlank' : rules().esign === 'ron' ? 'signPaperRon' : 'signPaperOnly', s))}</p>`;
      if (flow.vault) html += (flow.vaultInfo && flow.vaultInfo.agreed && flow.vaultInfo.codeOk)
        ? `<div class="btnrow"><button type="button" class="primary" id="sgUp">📷 ${esc(t('uploadBtn'))}</button></div>`
        : `<p class="fine">${esc(t('uploadAfterInfo'))}</p>`;
    }
    html += '</div>';
    if (flow.vault) html += vaultBox();
    box.innerHTML = html;
    const on = (id, fn) => { if ($(id)) $(id).onclick = fn; };
    on('sgStart', () => { flow.signing = { step: 'a', sigs: {} }; save(); renderSign(); });
    on('sgPaper', () => renderPaper());
    on('sgUp', () => renderPaper());
    on('sgDl', () => downloadSigned());
    wireVault();
  };

  window.resumeSigning = () => renderSign();

  // ---------- e-sign: one screen per person, on this phone ----------
  function renderSign() {
    const who = flow.signing.step, name = who === 'a' ? answers.aName : answers.bName;
    $('page').innerHTML = `<div class="progress"><div style="width:${who === 'a' ? 92 : 96}%"></div></div>
      <h2>${esc(t('signWhoH', name))}</h2>
      <p class="muted">${esc(t(who === 'a' ? 'signWhoIntroA' : 'signWhoIntroB', name))}</p>
      <label class="check"><input type="checkbox" id="sgConsent"> <span>${esc(t('signConsent'))}</span></label>
      <div class="field"><label>${esc(t('signTypeName'))}</label><input type="text" id="sgName" autocomplete="off" placeholder="${esc(name)}"></div>
      <div class="field"><label>${esc(t('signDraw'))}</label><canvas id="sgPad" class="sigpad"></canvas>
        <button type="button" class="linkish" id="sgClear">${esc(t('signClear'))}</button></div>
      <p class="errors" id="sgErr"></p>
      <div class="nav"><button type="button" id="sgBack">${esc(t('back'))}</button><button type="button" class="primary" id="sgNext">${esc(t('signAdopt'))}</button></div>`;
    const pad = makePad($('sgPad'));
    $('sgClear').onclick = pad.clear;
    $('sgBack').onclick = () => { if (who === 'b') { flow.signing.step = 'a'; save(); renderSign(); } else { delete flow.signing; save(); show(); } };
    $('sgNext').onclick = async () => {
      const err = (k) => { $('sgErr').textContent = t(k); };
      if (!$('sgConsent').checked) return err('signNeedConsent');
      if (norm($('sgName').value) !== norm(name)) return err('signNeedName');
      if (pad.empty()) return err('signNeedDraw');
      flow.signing.sigs[who] = { img: pad.png(), at: new Date().toISOString(), typed: $('sgName').value.trim() };
      save();
      if (who === 'a') { flow.signing.step = 'b'; save(); renderSign(); toTop(); return; }
      await finishESign();
    };
    toTop();
  }

  function makePad(c) {
    const r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
    const ctx = c.getContext('2d'); ctx.scale(dpr, dpr); ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#141433';
    let drawing = false, strokes = 0, last = null;
    const pt = (e) => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    c.addEventListener('pointerdown', (e) => { drawing = true; last = pt(e); c.setPointerCapture(e.pointerId); e.preventDefault(); });
    c.addEventListener('pointermove', (e) => { if (!drawing) return; const p = pt(e); ctx.beginPath(); ctx.moveTo(...last); ctx.lineTo(...p); ctx.stroke(); last = p; strokes++; e.preventDefault(); });
    const end = () => { drawing = false; };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
    return { clear: () => { ctx.clearRect(0, 0, c.width, c.height); strokes = 0; }, empty: () => strokes < 8, png: () => c.toDataURL('image/png') };
  }

  async function sha256(blob) {
    try { const h = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()); return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join(''); } catch (e) { return ''; }
  }

  async function finishESign() {
    $('sgNext').disabled = true; $('sgErr').textContent = t('signMaking');
    const st = rules();
    const unsigned = await PrenupPdf.pdfBlob(answers, st, { lang, ...pdfExtras() });
    const sg = flow.signing.sigs;
    const sigs = { a: sg.a, b: sg.b, hash: await sha256(unsigned), device: navigator.userAgent.replace(/\s*PrenupApp\s*/, '').slice(0, 160) + (NATIVE ? ' (Prenuptials Now! app)' : '') };
    flow.signed = { how: 'esign', at: sg.b.at, sigs };
    delete flow.signing; save();
    signedBlob = await PrenupPdf.pdfBlob(answers, st, { lang, sigs, ...pdfExtras() });
    if (flow.vault) await storeIfReady();
    show(); toTop();
  }

  async function signedPdf() {
    if (signedBlob) return signedBlob;
    if (flow.signed && flow.signed.how === 'esign') signedBlob = await PrenupPdf.pdfBlob(answers, rules(), { lang, sigs: flow.signed.sigs, ...pdfExtras() });
    return signedBlob;
  }
  function downloadSigned() {
    return useOnce('signed', async () => {
      const b = await signedPdf(); if (!b) return false;
      try { await saveFile(b, pdfName(lang).replace('.pdf', '-signed.pdf')); } catch (e) { return false; }
      if ($('doneMsg') && NATIVE) $('doneMsg').textContent = t('savedNative');
      return true;
    });
  }

  // ---------- paper: photos or a scan of the signed pages ----------
  function renderPaper() {
    const s = stName(curState());
    $('page').innerHTML = `<h2>${esc(t('paperH'))}</h2>
      <ol class="steps"><li>${esc(t('paperStep1'))}</li><li>${esc(t('paperStep2', s))}</li><li>${esc(t('paperStep3'))}</li></ol>
      ${flow.vault ? `<div class="btnrow"><button type="button" class="filebtn" id="pgCam">📷 ${esc(t('paperAddPage'))}</button>
        <label class="linkish">${esc(t('paperPick'))}<input type="file" accept="image/*,application/pdf" multiple id="pgPick" hidden></label></div>
      <div class="thumbs" id="pgThumbs"></div><p class="errors" id="pgErr"></p>` : `<p class="fine">${esc(t('paperNoVault'))}</p>`}
      <div class="nav"><button type="button" id="pgBack">${esc(t('back'))}</button>${flow.vault ? `<button type="button" class="primary" id="pgDone">${esc(t('paperDone'))}</button>` : ''}</div>`;
    $('pgBack').onclick = () => show();
    if (!flow.vault) return toTop();
    const add = async (files) => { for (const f of files) pages.push(f); thumbs(); };
    $('pgCam').onclick = () => shootPages(thumbs);
    $('pgPick').onchange = (e) => add(e.target.files);
    $('pgDone').onclick = async () => {
      if (!pages.length) { $('pgErr').textContent = t('paperNeedPages'); return; }
      $('pgDone').disabled = true; $('pgErr').textContent = t('paperMaking');
      try { signedBlob = await pagesToPdf(pages); } catch (e) { $('pgErr').textContent = t('paperFail'); $('pgDone').disabled = false; return; }
      flow.signed = { how: 'paper', at: new Date().toISOString(), pages: pages.length }; save();
      await storeIfReady();
      pages = []; show(); toTop();
    };
    thumbs(); toTop();
  }
  // Live camera with a shutter: one photo per signed page; stays open for the next page until Done.
  async function shootPages(after) {
    const cam = $('cam'), video = $('camVideo'), shot = $('camShot'), hint = $('camHint'), done = $('camCancel');
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } } }); }
    catch (e) { if ($('pgErr')) $('pgErr').textContent = t(e && e.name === 'NotAllowedError' ? 'camDenied' : 'paperNoCam'); return; }
    const close = () => { window.closeShootPages = null; stream.getTracks().forEach((x) => x.stop()); video.srcObject = null; cam.classList.add('hidden', ); cam.classList.remove('page'); shot.classList.add('hidden'); document.body.classList.remove('camopen'); window.removeEventListener('popstate', close); after(); };
    video.srcObject = stream; try { await video.play(); } catch (e) {}
    cam.classList.add('page'); cam.classList.remove('hidden'); shot.classList.remove('hidden'); document.body.classList.add('camopen');
    hint.textContent = t('paperCamHint', pages.length + 1); done.textContent = t('paperCamDone');
    done.onclick = close;
    shot.onclick = () => {
      if (!video.videoWidth) return;
      const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight;
      c.getContext('2d').drawImage(video, 0, 0);
      c.toBlob((b) => { if (!b) return; pages.push(new File([b], `page-${pages.length + 1}.jpg`, { type: 'image/jpeg' })); hint.textContent = t('paperCamGot', pages.length); }, 'image/jpeg', 0.9);
    };
    window.closeShootPages = close;
  }
  function thumbs() {
    const box = $('pgThumbs'); if (!box) return;
    box.innerHTML = pages.map((f, i) => `<div class="thumb"><span>${i + 1}</span>${/pdf$/.test(f.type) ? '<b>PDF</b>' : `<img alt="" src="${URL.createObjectURL(f)}">`}<button type="button" data-rm="${i}" aria-label="${esc(t('remove'))}">✕</button></div>`).join('');
    box.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => { pages.splice(+b.dataset.rm, 1); thumbs(); }; });
  }
  // One PDF from the photos (each shrunk to a sharp but small JPEG page). A single uploaded PDF is kept as is.
  async function pagesToPdf(files) {
    if (files.length === 1 && /pdf$/.test(files[0].type)) return files[0];
    const doc = new PDFDocument({ size: 'LETTER', margin: 0, autoFirstPage: false }), parts = [];
    doc.on('data', (c) => parts.push(c));
    const done = new Promise((res) => doc.on('end', () => res(new Blob(parts, { type: 'application/pdf' }))));
    for (const f of files) {
      if (/pdf$/.test(f.type)) continue;
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(f); });
      const k = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      doc.addPage({ size: 'LETTER', margin: 0 });
      doc.image(c.toDataURL('image/jpeg', 0.82), 0, 0, { fit: [612, 792], align: 'center', valign: 'center' });
    }
    doc.end();
    return done;
  }

  // ---------- vault ----------
  // Names skipped in the questions are needed here: they are how either spouse gets the documents back.
  const askNames = () => !flow.returning && (!String(answers.aName || '').trim() || !String(answers.bName || '').trim());
  function vaultBox() {
    const v = flow.vaultInfo || {};
    const stored = flow.vaultStored;
    let html = `<div class="signbox vault"><h3>🔒 ${esc(t('vaultH'))}</h3>`;
    if (stored) {
      html += `<p class="okmsg">✓ ${esc(t(stored.sent ? 'vaultSent' : 'vaultWaiting'))}</p>
        <p class="fine">${esc(t('vaultGetBackSaved', fmtDay(v.paidOn || flow.paidAt)))}</p>
        <p class="fine">${esc(t('vaultAddrOnFile', [v.mail_name, v.mail_address].filter(Boolean).join(', ')))}</p>
        <div class="btnrow"><button type="button" id="vAddr">${esc(t('vaultChangeAddr'))}</button></div>`;
    } else {
      html += `<p>${esc(t('vaultIntro'))}</p>`;
    }
    html += `<details class="terms"><summary>${esc(t('vaultTermsH'))}</summary><ul>${t('vaultTerms').map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>`;
    if (!stored || flow.editAddr) {
      // iPhone: buying the vault opens it. Apple doesn't allow typing a code to unlock something (guideline 3.1.1).
      const needCode = !IOS && !stored && !(flow.vaultInfo && flow.vaultInfo.codeOk);
      html += `${needCode ? `<div class="field"><label>🔑 ${esc(t('vaultCodeIn'))}</label><input type="text" id="vCode" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX"><p class="fine">${esc(t('vaultCodeHint'))}</p></div>` : ''}
        <div class="field"><label>${esc(t('vaultName'))}</label><input type="text" id="vName" value="${esc(v.mail_name || answers.aName || '')}"></div>
        <div class="field"><label>${esc(t('vaultAddr'))}</label><textarea id="vAddrIn" rows="2">${esc(v.mail_address || answers.aAddress || '')}</textarea></div>
        ${stored || !askNames() ? '' : `<div class="field"><label>${esc(t('findNameA'))}</label><input type="text" id="vNameA" value="${esc(answers.aName || '')}"></div>
        <div class="field"><label>${esc(t('findNameB'))}</label><input type="text" id="vNameB" value="${esc(answers.bName || '')}"></div>`}
        ${stored ? '' : `<div class="field"><label>${esc(t('vaultDobA', answers.aName))}</label><input type="date" id="vDobA" value="${esc(v.aDob || (flow.idShown && flow.idShown.dob) || '')}"></div>
        <div class="field"><label>${esc(t('vaultDobB', answers.bName))}</label><input type="date" id="vDobB" value="${esc(v.bDob || (flow.idShownB && flow.idShownB.dob) || '')}"></div>
        ${flow.paidAt ? `<p class="paidon">📅 ${esc(t('vaultDateNote', fmtDay(flow.paidAt)))}</p>` : `<div class="field"><label>${esc(t('vaultPaidOn'))}</label><input type="date" id="vPaid" value="${esc(v.paidOn || '')}"></div>`}
        <p class="fine">${esc(t('vaultGetBackHow'))}</p>`}
        <div class="field"><label>${esc(t('vaultEmail'))}</label><input type="email" id="vEmail" value="${esc(v.contact_email || answers.email || '')}"></div>
        <div class="field"><label>${esc(t('vaultPhone'))}</label><input type="tel" id="vPhone" value="${esc(v.contact_phone || '')}"></div>
        ${stored ? '' : `<label class="check"><input type="checkbox" id="vEither" ${v.either ? 'checked' : ''}> <span>${esc(t('vaultEither'))}</span></label>
        <label class="check"><input type="checkbox" id="vAgree" ${v.agreed ? 'checked' : ''}> <span>${esc(t('vaultAgree'))}</span></label>
        <p class="fine">${legalLinks()}</p>`}
        <p class="errors" id="vErr"></p>
        <div class="btnrow"><button type="button" class="primary" id="vSave">${esc(t(stored ? 'vaultSaveAddr' : 'vaultSaveInfo'))}</button></div>`;
    }
    return html + '</div>';
  }
  function wireVault() {
    if ($('vAddr')) $('vAddr').onclick = () => { flow.editAddr = true; save(); show(); };
    if (!$('vSave')) return;
    $('vSave').onclick = async () => {
      const info = { mail_name: $('vName').value.trim(), mail_address: $('vAddrIn').value.trim(), contact_email: $('vEmail').value.trim(), contact_phone: $('vPhone').value.trim() };
      if (!info.mail_name || info.mail_address.length < 10 || !/\d/.test(info.mail_address)) { $('vErr').textContent = t('vaultNeedAddr'); return; }
      const nA = $('vNameA') && $('vNameA').value.trim(), nB = $('vNameB') && $('vNameB').value.trim();
      if ($('vNameA') && (!nA || !nB)) { $('vErr').textContent = t('vaultNeedNames'); return; }
      if ($('vDobA')) {
        const okDate = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x);
        info.aDob = $('vDobA').value; info.bDob = $('vDobB').value; info.paidOn = flow.paidAt || ($('vPaid') && $('vPaid').value) || '';
        if (!okDate(info.aDob) || !okDate(info.bDob)) { $('vErr').textContent = t('vaultNeedDob'); return; }
        if (!okDate(info.paidOn)) { $('vErr').textContent = t('vaultNeedPaid'); return; }
        if (!$('vEither').checked) { $('vErr').textContent = t('vaultNeedEither'); return; }
        info.either = true;
      }
      if ($('vAgree') && !$('vAgree').checked) { $('vErr').textContent = t('vaultNeedAgree'); return; }
      if ($('vCode')) {
        $('vSave').disabled = true; $('vErr').textContent = '';
        const ok = await checkCode($('vCode').value);
        $('vSave').disabled = false;
        if (ok !== true) { $('vErr').textContent = t(ok === false ? 'vaultBadCode' : 'vaultNoCheck'); return; }
        flow.vaultCode = $('vCode').value.trim().toUpperCase();
        info.codeOk = true;
      }
      if (IOS) info.codeOk = true; // bought in this app; the server still checks the purchase
      if ($('vNameA')) { answers.aName = nA; answers.bName = nB; }
      flow.vaultInfo = { ...(flow.vaultInfo || {}), ...info, agreed: true };
      if (flow.vaultStored) {
        await PrenupVault.updateAddress(flow.vaultStored.id, info).catch(() => false);
        delete flow.editAddr; save(); show(); return;
      }
      save();
      if (flow.signed) await storeIfReady();
      show();
    };
  }
  // Store once both the signed copy and the vault details are ready.
  async function storeIfReady() {
    if (!flow.vault || flow.vaultStored || !flow.signed || !flow.vaultInfo || !flow.vaultInfo.agreed) return;
    const blob = await signedPdf(); if (!blob) return;
    const v = flow.vaultInfo;
    const row = {
      agreement_type: answers.agreementType || 'prenup', state: answers.state, county: answers.county || '',
      party_a: answers.aName || '', party_b: answers.bName || '', how_signed: flow.signed.how,
      mail_name: v.mail_name, mail_address: v.mail_address, contact_email: v.contact_email || null, contact_phone: v.contact_phone || null,
      play_order_id: flow.playOrder || null,
      purchase_date: v.paidOn || flow.paidAt || null,
      lookup_hash: v.aDob && v.bDob && (v.paidOn || flow.paidAt) ? await PrenupVault.lookupHash({ aName: answers.aName, aDob: v.aDob, bName: answers.bName, bDob: v.bDob, paidOn: v.paidOn || flow.paidAt }) : null,
    };
    try { const r = await PrenupVault.store(blob, row, flow.vaultCode); flow.vaultStored = r; save(); } catch (e) { console.warn(e); }
  }

  // ---------- vault code ----------
  // A code is good if it's the one bought on this phone, or the vault server says it's a real one.
  // true / false, or null when it can't be checked right now (offline, or the vault server isn't set up yet).
  async function checkCode(typed) {
    const c = PrenupVault.normCode(typed);
    if (c.length < 10) return false;
    if (flow.vaultCode && c === PrenupVault.normCode(flow.vaultCode)) return true;
    return PrenupVault.redeem(typed);
  }

  // ---------- returning customer: vault code, then upload the signed paperwork ----------
  window.renderReturn = function () {
    $('page').innerHTML = `<h2>🔑 ${esc(t('returnH'))}</h2>
      <p>${esc(t('returnText'))}</p>
      <div class="field"><label>${esc(t('vaultCodeIn'))}</label><input type="text" id="rCode" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX"></div>
      <p class="errors" id="rErr"></p>
      <p class="fine">${esc(t('returnLost'))}</p>
      <div class="nav"><button type="button" id="rBack">${esc(t('back'))}</button><button type="button" class="primary" id="rGo">${esc(t('next'))}</button></div>`;
    $('rBack').onclick = () => { show(); toTop(); };
    $('rGo').onclick = async () => {
      $('rGo').disabled = true; $('rErr').textContent = '';
      const code = $('rCode').value.trim().toUpperCase(), ok = await checkCode(code);
      $('rGo').disabled = false;
      if (ok !== true) { $('rErr').textContent = t(ok === false ? 'vaultBadCode' : 'vaultNoCheck'); return; }
      answers = {}; pages = []; signedBlob = null;
      flow = { stage: 'return', step: 1, paid: false, returning: true, vault: true, vaultCode: code, vaultInfo: { codeOk: true } };
      save(); show(); toTop();
    };
    toTop();
  };
  // ---------- getting documents back (either spouse, on any phone) ----------
  window.renderFind = function () {
    const f = (id, label, type) => `<div class="field"><label>${esc(label)}</label><input type="${type}" id="${id}" autocomplete="off"></div>`;
    $('page').innerHTML = `<h2>🔒 ${esc(t('findH'))}</h2><p>${esc(t('findText'))}</p>
      ${f('fA', t('findNameA'), 'text')}${f('fDobA', t('findDob'), 'date')}${f('fB', t('findNameB'), 'text')}${f('fDobB', t('findDob'), 'date')}${f('fPaid', t('vaultPaidOn'), 'date')}
      <div class="field"><label>${esc(t('findWho'))}</label><label class="radio"><input type="radio" name="fWho" value="a" checked> ${esc(t('findWhoA'))}</label><label class="radio"><input type="radio" name="fWho" value="b"> ${esc(t('findWhoB'))}</label></div>
      ${f('fDiv', t('findDivorce'), 'date')}<p class="fine">${esc(t('findDivorceHint'))}</p>
      <p class="errors" id="fErr"></p><div id="fList"></div>
      <div class="nav"><button type="button" id="fBack">${esc(t('back'))}</button><button type="button" class="primary" id="fGo">${esc(t('findGo'))}</button></div>`;
    $('fBack').onclick = () => { show(); toTop(); };
    $('fGo').onclick = async () => {
      const d = { aName: $('fA').value, aDob: $('fDobA').value, bName: $('fB').value, bDob: $('fDobB').value, paidOn: $('fPaid').value,
        who: (document.querySelector('input[name="fWho"]:checked') || {}).value || 'a', divorced: $('fDiv').value };
      if (!d.aName.trim() || !d.bName.trim() || !d.aDob || !d.bDob || !d.paidOn) { $('fErr').textContent = t('findNeedAll'); return; }
      $('fGo').disabled = true; $('fErr').textContent = ''; $('fList').innerHTML = '';
      const r = await PrenupVault.find(d);
      $('fGo').disabled = false;
      if (r === 'locked') { $('fErr').textContent = t('findLocked'); return; }
      if (r === null) { $('fErr').textContent = t('vaultNoCheck'); return; }
      if (!r.length) { $('fErr').textContent = t('findNone'); return; }
      const ok = r.filter((x) => !x.result || x.result === 'ok');
      if (!ok.length) { $('fErr').textContent = t(r.some((x) => x.result === 'released') ? 'findReleased' : 'findAlready'); return; }
      $('fList').innerHTML = `<p class="okmsg">✓ ${esc(t('findFound'))}</p>` + ok.map((x, i) => `<div class="btnrow"><button type="button" class="primary" data-dl="${i}">${esc(t('findDl', x.agreement_type === 'postnup', String(x.created_at || '').slice(0, 10)))}</button></div>`).join('');
      $('fList').querySelectorAll('[data-dl]').forEach((b) => { b.onclick = async () => {
        const x = ok[+b.dataset.dl];
        try {
          await saveFile(await PrenupVault.download(x.file_path), (x.agreement_type === 'postnup' ? 'postnuptial' : 'prenuptial') + '-agreement-signed.pdf');
          PrenupVault.remove(x.file_path).catch(() => {}); // only works once both copies are picked up
        }
        catch (e) { $('fErr').textContent = t('notSaved'); }
      }; });
    };
    toTop();
  };
  window.renderReturnForm = function () {
    if (flow.vaultStored) {
      $('page').innerHTML = `<h2>🔒 ${esc(t('vaultH'))}</h2><div id="rVault"></div>
        <div class="nav"><span></span><button type="button" class="primary" id="rHome">${esc(t('returnHome'))}</button></div>`;
      $('rVault').innerHTML = vaultBox(); wireVault();
      $('rHome').onclick = () => { answers = {}; flow = { stage: 'welcome', step: 1, paid: false }; save(); show(); toTop(); };
      return toTop();
    }
    const ready = flow.vaultInfo && flow.vaultInfo.agreed;
    const radio = (v) => `<label class="radio"><input type="radio" name="rType" value="${v}" ${answers.agreementType === v ? 'checked' : ''}> ${esc(t(v === 'postnup' ? 'retPostnup' : 'retPrenup'))}</label>`;
    $('page').innerHTML = `<h2>${esc(t('returnFormH'))}</h2><p class="muted">${esc(t('returnFormText'))}</p>
      <div class="field"><label>${esc(t('retType'))}</label>${radio('prenup')}${radio('postnup')}</div>
      <div class="field"><label>${esc(t('retState'))}</label><select id="rState"><option value="">${esc(t('chooseState'))}</option>${cfg.states.filter((x) => x.available).map((x) => `<option value="${x.code}" ${answers.state === x.code ? 'selected' : ''}>${esc(stName(x))}</option>`).join('')}</select></div>
      <div class="field"><label>${esc(t('fpA'))}</label><input type="text" id="rA" value="${esc(answers.aName || '')}"></div>
      <div class="field"><label>${esc(t('fpB'))}</label><input type="text" id="rB" value="${esc(answers.bName || '')}"></div>
      <div id="rVault"></div>
      ${ready ? `<div class="btnrow"><button type="button" class="primary big" id="rUp">📷 ${esc(t('uploadBtn'))}</button></div>` : ''}
      <div class="nav"><button type="button" id="rBack">${esc(t('back'))}</button><span></span></div>`;
    $('rVault').innerHTML = vaultBox(); wireVault();
    const keep = () => {
      const tp = document.querySelector('input[name="rType"]:checked');
      answers.agreementType = tp ? tp.value : ''; answers.state = $('rState').value;
      answers.aName = $('rA').value.trim(); answers.bName = $('rB').value.trim(); save();
      return answers.agreementType && answers.state && answers.aName && answers.bName;
    };
    const saveBtn = $('vSave'), orig = saveBtn && saveBtn.onclick;
    if (saveBtn) saveBtn.onclick = () => { if (!keep()) { $('vErr').textContent = t('returnNeedInfo'); return; } return orig(); };
    if ($('rUp')) $('rUp').onclick = () => { if (!keep()) { $('vErr') ? ($('vErr').textContent = t('returnNeedInfo')) : null; return; } renderPaper(); };
    $('rBack').onclick = () => { answers = {}; flow = { stage: 'welcome', step: 1, paid: false }; save(); show(); toTop(); };
    toTop();
  };
  // app.js drew the done page before this file loaded: draw it again with the signing section.
  if (flow.stage === 'done' && typeof cfg !== 'undefined' && cfg) show();

  // Send anything still waiting from an earlier visit.
  if (window.PrenupVault) PrenupVault.flush().then(async (left) => {
    if (flow.vaultStored && !flow.vaultStored.sent && left === 0) { flow.vaultStored.sent = true; save(); if (flow.stage === 'done') show(); }
  }).catch(() => {});
})();
