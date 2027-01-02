package io.github.imissyoujobe.prenup;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Insets;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;

/**
 * Prenuptials Now!: the question flow and PDF maker in a WebView.
 * Every file is served from the copy built into the app (assets/www), so it works with no internet at all.
 * "Scan your ID" opens the phone's photo picker (the barcode is read in the page; the photo isn't kept).
 * The page reaches the phone through window.PrenupApp:
 *   savePdf(base64, filename)  opens the system "Save to" screen, then writes the PDF there
 *   listen(field)              opens the phone's voice typing screen; the words go back to onNativeSpeech
 */
public class MainActivity extends Activity {
    static final String HOME = "https://imissyoujobe-eng.github.io/prenup/index.html";
    static final String HOST = "imissyoujobe-eng.github.io";
    static final String SCOPE = "/prenup/";
    static final int BRAND = 0xFF3B1D4A;
    static final int REQ_SAVE = 1, REQ_SPEECH = 2, REQ_PHOTO = 3, REQ_CAMERA = 4;

    private WebView web;
    private byte[] pendingPdf;
    private String pendingMime = "application/pdf";
    private String pendingField;
    private ValueCallback<Uri[]> pendingPhoto;
    private PermissionRequest pendingCamera;
    private PlayBilling billing;   // null in the test APK: it pays in test mode

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setBackgroundDrawable(new ColorDrawable(BRAND));

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BRAND);

        web = new WebView(this);
        web.setBackgroundColor(0xFFF6F4F1);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);   // keeps answers while you work (localStorage)
        s.setSupportZoom(false);
        s.setMediaPlaybackRequiresUserGesture(false); // live camera preview for the ID scan
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " PrenupApp");
        web.addJavascriptInterface(new Bridge(), "PrenupApp");
        // Google Play payment in the Play Store version. The side-loaded test APK isn't in Play, so it skips paying.
        boolean testBuild = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        if (!testBuild) billing = new PlayBilling(this, (js) -> web.evaluateJavascript(js, null));

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                // The privacy policy and terms open in the browser, so the app stays where it was.
                String page = u.getLastPathSegment();
                if (inApp(u) && !"privacy.html".equals(page) && !"terms.html".equals(page)) return false;
                openOutside(u);
                return true;
            }

            /** Serve the app's own files from the built-in copy. Only the vault server is reached over the internet. */
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (!inApp(u) || !"GET".equals(r.getMethod())) return null;
                WebResourceResponse res = bundled(u);
                return res != null ? res : new WebResourceResponse("text/plain", "utf-8", 404, "Not found",
                        null, new java.io.ByteArrayInputStream(new byte[0]));
            }
        });
        // ID scan: live camera (asks for camera permission the first time) or the system photo picker.
        web.setWebChromeClient(new WebChromeClient() {
            /** The page asks for the camera to scan the barcode on the back of an ID. */
            @Override
            public void onPermissionRequest(PermissionRequest req) {
                boolean wantsCamera = false;
                for (String r : req.getResources()) if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) wantsCamera = true;
                Uri o = req.getOrigin();
                if (!wantsCamera || o == null || !HOST.equals(o.getHost())) { req.deny(); return; }
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    req.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                } else {
                    if (pendingCamera != null) pendingCamera.deny();
                    pendingCamera = req;
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                }
            }

            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (pendingPhoto != null) pendingPhoto.onReceiveValue(null);
                pendingPhoto = cb;
                // Photos, or photos and PDFs for the signed pages; several at once where the page allows it.
                boolean pdfToo = false;
                for (String a : params.getAcceptTypes()) if (a != null && a.contains("pdf")) pdfToo = true;
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE);
                if (pdfToo) pick.setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "application/pdf"});
                else pick.setType("image/*");
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(Intent.createChooser(pick, null), REQ_PHOTO);
                } catch (ActivityNotFoundException e) {
                    pendingPhoto = null;
                    cb.onReceiveValue(null);
                    return false;
                }
                return true;
            }
        });
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);

        // Android 15+ draws apps edge to edge: keep the page clear of the status bar, navigation bar and keyboard.
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets b = insets.getInsets(android.view.WindowInsets.Type.systemBars()
                        | android.view.WindowInsets.Type.displayCutout() | android.view.WindowInsets.Type.ime());
                v.setPadding(b.left, b.top, b.right, b.bottom);
            } else {
                v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });

        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }

        if (state != null) web.restoreState(state);
        if (web.getUrl() == null) web.loadUrl(HOME);
    }

    /** Called from the page's JavaScript (on a background thread). */
    class Bridge {
        /** "play" in the Play Store version, "test" in the side-loaded test APK. */
        @JavascriptInterface
        public String payMode() { return billing != null ? "play" : "test"; }

        /** Prices from Google Play as JSON, e.g. {"prenup":"$19.99","postnup":"$22.99"}; "{}" until loaded. */
        @JavascriptInterface
        public String prices() { return billing != null ? billing.pricesJson() : "{}"; }

        /** Opens the Google Play payment sheet for "prenup" or "postnup". */
        @JavascriptInterface
        public void buy(String type) { if (billing != null) runOnUiThread(() -> billing.buy(type)); }

        /** The page saved the purchase; let Play consume it. */
        @JavascriptInterface
        public void finishPurchase(String token) { if (billing != null) runOnUiThread(() -> billing.finish(token)); }

        /** Hand over any payment that went through but wasn't saved yet (app closed mid-way). */
        @JavascriptInterface
        public void checkPurchases() { if (billing != null) runOnUiThread(() -> billing.deliverUnfinished()); }

        /** "Share with a friend": the phone's share screen (texts, email, social apps). */
        @JavascriptInterface
        public void share(String text) {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
                try { startActivity(Intent.createChooser(i, null)); } catch (ActivityNotFoundException ignored) { }
            });
        }

        /** "Send a copy to your partner": shares a file (the agreement PDF) through the phone's share screen. */
        @JavascriptInterface
        public void shareFile(String base64, String filename, String mime, String text) {
            final byte[] data;
            try { data = Base64.decode(base64, Base64.DEFAULT); } catch (IllegalArgumentException e) { return; }
            String safe = (filename == null ? "agreement.pdf" : filename).replaceAll("[^A-Za-z0-9._ -]", "_");
            if (safe.isEmpty() || safe.startsWith(".")) safe = "agreement.pdf";
            final String name = safe;
            runOnUiThread(() -> {
                try {
                    java.io.File f = new java.io.File(ShareProvider.dir(MainActivity.this), name);
                    try (java.io.FileOutputStream out = new java.io.FileOutputStream(f)) { out.write(data); }
                    Uri uri = ShareProvider.uriFor(MainActivity.this, name);
                    Intent i = new Intent(Intent.ACTION_SEND)
                            .setType(mime == null || mime.isEmpty() ? "application/pdf" : mime)
                            .putExtra(Intent.EXTRA_STREAM, uri)
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    if (text != null && !text.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, text);
                    i.setClipData(android.content.ClipData.newRawUri(name, uri));
                    // Told back only when they pick an app to send it with (not when they back out).
                    if (shareReceiver == null) {
                        shareReceiver = new android.content.BroadcastReceiver() {
                            @Override public void onReceive(android.content.Context c, Intent in) { tellPage("onNativeShared", true); }
                        };
                        android.content.IntentFilter filter = new android.content.IntentFilter(SHARED_ACTION);
                        if (Build.VERSION.SDK_INT >= 33) registerReceiver(shareReceiver, filter, android.content.Context.RECEIVER_NOT_EXPORTED);
                        else registerReceiver(shareReceiver, filter);
                    }
                    android.app.PendingIntent pi = android.app.PendingIntent.getBroadcast(MainActivity.this, 7,
                            new Intent(SHARED_ACTION).setPackage(getPackageName()),
                            android.app.PendingIntent.FLAG_UPDATE_CURRENT | android.app.PendingIntent.FLAG_MUTABLE);
                    startActivity(Intent.createChooser(i, null, pi.getIntentSender()).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                } catch (IOException | ActivityNotFoundException e) {
                    toast("This phone couldn't open the share screen.");
                }
            });
        }

        /** "Rate this app": the app's Google Play page. */
        @JavascriptInterface
        public void rate() {
            runOnUiThread(() -> {
                String id = "io.github.imissyoujobe.prenup";
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + id))); }
                catch (ActivityNotFoundException e) { openOutside(Uri.parse("https://play.google.com/store/apps/details?id=" + id)); }
            });
        }

        /** Reads the printed text on the front of an ID (when its barcode is damaged, e.g. hole-punched).
         *  On-device text recognition; the photo stays on the phone. Answer: window.onNativeText(text or null). */
        @JavascriptInterface
        public void readText(String base64) {
            try {
                byte[] d = Base64.decode(base64, Base64.DEFAULT);
                Bitmap bm = BitmapFactory.decodeByteArray(d, 0, d.length);
                if (bm == null) { sendText(null); return; }
                TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
                        .process(InputImage.fromBitmap(bm, 0))
                        .addOnSuccessListener(r -> sendText(r.getText()))
                        .addOnFailureListener(e -> sendText(null));
            } catch (Exception e) {
                sendText(null);
            }
        }

        @JavascriptInterface
        public void savePdf(String base64, String filename) { saveFile(base64, filename, "application/pdf"); }

        /** Save any file (PDF, Word document, vault code) with the system "Save to" screen. */
        @JavascriptInterface
        public void saveFile(String base64, String filename, String mime) {
            byte[] bytes;
            try {
                bytes = Base64.decode(base64, Base64.DEFAULT);
            } catch (IllegalArgumentException e) {
                return;
            }
            final byte[] data = bytes;
            final String name = filename == null || filename.isEmpty() ? "agreement.pdf" : filename;
            final String type = mime == null || mime.isEmpty() ? "application/octet-stream" : mime;
            runOnUiThread(() -> {
                pendingPdf = data;
                pendingMime = type;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(type)
                        .putExtra(Intent.EXTRA_TITLE, name);
                try {
                    startActivityForResult(i, REQ_SAVE);
                } catch (ActivityNotFoundException e) {
                    toast("This phone has no way to save files.");
                }
            });
        }

        /** Print a PDF with the phone's print screen (printer, or "Save as PDF"). */
        @JavascriptInterface
        public void printPdf(String base64, String jobName) {
            final byte[] pdf;
            try { pdf = Base64.decode(base64, Base64.DEFAULT); } catch (IllegalArgumentException e) { return; }
            runOnUiThread(() -> {
                android.print.PrintManager pm = (android.print.PrintManager) getSystemService(PRINT_SERVICE);
                if (pm == null) { toast("This phone can't print."); return; }
                final android.print.PrintJob[] job = new android.print.PrintJob[1];
                job[0] = pm.print(jobName == null || jobName.isEmpty() ? "Agreement" : jobName, new PdfPrintAdapter(pdf, () -> {
                    // The print screen closed: it counts only if they printed (or saved), not if they backed out.
                    android.print.PrintJob j = job[0];
                    boolean ok = j != null && !j.isCancelled() && !j.isFailed();
                    tellPage("onNativePrinted", ok);
                }), null);
            });
        }

        @JavascriptInterface
        public void listen(String field) {
            listen(field, "en-US");
        }

        /** lang is "en-US" or "es-US", matching the language the app is shown in. */
        @JavascriptInterface
        public void listen(String field, String lang) {
            final boolean es = lang != null && lang.startsWith("es");
            runOnUiThread(() -> {
                pendingField = field;
                Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, es ? "es-US" : "en-US")
                        .putExtra(RecognizerIntent.EXTRA_PROMPT, es ? "Diga su respuesta" : "Say your answer");
                try {
                    startActivityForResult(i, REQ_SPEECH);
                } catch (ActivityNotFoundException e) {
                    toast(es ? "El dictado por voz no está disponible en este teléfono. Puede escribir." : "Voice typing isn't available on this phone. You can type instead.");
                }
            });
        }
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] results) {
        super.onRequestPermissionsResult(req, perms, results);
        if (req != REQ_CAMERA) return;
        PermissionRequest p = pendingCamera;
        pendingCamera = null;
        if (p == null) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            p.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else {
            p.deny();
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int req, int result, Intent data) {
        super.onActivityResult(req, result, data);
        if (req == REQ_PHOTO) {
            ValueCallback<Uri[]> cb = pendingPhoto;
            pendingPhoto = null;
            if (cb == null) return;
            Uri[] picked = null;
            if (result == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    picked = new Uri[data.getClipData().getItemCount()];
                    for (int i = 0; i < picked.length; i++) picked[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) picked = new Uri[]{data.getData()};
            }
            cb.onReceiveValue(picked);
        } else if (req == REQ_SAVE) {
            byte[] pdf = pendingPdf;
            pendingPdf = null;
            if (result != RESULT_OK || data == null || data.getData() == null || pdf == null) { tellPage("onNativeSaved", false); return; }
            Uri dest = data.getData();
            try (OutputStream out = getContentResolver().openOutputStream(dest)) {
                out.write(pdf);
                tellPage("onNativeSaved", true);
                toast("Saved");
                Intent view = new Intent(Intent.ACTION_VIEW).setDataAndType(dest, pendingMime)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try { startActivity(view); } catch (ActivityNotFoundException ignored) { }
            } catch (IOException | NullPointerException e) {
                tellPage("onNativeSaved", false);
                toast("The PDF couldn't be saved there. Try another folder.");
            }
        } else if (req == REQ_SPEECH) {
            String field = pendingField;
            pendingField = null;
            if (result != RESULT_OK || data == null || field == null) return;
            ArrayList<String> words = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (words == null || words.isEmpty()) return;
            String js = "window.onNativeSpeech && window.onNativeSpeech(" + JSONObject.quote(field) + "," + JSONObject.quote(words.get(0)) + ")";
            web.evaluateJavascript(js, null);
        }
    }

    private void toast(String msg) {
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show();
    }

    /** The files are copied into assets/www at build time (see app/build.gradle). Null when a file isn't bundled. */
    private WebResourceResponse bundled(Uri u) {
        String path = u.getPath().substring(SCOPE.length());
        if (path.isEmpty() || path.endsWith("/")) path += "index.html";
        if (path.contains("..")) return null;
        try {
            InputStream in = getAssets().open("www/" + path);
            String ext = MimeTypeMap.getFileExtensionFromUrl(path);
            String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            if ("js".equals(ext)) mime = "application/javascript";
            else if ("json".equals(ext)) mime = "application/json";
            else if ("css".equals(ext)) mime = "text/css";
            if (mime == null) mime = "application/octet-stream";
            boolean text = mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json");
            return new WebResourceResponse(mime, text ? "utf-8" : null, in);
        } catch (IOException e) {
            return null;
        }
    }

    static boolean inApp(Uri u) {
        return u != null && "https".equals(u.getScheme()) && HOST.equals(u.getHost())
                && u.getPath() != null && u.getPath().startsWith(SCOPE);
    }

    private void openOutside(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException ignored) {
        }
    }

    /** Tells the page how a save, print or share went: window.<fn>(true|false). */
    private void tellPage(String fn, boolean ok) {
        String js = "window." + fn + " && window." + fn + "(" + ok + ")";
        runOnUiThread(() -> web.evaluateJavascript(js, null));
    }

    private android.content.BroadcastReceiver shareReceiver;
    static final String SHARED_ACTION = "io.github.imissyoujobe.prenup.SHARED";

    private void sendText(String text) {
        String js = "window.onNativeText && window.onNativeText(" + (text == null ? "null" : JSONObject.quote(text)) + ")";
        runOnUiThread(() -> web.evaluateJavascript(js, null));
    }

    /** Back steps back through the questions (prenupBack in app.js), then leaves the app. */
    private void goBack() {
        web.evaluateJavascript("(window.prenupBack && window.prenupBack()) ? 'y' : 'n'", r -> {
            if (r != null && r.contains("y")) return;
            if (web.canGoBack()) web.goBack();
            else confirmExit();
        });
    }

    /** Back on the first screen: ask before closing the app (James, 2026-12-21). Text comes from the page's language. */
    private void confirmExit() {
        web.evaluateJavascript("window.prenupExitText ? JSON.stringify(window.prenupExitText()) : ''", r -> {
            String title = "Exit Prenuptials Now!?", msg = "Do you really want to exit the app? Your answers stay saved on this phone.", yes = "Exit", no = "Stay";
            try {
                // r is a JSON string literal holding our JSON object
                String inner = new org.json.JSONTokener(r).nextValue().toString();
                JSONObject o = new JSONObject(inner);
                title = o.optString("title", title); msg = o.optString("text", msg); yes = o.optString("yes", yes); no = o.optString("no", no);
            } catch (Exception ignored) { }
            if (isFinishing()) return;
            new android.app.AlertDialog.Builder(MainActivity.this)
                    .setTitle(title).setMessage(msg)
                    .setPositiveButton(yes, (d, w) -> finish())
                    .setNegativeButton(no, (d, w) -> d.dismiss())
                    .show();
        });
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() { // Android 12 and older
        goBack();
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        if (billing != null) billing.close();
        if (shareReceiver != null) { try { unregisterReceiver(shareReceiver); } catch (IllegalArgumentException ignored) { } }
        if (web != null) {
            web.stopLoading();
            web.destroy();
        }
        super.onDestroy();
    }
}
