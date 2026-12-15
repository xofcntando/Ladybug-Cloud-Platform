package bot.ntando.ladybugwa;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Vibrator;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {
    static final String HOST = "lbcloud.ntando.bot.cd";
    static final String HOME = "https://" + HOST + "/?app=1#/web";
    static final String UA_TOKEN = " LadybugWA/1.0";
    static final String CH_MSG = "messages";
    static final int REQ_FILE = 11, REQ_PERMS = 12;

    private WebView web;
    private FrameLayout root;
    private ValueCallback<Uri[]> fileCb;
    private PermissionRequest pendingWebPerm;
    private boolean showingOffline = false;
    private boolean inForeground = false;
    private int notifId = 100;

    /** Polyfill: WebView has no web Notification support, so route it to real Android notifications. */
    static final String POLYFILL =
        "(function(){if(window.__lbwaN)return;window.__lbwaN=1;" +
        "function N(t,o){o=o||{};this.title=t;this.body=o.body||'';this.data=o.data;this.onclick=null;" +
        "try{LadybugWAApp.notify(String(t||''),String(o.body||''),JSON.stringify(o.data||{}),String(o.tag||''));}catch(e){}}" +
        "N.prototype.close=function(){};N.permission='granted';" +
        "N.requestPermission=function(cb){try{LadybugWAApp.askNotifications();}catch(e){}if(cb)cb('granted');return Promise.resolve('granted');};" +
        "try{Object.defineProperty(window,'Notification',{value:N,configurable:true,writable:true});}catch(e){window.Notification=N;}" +
        "})();";

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        root = new FrameLayout(this);
        root.setBackgroundColor(0xFF050A1A);
        web = new WebView(this);
        web.setBackgroundColor(0xFF050A1A);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setLoadWithOverviewMode(true);
        s.setBuiltInZoomControls(false);
        s.setSupportZoom(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setUserAgentString(s.getUserAgentString().replace("; wv", "") + UA_TOKEN);
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, false);

        web.addJavascriptInterface(new Bridge(), "LadybugWAApp");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.setDownloadListener((url, ua, cd, mime, len) -> download(url, cd, mime));

        askPostNotifications();
        startKeepAlive();

        String target = HOME;
        Intent in = getIntent();
        if (in != null && in.getDataString() != null && in.getDataString().contains(HOST)) target = in.getDataString();
        if (in != null && in.getStringExtra("hash") != null) target = "https://" + HOST + "/?app=1" + in.getStringExtra("hash");
        if (b != null) web.restoreState(b); else web.loadUrl(target);
    }

    @Override protected void onNewIntent(Intent in) {
        super.onNewIntent(in);
        setIntent(in);
        String h = in.getStringExtra("hash");
        if (h != null && web != null) web.evaluateJavascript("location.hash=" + JSONObject.quote(h), null);
    }

    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); if (web != null) web.saveState(out); }

    @Override protected void onResume() {
        super.onResume();
        inForeground = true;
        web.onResume();
        web.evaluateJavascript("try{window.__lbResume&&window.__lbResume()}catch(e){}", null);
    }

    @Override protected void onPause() {
        super.onPause();
        inForeground = false;
        CookieManager.getInstance().flush();
        // deliberately NOT calling web.onPause(): the live chat stream keeps running in the background
    }

    @Override protected void onDestroy() { if (web != null) { root.removeAllViews(); web.destroy(); } super.onDestroy(); }

    @Override public void onBackPressed() {
        if (showingOffline) { moveTaskToBack(true); return; }
        // the console has its own back handling through the hash: try the page history first
        if (web.canGoBack()) web.goBack(); else moveTaskToBack(true);
    }

    /* ------------------------------------------------------------------ web clients */
    class Client extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            String sc = u.getScheme() == null ? "" : u.getScheme();
            if (sc.equals("file") && u.toString().contains("android_asset")) return false;
            if ((sc.equals("https") || sc.equals("http")) && HOST.equalsIgnoreCase(u.getHost())) return false;
            if (sc.equals("blob") || sc.equals("data") || sc.equals("about")) return false;
            try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) { /* nothing can open it */ }
            return true;
        }
        @Override public android.webkit.WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            // Data Saver: the app only talks to our own site. Third-party hosts (web fonts, trackers) are blocked.
            Uri u = r.getUrl();
            String sc = u.getScheme() == null ? "" : u.getScheme();
            if ((sc.equals("https") || sc.equals("http")) && u.getHost() != null && !HOST.equalsIgnoreCase(u.getHost()) && !u.getHost().endsWith("whatsapp.net") && !u.getHost().endsWith("whatsapp.com")) {
                return new android.webkit.WebResourceResponse("text/plain", "utf-8", new java.io.ByteArrayInputStream(new byte[0]));
            }
            return super.shouldInterceptRequest(v, r);
        }
        @Override public void onPageStarted(WebView v, String url, Bitmap f) {
            v.evaluateJavascript(POLYFILL, null);
        }
        @Override public void onPageFinished(WebView v, String url) {
            v.evaluateJavascript(POLYFILL, null);
            if (url != null && url.startsWith("https://")) showingOffline = false;
        }
        @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (r.isForMainFrame() && !showingOffline) { showingOffline = true; v.loadUrl("file:///android_asset/offline.html"); }
        }
    }

    class Chrome extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (fileCb != null) fileCb.onReceiveValue(null);
            fileCb = cb;
            try {
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                String[] types = p.getAcceptTypes();
                if (types != null && types.length > 0 && types[0] != null && !types[0].isEmpty()) {
                    i.putExtra(Intent.EXTRA_MIME_TYPES, types);
                    if (types.length == 1) i.setType(types[0]);
                }
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                startActivityForResult(Intent.createChooser(i, "Choose file"), REQ_FILE);
            } catch (Exception e) { fileCb = null; cb.onReceiveValue(null); return false; }
            return true;
        }

        @Override public void onPermissionRequest(PermissionRequest req) {
            runOnUiThread(() -> {
                List<String> need = new ArrayList<>();
                for (String r : req.getResources()) {
                    if (r.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE) && !has(Manifest.permission.RECORD_AUDIO)) need.add(Manifest.permission.RECORD_AUDIO);
                    if (r.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE) && !has(Manifest.permission.CAMERA)) need.add(Manifest.permission.CAMERA);
                }
                if (need.isEmpty()) req.grant(req.getResources());
                else if (Build.VERSION.SDK_INT >= 23) { pendingWebPerm = req; requestPermissions(need.toArray(new String[0]), REQ_PERMS); }
                else req.deny();
            });
        }
    }

    private boolean has(String p) { return Build.VERSION.SDK_INT < 23 || checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        if (req != REQ_FILE || fileCb == null) { super.onActivityResult(req, res, data); return; }
        Uri[] out = null;
        if (res == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                out = new Uri[n];
                for (int i = 0; i < n; i++) out[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) out = new Uri[]{data.getData()};
        }
        fileCb.onReceiveValue(out);
        fileCb = null;
    }

    @Override public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        if (code == REQ_PERMS && pendingWebPerm != null) {
            boolean ok = results.length > 0;
            for (int r : results) if (r != PackageManager.PERMISSION_GRANTED) ok = false;
            if (ok) pendingWebPerm.grant(pendingWebPerm.getResources()); else pendingWebPerm.deny();
            pendingWebPerm = null;
        }
    }

    /* ------------------------------------------------------------------ notifications + service */
    private void askPostNotifications() {
        if (Build.VERSION.SDK_INT >= 33 && !has(Manifest.permission.POST_NOTIFICATIONS))
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 21);
    }

    private void startKeepAlive() {
        try {
            SharedPreferences sp = getSharedPreferences("lbwa", MODE_PRIVATE);
            if (!sp.getBoolean("bg", true)) return;
            Intent i = new Intent(this, KeepAliveService.class);
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(i); else startService(i);
        } catch (Exception e) { /* background start not allowed: the app still works in the foreground */ }
    }

    private void showNotification(String title, String body, String data) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 33 && !has(Manifest.permission.POST_NOTIFICATIONS)) return;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CH_MSG, "Messages", NotificationManager.IMPORTANCE_HIGH);
            ch.enableVibration(true);
            nm.createNotificationChannel(ch);
        }
        String hash = "#/web";
        try {
            JSONObject d = new JSONObject(data);
            String bot = d.optString("botId"), jid = d.optString("jid");
            if (!bot.isEmpty()) hash = "#/web?bot=" + Uri.encode(bot) + (jid.isEmpty() ? "" : "&chat=" + Uri.encode(jid));
        } catch (Exception e) { /* plain notification */ }
        Intent open = new Intent(this, MainActivity.class).putExtra("hash", hash).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int id = notifId++;
        PendingIntent pi = PendingIntent.getActivity(this, id, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        {
            android.app.Notification.Builder nb = Build.VERSION.SDK_INT >= 26 ? new android.app.Notification.Builder(this, CH_MSG) : new android.app.Notification.Builder(this);
            nb.setColor(0xFF3DE0B0).setCategory(android.app.Notification.CATEGORY_MESSAGE).setGroup("chats").setWhen(System.currentTimeMillis()).setShowWhen(true)
              .setLargeIcon(android.graphics.BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher))
              .setSmallIcon(R.drawable.ic_stat).setContentTitle(title).setContentText(body).setContentIntent(pi).setAutoCancel(true)
              .setStyle(new android.app.Notification.BigTextStyle().bigText(body));
            if (Build.VERSION.SDK_INT < 26) { nb.setPriority(android.app.Notification.PRIORITY_HIGH); nb.setDefaults(android.app.Notification.DEFAULT_ALL); }
            nm.notify(id, nb.build());
        }
    }

    /* ------------------------------------------------------------------ downloads */
    private void download(String url, String contentDisposition, String mime) {
        try {
            if (url.startsWith("blob:")) {
                final String js = "(async()=>{try{const r=await fetch(" + JSONObject.quote(url) + ");const b=await r.blob();const f=new FileReader();f.onloadend=()=>{LadybugWAApp.saveBase64(" +
                    JSONObject.quote(URLUtil.guessFileName(url, contentDisposition, mime)) + ",b.type||'application/octet-stream',String(f.result).split(',')[1]||'')};f.readAsDataURL(b);}catch(e){}})()";
                web.evaluateJavascript(js, null);
                return;
            }
            if (url.startsWith("data:")) {
                int c = url.indexOf(',');
                String head = url.substring(5, c);
                byte[] bytes = head.contains("base64") ? Base64.decode(url.substring(c + 1), Base64.DEFAULT) : Uri.decode(url.substring(c + 1)).getBytes("UTF-8");
                String m = head.split("[;,]")[0];
                save(URLUtil.guessFileName(url, contentDisposition, m.isEmpty() ? mime : m), m, bytes);
                return;
            }
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            String name = URLUtil.guessFileName(url, contentDisposition, mime);
            r.setTitle(name).setMimeType(mime).setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            String ck = CookieManager.getInstance().getCookie(url);
            if (ck != null) r.addRequestHeader("Cookie", ck);
            r.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, name);
            ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(r);
            toast("Downloading " + name);
        } catch (Exception e) { toast("Download failed"); }
    }

    private void save(String name, String mime, byte[] bytes) {
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, name);
                v.put(MediaStore.Downloads.MIME_TYPE, mime);
                v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Ladybug WhatsApp");
                Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                try (OutputStream o = getContentResolver().openOutputStream(u)) { o.write(bytes); }
            } else {
                File d = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                try (OutputStream o = new FileOutputStream(new File(d, name))) { o.write(bytes); }
            }
            toast("Saved to Downloads: " + name);
        } catch (Exception e) { toast("Could not save file"); }
    }

    private void toast(String m) { runOnUiThread(() -> Toast.makeText(this, m, Toast.LENGTH_SHORT).show()); }

    /* ------------------------------------------------------------------ JS bridge */
    class Bridge {
        @JavascriptInterface public void notify(String title, String body, String data, String tag) {
            
            runOnUiThread(() -> showNotification(title, body, data));
        }
        @JavascriptInterface public void askNotifications() { runOnUiThread(MainActivity.this::askPostNotifications); }
        @JavascriptInterface public void saveBase64(String name, String mime, String b64) {
            try { save(name, mime, Base64.decode(b64, Base64.DEFAULT)); } catch (Exception e) { toast("Could not save file"); }
        }
        @JavascriptInterface public void vibrate(int ms) {
            try { Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE); if (v != null) v.vibrate(Math.min(Math.max(ms, 5), 200)); } catch (Exception e) { /* ignore */ }
        }
        @JavascriptInterface public boolean backgroundEnabled() { return getSharedPreferences("lbwa", MODE_PRIVATE).getBoolean("bg", true); }
        @JavascriptInterface public void setBackground(boolean on) {
            getSharedPreferences("lbwa", MODE_PRIVATE).edit().putBoolean("bg", on).apply();
            runOnUiThread(() -> { if (on) startKeepAlive(); else stopService(new Intent(MainActivity.this, KeepAliveService.class)); });
        }
    }
}
