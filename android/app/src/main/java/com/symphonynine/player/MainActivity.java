package com.symphonynine.player;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private final Handler keepScreenHandler = new Handler(Looper.getMainLooper());
    private volatile long lastUserTouchMs = System.currentTimeMillis();
    private boolean activityResumed = false;
    private BroadcastReceiver screenStateReceiver;

    private final Runnable enforceNaturalScreenTimeoutRunnable = new Runnable() {
        @Override
        public void run() {
            clearAllScreenWakeLocks();
            if (activityResumed) {
                keepScreenHandler.postDelayed(this, 1500L);
            }
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(InternalStoragePlugin.class);
        registerPlugin(MediaNotificationPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        lastUserTouchMs = System.currentTimeMillis();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
            webView.setKeepScreenOn(false);
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setAllowFileAccess(true);
            settings.setAllowContentAccess(true);
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
        }

        registerScreenStateReceiver();
    }

    @Override
    public void onUserInteraction() {
        super.onUserInteraction();
        lastUserTouchMs = System.currentTimeMillis();
    }

    @Override
    public void onWindowAttributesChanged(WindowManager.LayoutParams params) {
        if (params != null && (params.flags & WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) != 0) {
            params.flags &= ~WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
        }
        super.onWindowAttributesChanged(params);
    }

    @Override
    public void onResume() {
        super.onResume();
        activityResumed = true;
        lastUserTouchMs = System.currentTimeMillis();
        clearAllScreenWakeLocks();
        keepScreenHandler.removeCallbacks(enforceNaturalScreenTimeoutRunnable);
        keepScreenHandler.postDelayed(enforceNaturalScreenTimeoutRunnable, 1500L);
    }

    @Override
    public void onPause() {
        activityResumed = false;
        keepScreenHandler.removeCallbacks(enforceNaturalScreenTimeoutRunnable);
        clearAllScreenWakeLocks();
        super.onPause();
    }

    @Override
    public void onDestroy() {
        activityResumed = false;
        keepScreenHandler.removeCallbacks(enforceNaturalScreenTimeoutRunnable);
        if (screenStateReceiver != null) {
            try {
                unregisterReceiver(screenStateReceiver);
            } catch (Exception ignored) {}
            screenStateReceiver = null;
        }
        super.onDestroy();
    }

    private void registerScreenStateReceiver() {
        if (screenStateReceiver != null) return;
        screenStateReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent == null) return;
                String action = intent.getAction();
                if (Intent.ACTION_SCREEN_OFF.equals(action)) {
                    long idleMs = Math.max(0L, System.currentTimeMillis() - lastUserTouchMs);
                    MediaNotificationPlugin.emitScreenState(false, idleMs);
                } else if (Intent.ACTION_SCREEN_ON.equals(action) || Intent.ACTION_USER_PRESENT.equals(action)) {
                    lastUserTouchMs = System.currentTimeMillis();
                    MediaNotificationPlugin.emitScreenState(true, 0L);
                }
            }
        };
        IntentFilter filter = new IntentFilter();
        filter.addAction(Intent.ACTION_SCREEN_OFF);
        filter.addAction(Intent.ACTION_SCREEN_ON);
        filter.addAction(Intent.ACTION_USER_PRESENT);
        try {
            ContextCompat.registerReceiver(this, screenStateReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
        } catch (Exception ignored) {}
    }

    private void clearAllScreenWakeLocks() {
        try {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            View decor = getWindow().getDecorView();
            if (decor != null) {
                clearKeepScreenOnRecursive(decor);
            }
            if (getBridge() != null && getBridge().getWebView() != null) {
                clearKeepScreenOnRecursive(getBridge().getWebView());
            }
        } catch (Exception ignored) {}
    }

    private void clearKeepScreenOnRecursive(View view) {
        if (view == null) return;
        if (view.getKeepScreenOn()) {
            view.setKeepScreenOn(false);
        }
        if (view instanceof ViewGroup) {
            ViewGroup vg = (ViewGroup) view;
            int count = vg.getChildCount();
            for (int i = 0; i < count; i++) {
                clearKeepScreenOnRecursive(vg.getChildAt(i));
            }
        }
    }
}
