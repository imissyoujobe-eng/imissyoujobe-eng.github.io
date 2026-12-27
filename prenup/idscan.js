// From the Divorce Me! app (same code), used here to fill in names and addresses from an ID.
// Driver's license scan. Reads the PDF417 barcode on the BACK of a U.S. or Canadian license
// (AAMVA standard) right in the browser with ZXing. The photo is never uploaded or saved;
// only the text fields the user then confirms are kept.
(function () {
  const title = s => (s || '').toLowerCase().replace(/(^|[\s'-])([a-z])/g, (m, p, c) => p + c.toUpperCase())
    .replace(/\bMc([a-z])/g, (m, c) => 'Mc' + c.toUpperCase());

  function parseAAMVA(raw) {
    const text = String(raw).replace(/\r/g, '\n');
    const f = {};
    // Each data element is a 3-letter code starting with D, then its value, ending at a line break.
    // The first element follows the subfile header (e.g. "...DLDAQ123"), so also split on "DL"/"ID".
    const re = /(?:^|\n|DL|ID)(D[A-Z]{2})([^\n]*)/g;
    let m;
    while ((m = re.exec(text))) if (!(m[1] in f)) f[m[1]] = m[2].trim();
    // Take whatever decodes. Expired or voided (hole-punched) IDs are fine: we only want the name, address and birth date.
    if (!f.DAQ && !f.DCS && !f.DAA && !f.DAC && !f.DCT && !f.DBB) return null;

    let first = f.DAC || f.DCT || '', middle = f.DAD || '', last = f.DCS || f.DAB || '';
    if (!last && f.DAA) { const p = f.DAA.split(/[,$]/); last = p[0]; first = p[1] || ''; middle = p[2] || ''; }
    if (f.DCT && !f.DAC && first.includes(' ')) { const p = first.split(/\s+/); first = p.shift(); middle = middle || p.join(' '); }
    const none = v => (/^(NONE|UNAVL|UNAVAILABLE)$/i.test(v) ? '' : v);

    const d = (f.DBB || '').replace(/\D/g, '');
    let dob = '';
    if (d.length === 8) {
      const canada = (f.DCG || '').toUpperCase() === 'CAN' || +d.slice(0, 4) > 1900;
      dob = canada ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : `${d.slice(4)}-${d.slice(0, 2)}-${d.slice(2, 4)}`;
    }
    const sexCode = (f.DBC || '').toUpperCase();
    const sex = { 1: 'Male', M: 'Male', 2: 'Female', F: 'Female', 9: 'X', X: 'X' }[sexCode] || '';
    const zip = (f.DAK || '').replace(/[^0-9A-Z]/gi, '');
    const state = (f.DAJ || '').toUpperCase();
    return {
      first: title(none(first)), middle: title(none(middle)), last: title(none(last)),
      dob, sex,
      street: title([f.DAG, f.DAH].filter(Boolean).join(' ')).replace(/\b(Ne|Nw|Se|Sw|Po)\b/g, s => s.toUpperCase()),
      city: title(f.DAI), state, zip: zip.length > 5 && /^\d+$/.test(zip) ? zip.slice(0, 5) : zip,
      dl: f.DAQ || '', dlState: state,
    };
  }

  async function decodeImageFile(file) {
    const ZX = globalThis.ZXing;
    if (!ZX) throw new Error('The barcode reader did not load.');
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('That file is not a photo we can open.')); i.src = url; });
      // iPhone app: Apple's reader first (fast, any angle); the slower tries below are the backup.
      if (globalThis.PrenupApp && PrenupApp.platform === 'ios') {
        try { const codes = await new BarcodeDetector({ formats: ['pdf417'] }).detect(img), p = codes.length && parseAAMVA(codes[0].rawValue); if (p) return p; } catch (e) {}
      }
      const hints = new Map();
      hints.set(ZX.DecodeHintType.POSSIBLE_FORMATS, [ZX.BarcodeFormat.PDF_417]);
      hints.set(ZX.DecodeHintType.TRY_HARDER, true);
      const reader = new ZX.MultiFormatReader(); reader.setHints(hints);
      const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d', { willReadFrequently: true });
      // Phone photos vary a lot, so try a few sizes and the four orientations.
      const tries = [];
      for (const maxSide of [1600, 1100, 2400])
        for (const skew of [0, 3, -3, 6, -6])
          for (const turn of [0, 180, 90, 270]) tries.push([maxSide, turn + skew]);
      for (const [maxSide, rot] of tries) {
        {
          const s = Math.min(1, maxSide / Math.max(img.width, img.height));
          const w = Math.round(img.width * s), h = Math.round(img.height * s);
          const r = rot * Math.PI / 180, c = Math.abs(Math.cos(r)), sn = Math.abs(Math.sin(r));
          canvas.width = Math.round(w * c + h * sn); canvas.height = Math.round(w * sn + h * c);
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.save(); ctx.translate(canvas.width / 2, canvas.height / 2); ctx.rotate(r);
          ctx.drawImage(img, -w / 2, -h / 2, w, h); ctx.restore();
          try {
            const src = new ZX.HTMLCanvasElementLuminanceSource(canvas);
            const res = reader.decode(new ZX.BinaryBitmap(new ZX.HybridBinarizer(src)));
            const parsed = parseAAMVA(res.getText());
            if (parsed) return parsed;
          } catch (e) { /* not found at this size/angle; keep trying */ }
          // A worn or punched card: try the other way of reading light and dark.
          try {
            const src2 = new ZX.HTMLCanvasElementLuminanceSource(canvas);
            const parsed = parseAAMVA(reader.decode(new ZX.BinaryBitmap(new ZX.GlobalHistogramBinarizer(src2))).getText());
            if (parsed) return parsed;
          } catch (e) { /* keep trying */ }
        }
      }
      return null;
    } finally { URL.revokeObjectURL(url); }
  }

  // Live camera scan: shows the back camera in <video> and reads the barcode from the video as soon as it's
  // clear. Uses the phone's built-in barcode reader (BarcodeDetector) when it has one, ZXing otherwise.
  // Nothing is recorded or uploaded. Returns a stop() function.
  async function startCamera(video, onFound, onError) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { onError('nocamera'); return () => {}; }
    let stream, stopped = false, timer = null;
    const stop = () => { stopped = true; clearTimeout(timer); if (stream) stream.getTracks().forEach((t) => t.stop()); video.srcObject = null; };
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    } catch (e) { onError(e && e.name === 'NotAllowedError' ? 'denied' : 'nocamera'); return () => {}; }
    if (stopped) { stop(); return stop; }
    video.srcObject = stream; video.setAttribute('playsinline', ''); video.muted = true;
    try { await video.play(); } catch (e) {}
    // Turn on continuous focus where the phone allows it (barcodes need sharp focus up close).
    try { const tr = stream.getVideoTracks()[0], c = tr.getCapabilities ? tr.getCapabilities() : {}; if (c.focusMode && c.focusMode.includes('continuous')) await tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (e) {}

    let detector = null;
    try { if ('BarcodeDetector' in globalThis && (await BarcodeDetector.getSupportedFormats()).includes('pdf417')) detector = new BarcodeDetector({ formats: ['pdf417'] }); } catch (e) {}
    const ZX = globalThis.ZXing;
    let reader = null;
    // iPhone app: Apple's reader does the work, and ZXing looks at every third frame as a backup.
    const both = !!(detector && globalThis.PrenupApp && PrenupApp.platform === 'ios');
    let frame = 0;
    if ((!detector || both) && ZX) {
      const hints = new Map();
      hints.set(ZX.DecodeHintType.POSSIBLE_FORMATS, [ZX.BarcodeFormat.PDF_417]);
      hints.set(ZX.DecodeHintType.TRY_HARDER, true);
      reader = new ZX.MultiFormatReader(); reader.setHints(hints);
    }
    if (!detector && !reader) { stop(); onError('noreader'); return stop; }
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
    let turn = 0;
    const started = Date.now();
    const tick = async () => {
      if (stopped) return;
      try {
        if (video.readyState >= 2 && video.videoWidth) {
          let text = null;
          if (detector) {
            const codes = await detector.detect(video);
            if (codes.length) text = codes[0].rawValue;
          }
          if (!text && reader && (!detector || frame++ % 3 === 2)) {
            const s = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
            const w = Math.round(video.videoWidth * s), h = Math.round(video.videoHeight * s);
            // Alternate upright and sideways frames so the card can be held either way.
            const side = turn++ % 2 === 1;
            canvas.width = side ? h : w; canvas.height = side ? w : h;
            ctx.save(); if (side) { ctx.translate(h, 0); ctx.rotate(Math.PI / 2); }
            ctx.drawImage(video, 0, 0, w, h); ctx.restore();
            try {
              text = reader.decode(new ZX.BinaryBitmap(new ZX.HybridBinarizer(new ZX.HTMLCanvasElementLuminanceSource(canvas)))).getText();
            } catch (e) { /* no barcode in this frame */ }
          }
          // Skip the first moments of a new camera session, so a frame left over from an earlier scan is never read.
          const parsed = text && Date.now() - started > 700 && parseAAMVA(text);
          // onFound can return false to reject this card (for example the same ID scanned twice) and keep scanning.
          if (parsed && onFound(parsed) !== false) { stop(); return; }
        }
      } catch (e) {}
      if (!stopped) timer = setTimeout(tick, detector ? 150 : 250);
    };
    tick();
    return stop;
  }

  // The FRONT of an ID, read as text (when the barcode is damaged, for example a hole punched through a voided
  // or expired license). Best effort: most U.S. IDs number their fields (1 last name, 2 first and middle names,
  // 3 birth date, 8 address) or label them (LN, FN, DOB). Anything it misses is typed in later.
  function parseFront(raw) {
    const lines = String(raw || '').toUpperCase().split(/\n+/).map((l) => l.replace(/[|_~`'"“”]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const all = lines.join('\n');
    const word = /^[A-Z][A-Z .,'-]{1,40}$/;
    const clean = (v) => title(String(v || '').replace(/[^A-Z ,'-]/g, ' ').replace(/\s+/g, ' ').trim().replace(/,$/, ''));
    let last = '', given = '';
    for (const l of lines) {
      let m;
      if (!last && (m = l.match(/^(?:1|LN|LAST(?: NAME)?)[ .:]+([A-Z][A-Z ,'-]{1,40})$/))) last = m[1];
      else if (!given && (m = l.match(/^(?:2|FN|FIRST(?: NAME)?)[ .:]+([A-Z][A-Z ,'-]{1,40})$/))) given = m[1];
    }
    if (!last && !given) {
      // "LAST, FIRST MIDDLE" on one line
      const m = all.match(/^([A-Z][A-Z'-]+),\s*([A-Z][A-Z '-]+)$/m); if (m) { last = m[1]; given = m[2]; }
    }
    const g = clean(given).split(' ').filter(Boolean);
    const dm = all.match(/(?:DOB|BIRTH|3 DOB|\b3)[^0-9]{0,8}([01]?\d)[\/\-. ]([0-3]?\d)[\/\-. ]((?:19|20)\d\d)/);
    const dob = dm ? `${dm[3]}-${dm[1].padStart(2, '0')}-${dm[2].padStart(2, '0')}` : '';
    // Address: a "CITY, ST 12345" line, with the street (starts with a number) just before it.
    let street = '', city = '', state = '', zip = '';
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].replace(/^8\s+/, '').match(/^([A-Z][A-Z .'-]+?),?\s+([A-Z]{2})\s+(\d{5})(?:-\d{4})?\b/);
      if (m) { city = m[1]; state = m[2]; zip = m[3];
        const prev = (lines[i - 1] || '').replace(/^8\s+/, '');
        if (/^\d+\s+[A-Z0-9]/.test(prev)) street = prev;
        break; }
    }
    const out = { first: g[0] || '', middle: g.slice(1).join(' '), last: clean(last), dob, sex: '',
      street: title(street), city: title(city), state, zip, dl: '', dlState: state, fromFront: true };
    return out.first || out.last ? out : null;
  }

  globalThis.LicenseScan = { parseAAMVA, parseFront, decodeImageFile, startCamera };
})();
