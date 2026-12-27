package io.github.movilover.bana;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.webkit.*;
import android.widget.*;

public class MainActivity extends Activity {
    private static final String HOME = "https://movilover.github.io/Bana/";
    private WebView web;
    private LinearLayout cover;
    private ProgressBar spinner;
    private TextView message;
    private Button retry;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pending;
    private boolean failed;
    private long lastBack;
    private final Runnable timeout = () -> showError("Taking too long. Check your connection.");

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        web = new WebView(this);
        cover = new LinearLayout(this);
        cover.setOrientation(LinearLayout.VERTICAL);
        cover.setGravity(Gravity.CENTER);
        cover.setBackgroundColor(Color.WHITE);
        spinner = new ProgressBar(this);
        message = new TextView(this);
        message.setGravity(Gravity.CENTER);
        message.setPadding(48, 32, 48, 32);
        retry = new Button(this);
        retry.setText("Retry");
        retry.setOnClickListener(v -> load(web.getUrl()));
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.icon);
        logo.setContentDescription("BANA");
        int size = (int) (96 * getResources().getDisplayMetrics().density);
        cover.addView(logo, size, size);
        cover.addView(spinner, -2, -2);
        cover.addView(message, -2, -2);
        cover.addView(retry, -2, -2);
        root.addView(web, -1, -1);
        root.addView(cover, -1, -1);
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (ours(r.getUrl())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception ignored) { }
                return true;
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) showError("You appear to be offline.");
            }
            @Override public void onPageFinished(WebView v, String url) {
                v.removeCallbacks(timeout);
                if (!failed) cover.animate().alpha(0f).setDuration(250).withEndAction(() -> { if (!failed) cover.setVisibility(View.GONE); });
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try { startActivityForResult(p.createIntent(), 1); } catch (Exception e) { fileCallback = null; return false; }
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest request) {
                if (!ours(request.getOrigin())) { request.deny(); return; }
                pending = request;
                requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA }, 2);
            }
        });
        web.addJavascriptInterface(new Alerts(), "BanaAndroid");
        if (android.os.Build.VERSION.SDK_INT >= 33) requestPermissions(new String[] { "android.permission.POST_NOTIFICATIONS" }, 3);
        load(HOME);
    }

    private boolean ours(Uri u) { return "https".equals(u.getScheme()) && "movilover.github.io".equals(u.getHost()); }

    private void load(String url) {
        failed = false;
        cover.animate().cancel();
        cover.setAlpha(1f);
        cover.setVisibility(View.VISIBLE);
        spinner.setVisibility(View.VISIBLE);
        message.setText("BANA");
        retry.setVisibility(View.GONE);
        web.removeCallbacks(timeout);
        web.postDelayed(timeout, 20000);
        web.loadUrl(url == null || !url.startsWith(HOME) ? HOME : url);
    }

    private void showError(String text) {
        failed = true;
        cover.animate().cancel();
        cover.setAlpha(1f);
        web.removeCallbacks(timeout);
        cover.setVisibility(View.VISIBLE);
        spinner.setVisibility(View.GONE);
        message.setText(text);
        retry.setVisibility(View.VISIBLE);
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code == 1 && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            fileCallback = null;
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        if (code != 2 || pending == null) return;
        java.util.List<String> ok = new java.util.ArrayList<>();
        for (String r : pending.getResources()) {
            String needed = r.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE) ? Manifest.permission.RECORD_AUDIO
                : r.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE) ? Manifest.permission.CAMERA : null;
            if (needed != null && checkSelfPermission(needed) == PackageManager.PERMISSION_GRANTED) ok.add(r);
        }
        if (ok.isEmpty()) pending.deny(); else pending.grant(ok.toArray(new String[0]));
        pending = null;
    }

    // Back: close an open dialog, then go back in history, then press twice to exit.
    @Override public void onBackPressed() {
        // Dialogs and drawers: send Escape and tap the backdrop of the top full-screen overlay.
        String js = "(function(){var o=Array.from(document.querySelectorAll('[role=dialog],[aria-modal=true],div.fixed.inset-0'))"
            + ".filter(function(e){return e.offsetWidth>0&&getComputedStyle(e).pointerEvents!=='none'}).pop();if(!o)return false;"
            + "(document.activeElement||document.body).dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));o.click();return true})()";
        web.evaluateJavascript(js, closed -> {
            // A second press within 3 seconds moves on, so an overlay that will not close cannot trap Back.
            if ("true".equals(closed) && System.currentTimeMillis() - lastBack > 3000) { lastBack = System.currentTimeMillis(); return; }
            if (web.canGoBack()) web.goBack();
            else new android.app.AlertDialog.Builder(this).setMessage("Exit BANA?")
                .setPositiveButton("Exit", (d, w) -> finish()).setNegativeButton("Stay", null).show();
        });
    }

    /** Lets the site post a system notification while the app is in the background. */
    private class Alerts {
        @JavascriptInterface public void notify(String title, String body) {
            android.app.NotificationManager m = getSystemService(android.app.NotificationManager.class);
            android.app.Notification.Builder b;
            if (android.os.Build.VERSION.SDK_INT >= 26) {
                m.createNotificationChannel(new android.app.NotificationChannel("bana", "BANA", android.app.NotificationManager.IMPORTANCE_HIGH));
                b = new android.app.Notification.Builder(MainActivity.this, "bana");
            } else {
                b = new android.app.Notification.Builder(MainActivity.this);
            }
            Intent open = new Intent(MainActivity.this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
            b.setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle(title).setContentText(body).setAutoCancel(true)
                .setContentIntent(android.app.PendingIntent.getActivity(MainActivity.this, 0, open, android.app.PendingIntent.FLAG_IMMUTABLE));
            m.notify(1, b.build());
        }
    }
}
