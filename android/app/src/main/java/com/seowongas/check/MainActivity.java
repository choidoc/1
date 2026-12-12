package com.seowongas.check;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.provider.Telephony;
import android.text.TextUtils;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 서원가스 현장체크 — 웹 앱(https://choidoc.github.io/1/)을 감싸는 WebView 앱.
 *
 * - localStorage 유지(거래처 캐시·설정 저장)
 * - 사이트 내부 링크는 WebView 안에서, 전화/지도/외부 링크는 바깥 앱으로
 * - 안전점검표 PNG·JSON 저장, 인쇄(PrintManager)
 * - 뒤로가기 = WebView 히스토리
 */
public class MainActivity extends Activity {

    private static final String START_URL = "https://choidoc.github.io/1/";
    private static final String SITE_HOST = "choidoc.github.io";
    private static final String SITE_PATH = "/1";
    private static final String DOWNLOAD_SUBDIR = "서원가스";
    private static final int REQ_FILE_CHOOSER = 1001;
    private static final int APP_VERSION_CODE = 1420;
    private static final String APP_VERSION_NAME = "1.4.20";

    private WebView webView;
    private ProgressBar progressBar;
    private ValueCallback<Uri[]> filePathCallback;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    /* 페이지에 넣는 다운로드·인쇄 다리 */
    private static final String INJECT_JS =
            "(function(){" +
            "  if (window.__sgBridgeReady) { return; }" +
            "  window.__sgBridgeReady = true;" +
            "  function toB64(buf) {" +
            "    var bytes = new Uint8Array(buf), bin = '', chunk = 0x8000;" +
            "    for (var i = 0; i < bytes.length; i += chunk) {" +
            "      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));" +
            "    }" +
            "    return btoa(bin);" +
            "  }" +
            "  function nativeSave(base64, mime, name) {" +
            "    try { SG.saveBase64(base64, mime || '', name || ''); }" +
            "    catch (e) { }" +
            "  }" +
            "  function grab(a) {" +
            "    var href = a.href || '';" +
            "    var name = a.getAttribute('download') || '';" +
            "    if (href.indexOf('data:') === 0) {" +
            "      var head = href.substring(0, href.indexOf(','));" +
            "      var body = href.substring(href.indexOf(',') + 1);" +
            "      var mime = head.substring(5).split(';')[0] || 'application/octet-stream';" +
            "      if (head.indexOf(';base64') >= 0) { nativeSave(body, mime, name); return; }" +
            "      try { nativeSave(btoa(decodeURIComponent(body)), mime, name); } catch (e) { }" +
            "      return;" +
            "    }" +
            "    fetch(href).then(function(r) {" +
            "      var mime = r.headers.get('content-type') || '';" +
            "      return r.arrayBuffer().then(function(b) { nativeSave(toB64(b), mime, name); });" +
            "    }).catch(function() { try { SG.toast('파일을 저장하지 못했습니다'); } catch (e) { } });" +
            "  }" +
            "  document.addEventListener('click', function(ev) {" +
            "    var el = ev.target;" +
            "    var a = el && el.closest ? el.closest('a[download]') : null;" +
            "    if (!a) { return; }" +
            "    var href = a.href || '';" +
            "    if (href.indexOf('blob:') === 0 || href.indexOf('data:') === 0) {" +
            "      ev.preventDefault();" +
            "      ev.stopPropagation();" +
            "      grab(a);" +
            "    }" +
            "  }, true);" +
            "  window.print = function() { try { SG.printPage(); } catch (e) { } };" +
            "})();";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFFEDF0F6);

        webView = new WebView(this);
        webView.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(webView);

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setIndeterminate(false);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, (int) (3 * getResources().getDisplayMetrics().density));
        lp.gravity = Gravity.TOP;
        progressBar.setLayoutParams(lp);
        root.addView(progressBar);

        setContentView(root);

        configureWebView();
        clearCacheIfVersionChanged();

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(START_URL);
        }
    }

    /* 앱 판(versionCode)이 바뀌면 이전 판의 웹뷰 캐시를 한 번 비운다.
       (localStorage의 거래처·체크 기록은 지우지 않는다 — HTTP 캐시만 정리) */
    private void clearCacheIfVersionChanged() {
        SharedPreferences sp = getSharedPreferences("swgas.app", MODE_PRIVATE);
        int last = sp.getInt("versionCode", 0);
        if (last != APP_VERSION_CODE) {
            try {
                webView.clearCache(true);
            } catch (Exception e) { /* 캐시 정리를 못 해도 앱은 그대로 뜬다 */ }
            sp.edit().putInt("versionCode", APP_VERSION_CODE).apply();
        }
    }

    private void configureWebView() {
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setSupportMultipleWindows(false);
        s.setLoadsImagesAutomatically(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setGeolocationEnabled(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        s.setUserAgentString(s.getUserAgentString() + " SeowonGasCheck/" + APP_VERSION_NAME);

        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        webView.setBackgroundColor(0xFFEDF0F6);
        webView.addJavascriptInterface(new Bridge(), "SG");
        webView.setWebViewClient(new Client());
        webView.setWebChromeClient(new Chrome());
        webView.setDownloadListener(new Downloads());

        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
    }

    /* ── 사이트 내부인지 ──────────────────────────────────────────── */
    private boolean isInternal(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme();
        if (scheme == null || !(scheme.equals("https") || scheme.equals("http"))) return false;
        String host = uri.getHost();
        if (host == null || !host.equalsIgnoreCase(SITE_HOST)) return false;
        String path = uri.getPath();
        if (path == null) return true;
        return path.equals(SITE_PATH) || path.equals(SITE_PATH + "/") || path.startsWith(SITE_PATH + "/");
    }

    private void openExternally(Uri uri) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (ActivityNotFoundException e) {
            toast("이 링크를 열 수 있는 앱이 없습니다: " + uri.getScheme());
        } catch (Exception e) {
            toast("링크를 열지 못했습니다");
        }
    }

    private void handleLink(Uri uri) {
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        switch (scheme) {
            case "tel":
                try {
                    startActivity(new Intent(Intent.ACTION_DIAL, uri));
                } catch (Exception e) {
                    toast("전화 앱을 열지 못했습니다");
                }
                return;
            case "http":
            case "https":
                openExternally(uri);
                return;
            case "javascript":
                return;
            default:
                openExternally(uri);
        }
    }

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (isInternal(uri)) return false;
            handleLink(uri);
            return true;
        }

        @SuppressWarnings("deprecation")
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            Uri uri = Uri.parse(url);
            if (isInternal(uri)) return false;
            handleLink(uri);
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            progressBar.setVisibility(View.GONE);
            view.evaluateJavascript(INJECT_JS, null);
        }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public void onProgressChanged(WebView view, int newProgress) {
            progressBar.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
            progressBar.setProgress(newProgress);
        }

        @Override
        public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
            // window.open(_blank)은 바깥 브라우저/앱으로 넘긴다(사이트 페이지는 그대로 둔다).
            WebView carrier = new WebView(MainActivity.this);
            carrier.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                    handleLink(request.getUrl());
                    return true;
                }

                @SuppressWarnings("deprecation")
                @Override
                public boolean shouldOverrideUrlLoading(WebView v, String url) {
                    handleLink(Uri.parse(url));
                    return true;
                }
            });
            WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
            transport.setWebView(carrier);
            resultMsg.sendToTarget();
            return true;
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                         FileChooserParams params) {
            if (filePathCallback != null) {
                filePathCallback.onReceiveValue(null);
            }
            filePathCallback = callback;

            Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            String[] types = params != null ? params.getAcceptTypes() : null;
            String type = "*/*";
            if (types != null && types.length > 0 && !TextUtils.isEmpty(types[0])) {
                type = types[0].split(",")[0].trim();
                if (type.isEmpty() || type.startsWith(".")) type = "*/*";
            }
            intent.setType(type);
            try {
                startActivityForResult(Intent.createChooser(intent, "파일 선택"), REQ_FILE_CHOOSER);
            } catch (Exception e) {
                filePathCallback = null;
                toast("파일 선택기를 열지 못했습니다");
                return false;
            }
            return true;
        }
    }

    /* ── 다운로드 ─────────────────────────────────────────────────── */
    private class Downloads implements DownloadListener {
        @Override
        public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                    String mimeType, long contentLength) {
            if (url == null) return;
            if (url.startsWith("data:")) {
                String mime = mimeType;
                if (TextUtils.isEmpty(mime)) {
                    int comma = url.indexOf(',');
                    String head = comma > 0 ? url.substring(5, comma) : "";
                    mime = head.split(";")[0];
                }
                String body = url.substring(url.indexOf(',') + 1);
                String name = "서원가스_" + stamp() + (TextUtils.isEmpty(mime) ? ".bin" : extFor(mime));
                saveBase64ToDownloads(body, mime, name);
                return;
            }
            if (url.startsWith("blob:")) {
                // 클릭 가로채기가 이미 저장한 경우가 대부분. 남은 경우만 여기서 처리한다.
                String js = "(function(){fetch('" + url + "').then(function(r){return r.arrayBuffer().then(function(b){" +
                        "var u=new Uint8Array(b),s='',c=0x8000;for(var i=0;i<u.length;i+=c){s+=String.fromCharCode.apply(null,u.subarray(i,i+c));}" +
                        "var m=r.headers.get('content-type')||'';SG.saveBase64(btoa(s),m,'');});}).catch(function(){SG.toast('파일을 저장하지 못했습니다');});})();";
                webView.evaluateJavascript(js, null);
                return;
            }
            downloadWithManager(url, userAgent, contentDisposition, mimeType);
        }
    }

    private void downloadWithManager(String url, String userAgent, String contentDisposition, String mimeType) {
        try {
            String name = URLUtil.guessFileName(url, contentDisposition, mimeType);
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            if (!TextUtils.isEmpty(userAgent)) req.addRequestHeader("User-Agent", userAgent);
            if (!TextUtils.isEmpty(mimeType)) req.setMimeType(mimeType);
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS,
                    DOWNLOAD_SUBDIR + "/" + name);
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm != null) {
                dm.enqueue(req);
                toast("다운로드를 시작했습니다: " + name);
            }
        } catch (Exception e) {
            openExternally(Uri.parse(url));
        }
    }

    private void saveBase64ToDownloads(String base64, String mime, String name) {
        final String safeMime = TextUtils.isEmpty(mime) ? "application/octet-stream" : mime;
        final String fileName = TextUtils.isEmpty(name)
                ? "서원가스_" + stamp() + extFor(safeMime)
                : sanitize(safeName(name, safeMime));
        new Thread(() -> {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                String savedPath;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
                    cv.put(MediaStore.MediaColumns.MIME_TYPE, safeMime);
                    cv.put(MediaStore.MediaColumns.RELATIVE_PATH,
                            Environment.DIRECTORY_DOWNLOADS + "/" + DOWNLOAD_SUBDIR);
                    Uri target = getContentResolver()
                            .insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (target == null) throw new IllegalStateException("저장 위치를 만들지 못했습니다");
                    OutputStream os = getContentResolver().openOutputStream(target);
                    if (os == null) throw new IllegalStateException("파일을 열지 못했습니다");
                    os.write(bytes);
                    os.close();
                    savedPath = "다운로드/" + DOWNLOAD_SUBDIR;
                } else {
                    File dir = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), DOWNLOAD_SUBDIR);
                    if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("폴더를 만들지 못했습니다");
                    File out = new File(dir, fileName);
                    FileOutputStream fos = new FileOutputStream(out);
                    fos.write(bytes);
                    fos.close();
                    savedPath = out.getAbsolutePath();
                }
                toast("저장했습니다 · " + savedPath + "/" + fileName);
            } catch (Exception e) {
                toast("파일을 저장하지 못했습니다: " + e.getMessage());
            }
        }).start();
    }

    private String safeName(String name, String mime) {
        String n = name.trim();
        if (TextUtils.isEmpty(extensionOf(n))) {
            n = n + extFor(mime);
        }
        return n;
    }

    private String sanitize(String name) {
        String cleaned = name.replaceAll("[\\\\/:*?\"<>|\\s]+", "_");
        return TextUtils.isEmpty(cleaned) ? "서원가스_" + stamp() + ".bin" : cleaned;
    }

    private String extensionOf(String name) {
        int dot = name.lastIndexOf('.');
        return dot > 0 && dot > name.length() - 6 ? name.substring(dot + 1) : "";
    }

    private String extFor(String mime) {
        if (mime == null) return ".bin";
        String m = mime.toLowerCase(Locale.ROOT);
        if (m.contains("png")) return ".png";
        if (m.contains("jpeg") || m.contains("jpg")) return ".jpg";
        if (m.contains("json")) return ".json";
        if (m.contains("pdf")) return ".pdf";
        if (m.contains("html")) return ".html";
        return ".bin";
    }

    private String stamp() {
        return new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.KOREA).format(new Date());
    }

    /* ── 인쇄 ─────────────────────────────────────────────────────── */
    private void doPrint() {
        if (webView == null) return;
        // 인쇄용 배치(compact 해제·서명 반영)를 위해 beforeprint 이벤트를 먼저 보낸다.
        webView.evaluateJavascript(
                "try{window.dispatchEvent(new Event('beforeprint'));}catch(e){}", null);
        mainHandler.postDelayed(() -> {
            try {
                PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                if (pm == null) {
                    toast("인쇄 기능을 쓸 수 없습니다");
                    return;
                }
                String jobName = "서원가스_안전점검표_" + stamp();
                PrintDocumentAdapter base = webView.createPrintDocumentAdapter(jobName);
                PrintDocumentAdapter adapter = new PrintDocumentAdapter() {
                    @Override
                    public void onStart() {
                        base.onStart();
                    }

                    @Override
                    public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes,
                                         android.os.CancellationSignal signal,
                                         LayoutResultCallback callback, Bundle extras) {
                        base.onLayout(oldAttributes, newAttributes, signal, callback, extras);
                    }

                    @Override
                    public void onWrite(android.print.PageRange[] pages, android.os.ParcelFileDescriptor dest,
                                        android.os.CancellationSignal signal, WriteResultCallback callback) {
                        base.onWrite(pages, dest, signal, callback);
                    }

                    @Override
                    public void onFinish() {
                        base.onFinish();
                        webView.evaluateJavascript(
                                "try{window.dispatchEvent(new Event('afterprint'));}catch(e){}", null);
                    }
                };
                PrintAttributes attrs = new PrintAttributes.Builder()
                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                        .setResolution(new PrintAttributes.Resolution("pdf", "PDF", 600, 600))
                        .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                        .build();
                pm.print(jobName, adapter, attrs);
            } catch (Exception e) {
                toast("인쇄 화면을 열지 못했습니다: " + e.getMessage());
            }
        }, 450);
    }

    /* ── 거래명세표 공유·문자 ──────────────────────────────────────
       웹 화면(invoice.js)이 명세표 PNG·전화번호·문구를 넘기면
       사진을 캐시/share 에 저장해 content:// 주소를 만들고,
       전화번호가 있으면 기본 문자 앱(삼성/구글)을 사진·본문이 채워진 채로 연다.
       문자 앱이 못 받거나 번호가 없으면 공유 시트(createChooser)로 연다. */
    private void doShareReceipt(String base64, String tel, String text, String name) {
        if (base64 == null || base64.isEmpty()) {
            toast("명세표 그림을 만들지 못했습니다");
            return;
        }
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            File dir = ReceiptProvider.shareDir(this);
            long keepFrom = System.currentTimeMillis() - 24L * 60 * 60 * 1000;
            File[] old = dir.listFiles();
            if (old != null) {
                for (File f : old) {
                    if (f.isFile() && f.lastModified() < keepFrom) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }
            }
            String fileName = sanitize(safeName(
                    TextUtils.isEmpty(name) ? "거래명세표_" + stamp() + ".png" : name, "image/png"));
            File out = new File(dir, fileName);
            FileOutputStream fos = new FileOutputStream(out);
            fos.write(bytes);
            fos.close();

            String phone = tel == null ? "" : tel.replaceAll("[^0-9+]", "");
            String body = text == null ? "" : text;
            Uri uri = ReceiptProvider.uriFor(this, out);

            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("image/png");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.putExtra(Intent.EXTRA_TEXT, body);
            send.putExtra("sms_body", body);
            if (!phone.isEmpty()) {
                send.putExtra("address", phone);
                send.putExtra("addresses", new String[]{phone});
            }
            send.setClipData(ClipData.newRawUri("", uri));
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

            if (!phone.isEmpty()) {
                String smsPkg = defaultSmsPackage();
                if (!TextUtils.isEmpty(smsPkg)) {
                    Intent direct = new Intent(send);
                    direct.setPackage(smsPkg);
                    try {
                        startActivity(direct);
                        return;
                    } catch (Exception e) {
                        /* 기본 문자 앱이 이 방식(사진+주소)을 받지 않으면 공유 시트로 */
                    }
                }
            }

            Intent chooser = Intent.createChooser(send,
                    phone.isEmpty() ? "거래명세표 공유" : "거래명세표 문자 보내기");
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            chooser.setClipData(send.getClipData());
            try {
                startActivity(chooser);
            } catch (Exception e) {
                toast("공유 화면을 열지 못했습니다");
            }
        } catch (Exception e) {
            toast("명세표를 넘기지 못했습니다: " + e.getMessage());
        }
    }

    /** 폰에 정한 기본 문자 앱의 패키지 이름(없으면 null). */
    private String defaultSmsPackage() {
        try {
            return Telephony.Sms.getDefaultSmsPackage(this);
        } catch (Exception e) {
            return null;
        }
    }

    /* ── JS 다리 ──────────────────────────────────────────────────── */
    private class Bridge {
        @JavascriptInterface
        public void saveBase64(String base64, String mime, String name) {
            if (base64 == null) return;
            saveBase64ToDownloads(base64, mime, name);
        }

        /** 거래명세표 PNG(base64) + 거래처 전화번호 + 문자 문구를 받아 문자·공유로 넘긴다. */
        @JavascriptInterface
        public void shareReceipt(String base64, String tel, String text, String name) {
            final String b64 = base64, phone = tel, body = text, fileName = name;
            mainHandler.post(() -> doShareReceipt(b64, phone, body, fileName));
        }

        @JavascriptInterface
        public void printPage() {
            mainHandler.post(MainActivity.this::doPrint);
        }

        @JavascriptInterface
        public void toast(String message) {
            mainHandler.post(() -> toast(message == null ? "" : message));
        }

        @JavascriptInterface
        public String appVersion() {
            return APP_VERSION_NAME;
        }

        @JavascriptInterface
        public int appVersionCode() {
            return APP_VERSION_CODE;
        }
    }

    /* ── 생명주기 ─────────────────────────────────────────────────── */
    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE_CHOOSER) {
            if (filePathCallback != null) {
                Uri[] result = null;
                if (resultCode == RESULT_OK && data != null) {
                    if (data.getClipData() != null) {
                        int count = data.getClipData().getItemCount();
                        result = new Uri[count];
                        for (int i = 0; i < count; i++) {
                            result[i] = data.getClipData().getItemAt(i).getUri();
                        }
                    } else if (data.getData() != null) {
                        result = new Uri[]{data.getData()};
                    }
                }
                filePathCallback.onReceiveValue(result);
                filePathCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }
}
