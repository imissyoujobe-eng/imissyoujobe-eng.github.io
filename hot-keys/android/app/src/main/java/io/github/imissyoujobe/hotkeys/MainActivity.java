package io.github.imissyoujobe.hotkeys;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Insets;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;

import java.io.IOException;
import java.io.InputStream;

/**
 * Hot Keys: the shortcut library (index.html + data.json) in a WebView.
 * Every file is served from the copy built into the app (assets/www), so it works with no internet at all.
 * The address matches imissyoujobe-eng.github.io/hot-keys/ so saved favorites keep working if the app ever
 * switches to loading the live site.
 */
public class MainActivity extends Activity {
    static final String HOME = "https://imissyoujobe-eng.github.io/hot-keys/index.html";
    static final String HOST = "imissyoujobe-eng.github.io";
    static final String SCOPE = "/hot-keys/";
    static final int COBALT = 0xFF1240E0;

    private WebView web;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Window w = getWindow();
        w.setBackgroundDrawable(new ColorDrawable(COBALT));

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(COBALT);

        web = new WebView(this);
        web.setBackgroundColor(COBALT);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);   // favorites, platform choice and quiz best streak (localStorage)
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " HotKeysApp");
        // Lets the page's Share buttons open the Android share sheet. Safe: the WebView only ever loads
        // the app's own bundled files (no internet permission, external links go out to the browser).
        web.addJavascriptInterface(new ShareBridge(), "HotKeysShare");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (inApp(u)) return false;
                openOutside(u);
                return true;
            }

            /** Serve the app's own files from the built-in copy. The app has no internet permission, so nothing else loads. */
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (!inApp(u) || !"GET".equals(r.getMethod())) return null;
                WebResourceResponse res = bundled(u);
                return res != null ? res : new WebResourceResponse("text/plain", "utf-8", 404, "Not found",
                        null, new java.io.ByteArrayInputStream(new byte[0]));
            }
        });
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);

        // Android 15+ draws apps edge to edge: keep the page clear of the status bar, navigation bar and keyboard.
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets b = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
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
            else if ("woff2".equals(ext)) mime = "font/woff2";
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

    /** Exposed to the page as window.HotKeysShare so Share buttons can fire the system share sheet (ACTION_SEND). */
    private class ShareBridge {
        @JavascriptInterface
        public void share(final String text, final String title) {
            if (text == null || text.isEmpty()) return;
            runOnUiThread(() -> {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("text/plain");
                send.putExtra(Intent.EXTRA_TEXT, text);
                if (title != null && !title.isEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, title);
                try {
                    startActivity(Intent.createChooser(send, "Share"));
                } catch (ActivityNotFoundException ignored) {
                }
            });
        }
    }

    private void openOutside(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException ignored) {
        }
    }

    /** Back first clears the search, closes the section list or returns to the start page (hkBack in index.html), then leaves. */
    private void goBack() {
        web.evaluateJavascript("(window.hkBack && window.hkBack()) ? 'y' : 'n'", r -> {
            if (r != null && r.contains("y")) return;
            if (web.canGoBack()) web.goBack();   // e.g. back from the privacy policy page
            else finish();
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
        if (web != null) {
            web.stopLoading();
            web.destroy();
        }
        super.onDestroy();
    }
}
