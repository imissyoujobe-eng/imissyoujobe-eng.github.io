// The page's link to the iPhone. Same functions as the Android app's window.PrenupApp, so app.js works unchanged.
// Added by WebViewController before the page's own scripts. __STORE_ID__ is filled in from the app's settings.
(function () {
  const storeId = '__STORE_ID__';
  const post = (name, ...args) => window.webkit.messageHandlers.prenup.postMessage({ name, args });
  let prices = '{}';
  window.PrenupApp = {
    platform: 'ios',
    storeUrl: storeId ? 'https://apps.apple.com/app/id' + storeId : '',
    payMode: () => 'play',                       // "play" = the store's own payment (Apple here)
    prices: () => prices,
    setPrices: (p) => { prices = JSON.stringify(p); if (window.onNativePrices) window.onNativePrices(p); },
    buy: (type) => post('buy', type),
    finishPurchase: (token) => post('finishPurchase', token || ''),
    checkPurchases: () => post('checkPurchases'),
    share: (text) => post('share', text),
    shareFile: (b64, name, mime, text) => post('shareFile', b64, name, mime, text || ''),
    rate: () => post('rate'),
    readText: (b64) => post('readText', b64),
    saveFile: (b64, name, mime) => post('saveFile', b64, name, mime),
    savePdf: (b64, name) => post('saveFile', b64, name, 'application/pdf'),
    printPdf: (b64, name) => post('printPdf', b64, name),
    listen: (field, lang) => post('listen', field, lang || 'en-US')
  };
  // Safari has no built-in barcode reader for web pages. The ID scanner (idscan.js) uses this one, which hands
  // the camera frame to Apple's Vision reader on the phone. Nothing is saved or sent anywhere.
  window.BarcodeDetector = class {
    static async getSupportedFormats() { return ['pdf417']; }
    async detect(src) {
      const w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height;
      if (!w || !h) return [];
      const k = Math.min(1, 2400 / Math.max(w, h)), c = this.c || (this.c = document.createElement('canvas'));
      c.width = Math.round(w * k); c.height = Math.round(h * k);
      c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
      const text = await window.webkit.messageHandlers.barcode.postMessage(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
      return text ? [{ rawValue: text, format: 'pdf417' }] : [];
    }
  };
  // "Copy code"
  try {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s) => { post('copy', String(s)); } } });
  } catch (e) {}
})();
