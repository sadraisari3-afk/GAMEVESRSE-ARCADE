package ai.voiceverse.mobile;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.net.http.SslError;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

public class MainActivity extends Activity {
    private static final String TAG = "VOICEVERSE";
    private static final int MIC_PERMISSION_REQUEST = 41;
    private static final String APP_HOST = "voiceverse-ai-180n.onrender.com";
    private static final String APP_URL = "https://" + APP_HOST + "/?refresh=17";
    private static final long LOAD_TIMEOUT_MS = 40000L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private WebView webView;
    private FrameLayout root;
    private FrameLayout splashLayer;
    private TextView statusText;
    private ProgressBar progressBar;
    private Button retryButton;
    private PermissionRequest pendingWebPermission;
    private boolean pageReady = false;
    private boolean pageFailed = false;

    private final Runnable loadTimeout = () -> {
        if (!pageReady && !pageFailed) {
            showLoadError("اتصال به سرور طول کشید. اینترنت را بررسی کن و دوباره بزن.");
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        window.setStatusBarColor(Color.rgb(3, 8, 24));
        window.setNavigationBarColor(Color.rgb(3, 8, 24));
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(3, 8, 24));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(3, 8, 24));
        webView.setVisibility(View.INVISIBLE);
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        buildSplashLayer();
        setContentView(root);
        configureWebView();
        showLoading();
        webView.loadUrl(buildAppUrl());
    }

    private String buildAppUrl() {
        return APP_URL + "&nocache=" + System.currentTimeMillis();
    }

    private void buildSplashLayer() {
        splashLayer = new FrameLayout(this);
        splashLayer.setBackgroundColor(Color.rgb(3, 8, 24));

        ImageView artwork = new ImageView(this);
        artwork.setImageResource(R.drawable.voiceverse_splash);
        artwork.setScaleType(ImageView.ScaleType.CENTER_CROP);
        splashLayer.addView(artwork, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        View shade = new View(this);
        GradientDrawable gradient = new GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{0x00030818, 0x66030818, 0xF0030818});
        shade.setBackground(gradient);
        splashLayer.addView(shade, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        LinearLayout bottomPanel = new LinearLayout(this);
        bottomPanel.setOrientation(LinearLayout.VERTICAL);
        bottomPanel.setGravity(Gravity.CENTER);
        bottomPanel.setPadding(dp(20), dp(14), dp(20), dp(22));

        LinearLayout.LayoutParams panelParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT);
        panelParams.gravity = Gravity.BOTTOM;
        panelParams.setMargins(dp(22), 0, dp(22), dp(18));
        bottomPanel.setLayoutParams(panelParams);

        progressBar = new ProgressBar(this);
        progressBar.setIndeterminateTintList(ColorStateList.valueOf(Color.WHITE));
        bottomPanel.addView(progressBar, new LinearLayout.LayoutParams(dp(34), dp(34)));

        statusText = new TextView(this);
        statusText.setText("در حال اتصال به VOICEVERSE AI...");
        statusText.setTextColor(Color.WHITE);
        statusText.setTextSize(15);
        statusText.setGravity(Gravity.CENTER);
        statusText.setPadding(0, dp(12), 0, dp(10));
        bottomPanel.addView(statusText, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT));

        retryButton = new Button(this);
        retryButton.setText("تلاش دوباره");
        retryButton.setTextColor(Color.WHITE);
        retryButton.setAllCaps(false);
        retryButton.setBackgroundTintList(ColorStateList.valueOf(0xFF087DFF));
        retryButton.setOnClickListener(v -> retryLoad());
        bottomPanel.addView(retryButton, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, dp(48)));
        retryButton.setVisibility(View.GONE);

        splashLayer.addView(bottomPanel);
        root.addView(splashLayer, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
    }

    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadsImagesAutomatically(true);
        settings.setBlockNetworkImage(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                if (!pageReady) showLoading();
            }

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                super.onPageCommitVisible(view, url);
                revealPage();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                view.evaluateJavascript(
                        "document.documentElement.style.backgroundColor='#030818';" +
                        "if(document.body && !document.body.style.backgroundColor){" +
                        "document.body.style.backgroundColor='#030818';}",
                        null);
                revealPage();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request != null && request.isForMainFrame()) {
                    Log.e(TAG, "Main page load error: " + error.getDescription());
                    showLoadError("صفحه باز نشد. اینترنت یا اتصال به سرور را بررسی کن.");
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request,
                                            android.webkit.WebResourceResponse response) {
                super.onReceivedHttpError(view, request, response);
                if (request != null && request.isForMainFrame() && response.getStatusCode() >= 400) {
                    Log.e(TAG, "HTTP error: " + response.getStatusCode());
                    showLoadError("سرور فعلاً پاسخ درستی نداد. دوباره تلاش کن.");
                }
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler sslHandler, SslError error) {
                Log.e(TAG, "SSL error: " + error);
                sslHandler.cancel();
                showLoadError("اتصال امن برقرار نشد. تاریخ و ساعت گوشی و اینترنت را بررسی کن.");
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage message) {
                Log.d(TAG, message.message() + " (" + message.sourceId() + ":" + message.lineNumber() + ")");
                return true;
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    String host = Uri.parse(request.getOrigin().toString()).getHost();
                    boolean trustedHost = APP_HOST.equalsIgnoreCase(host);
                    boolean asksForAudio = false;
                    for (String resource : request.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) asksForAudio = true;
                    }
                    if (!trustedHost || !asksForAudio) {
                        request.deny();
                        return;
                    }
                    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                    } else {
                        pendingWebPermission = request;
                        requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MIC_PERMISSION_REQUEST);
                    }
                });
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pendingWebPermission == request) pendingWebPermission = null;
            }
        });
    }

    private void showLoading() {
        pageFailed = false;
        splashLayer.setVisibility(View.VISIBLE);
        splashLayer.setAlpha(1f);
        webView.setVisibility(View.INVISIBLE);
        progressBar.setVisibility(View.VISIBLE);
        statusText.setText("در حال اتصال به VOICEVERSE AI...");
        retryButton.setVisibility(View.GONE);
        handler.removeCallbacks(loadTimeout);
        handler.postDelayed(loadTimeout, LOAD_TIMEOUT_MS);
    }

    private void revealPage() {
        if (pageFailed || pageReady) return;
        pageReady = true;
        handler.removeCallbacks(loadTimeout);
        webView.setVisibility(View.VISIBLE);
        splashLayer.animate().alpha(0f).setDuration(220).withEndAction(() -> {
            if (splashLayer != null) splashLayer.setVisibility(View.GONE);
        }).start();
    }

    private void showLoadError(String message) {
        if (pageReady) return;
        pageFailed = true;
        handler.removeCallbacks(loadTimeout);
        splashLayer.setVisibility(View.VISIBLE);
        splashLayer.setAlpha(1f);
        progressBar.setVisibility(View.GONE);
        statusText.setText(message);
        retryButton.setVisibility(View.VISIBLE);
        webView.setVisibility(View.INVISIBLE);
    }

    private void retryLoad() {
        pageReady = false;
        showLoading();
        webView.loadUrl(buildAppUrl());
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == MIC_PERMISSION_REQUEST && pendingWebPermission != null) {
            PermissionRequest request = pendingWebPermission;
            pendingWebPermission = null;
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                try {
                    request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                } catch (IllegalStateException ignored) {
                    Toast.makeText(this, "برای استفاده از میکروفون دوباره دکمهٔ ضبط را بزن.", Toast.LENGTH_LONG).show();
                }
            } else {
                request.deny();
                Toast.makeText(this, "برای استفاده از میکروفون، مجوز ضبط صدا را فعال کن.", Toast.LENGTH_LONG).show();
            }
        }
    }

    @Override
    public void onBackPressed() {
        if (pageReady && webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
            WebView.resumeTimers();
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (pendingWebPermission != null) {
            try { pendingWebPermission.deny(); } catch (Exception ignored) { }
            pendingWebPermission = null;
        }
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}