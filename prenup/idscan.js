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
    if (!f.DAQ && !f.DCS && !f.DAA) return null;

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
        }
      }
      return null;
    } finally { URL.revokeObjectURL(url); }
  }

  globalThis.LicenseScan = { parseAAMVA, decodeImageFile };
})();
