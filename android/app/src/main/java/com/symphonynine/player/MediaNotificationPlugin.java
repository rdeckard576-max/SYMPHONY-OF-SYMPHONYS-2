package com.symphonynine.player;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.database.ContentObserver;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.media.audiofx.AudioEffect;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.WindowManager;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.ref.WeakReference;
import java.util.Locale;

@CapacitorPlugin(name = "MediaNotification")
public class MediaNotificationPlugin extends Plugin {

    private static WeakReference<MediaNotificationPlugin> instanceRef = new WeakReference<>(null);

    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private AudioManager.OnAudioFocusChangeListener focusListener;
    private ContentObserver volumeObserver;
    private int focusLevel = 4;

    public static void emitMediaAction(String action, Long positionMs) {
        MediaNotificationPlugin plugin = instanceRef.get();
        if (plugin == null) return;
        JSObject data = new JSObject();
        data.put("action", action);
        if (positionMs != null) {
            data.put("positionMs", positionMs.longValue());
        }
        plugin.notifyListeners("mediaAction", data);
    }

    public static void emitScreenState(boolean screenOn, long idleMs) {
        MediaNotificationPlugin plugin = instanceRef.get();
        if (plugin == null) return;
        JSObject data = new JSObject();
        data.put("screenOn", screenOn);
        data.put("idleMs", idleMs);
        plugin.notifyListeners("screenState", data);
    }

    @Override
    public void load() {
        super.load();
        instanceRef = new WeakReference<>(this);
        audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        registerVolumeObserver();
    }

    @Override
    protected void handleOnDestroy() {
        unregisterVolumeObserver();
        abandonAudioFocus();
        if (instanceRef.get() == this) {
            instanceRef.clear();
        }
        super.handleOnDestroy();
    }

    private void registerVolumeObserver() {
        if (volumeObserver != null) return;
        volumeObserver = new ContentObserver(new Handler(Looper.getMainLooper())) {
            @Override
            public void onChange(boolean selfChange) {
                super.onChange(selfChange);
                emitSystemVolume();
            }
        };
        try {
            getContext().getContentResolver().registerContentObserver(
                Settings.System.CONTENT_URI,
                true,
                volumeObserver
            );
        } catch (Exception ignored) {
            // Ignore observer registration issue
        }
    }

    private void unregisterVolumeObserver() {
        if (volumeObserver != null) {
            try {
                getContext().getContentResolver().unregisterContentObserver(volumeObserver);
            } catch (Exception ignored) {}
            volumeObserver = null;
        }
    }

    private void emitSystemVolume() {
        if (audioManager == null) return;
        int cur = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
        int max = Math.max(1, audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC));
        JSObject data = new JSObject();
        data.put("isMuted", cur <= 0);
        data.put("ratio", (double) cur / (double) max);
        notifyListeners("systemVolume", data);
    }

    private long readLongArg(PluginCall call, String name, long fallback) {
        Object val = call.getData().opt(name);
        if (val instanceof Number) {
            return ((Number) val).longValue();
        }
        if (val instanceof String) {
            try {
                return Math.round(Double.parseDouble((String) val));
            } catch (Exception ignored) {
                return fallback;
            }
        }
        return fallback;
    }

    private float readFloatArg(PluginCall call, String name, float fallback) {
        Object val = call.getData().opt(name);
        if (val instanceof Number) {
            return ((Number) val).floatValue();
        }
        if (val instanceof String) {
            try {
                return Float.parseFloat((String) val);
            } catch (Exception ignored) {
                return fallback;
            }
        }
        return fallback;
    }

    @PluginMethod
    public void updateMedia(PluginCall call) {
        Intent intent = new Intent(getContext(), MediaPlaybackService.class);
        intent.setAction(MediaPlaybackService.ACTION_UPDATE_MEDIA);
        intent.putExtra("title", call.getString("title", "Fang of Justice"));
        intent.putExtra("artist", call.getString("artist", "<unknown>"));
        intent.putExtra("album", call.getString("album", ""));
        intent.putExtra("isPlaying", Boolean.TRUE.equals(call.getBoolean("isPlaying", false)));
        intent.putExtra("isFavorite", Boolean.TRUE.equals(call.getBoolean("isFavorite", false)));
        intent.putExtra("isVideo", Boolean.TRUE.equals(call.getBoolean("isVideo", false)));
        intent.putExtra("durationMs", readLongArg(call, "durationMs", 0L));
        intent.putExtra("positionMs", readLongArg(call, "positionMs", 0L));
        intent.putExtra("playbackRate", readFloatArg(call, "playbackRate", 1.0f));
        String art = call.getString("artworkBase64");
        if (art != null) intent.putExtra("artworkBase64", art);

        try {
            ContextCompat.startForegroundService(getContext(), intent);
        } catch (Exception e) {
            try {
                getContext().startService(intent);
            } catch (Exception ignored) {}
        }
        call.resolve();
    }

    @PluginMethod
    public void updatePosition(PluginCall call) {
        Intent intent = new Intent(getContext(), MediaPlaybackService.class);
        intent.setAction(MediaPlaybackService.ACTION_UPDATE_POSITION);
        intent.putExtra("isPlaying", Boolean.TRUE.equals(call.getBoolean("isPlaying", false)));
        intent.putExtra("durationMs", readLongArg(call, "durationMs", 0L));
        intent.putExtra("positionMs", readLongArg(call, "positionMs", 0L));
        intent.putExtra("playbackRate", readFloatArg(call, "playbackRate", 1.0f));
        try {
            getContext().startService(intent);
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void clearMedia(PluginCall call) {
        Intent intent = new Intent(getContext(), MediaPlaybackService.class);
        intent.setAction(MediaPlaybackService.ACTION_CLEAR_MEDIA);
        try {
            getContext().startService(intent);
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void configureMediaController(PluginCall call) {
        boolean preferHw = Boolean.TRUE.equals(call.getBoolean("preferHardwareDecoder", true));
        String decoderMode = call.getString("decoderMode", "HW");
        JSArray decoders4K = new JSArray();
        String preferred4k = "";
        boolean supports4k = false;

        try {
            MediaCodecList codecList = new MediaCodecList(MediaCodecList.REGULAR_CODECS);
            for (MediaCodecInfo info : codecList.getCodecInfos()) {
                if (info.isEncoder()) continue;
                boolean isHw = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? info.isHardwareAccelerated() : !info.getName().toLowerCase(Locale.US).contains("google.");
                if (!isHw) continue;
                for (String type : info.getSupportedTypes()) {
                    if (type.startsWith("video/")) {
                        MediaCodecInfo.CodecCapabilities caps = info.getCapabilitiesForType(type);
                        MediaCodecInfo.VideoCapabilities vc = caps != null ? caps.getVideoCapabilities() : null;
                        if (vc != null && vc.isSizeSupported(3840, 2160)) {
                            supports4k = true;
                            decoders4K.put(info.getName());
                            if (preferred4k.isEmpty()) preferred4k = info.getName();
                            break;
                        }
                    }
                }
            }
        } catch (Exception ignored) {}

        JSObject ret = new JSObject();
        ret.put("controllerConfigured", true);
        ret.put("preferHardwareDecoder", preferHw);
        ret.put("decoderMode", decoderMode);
        ret.put("supports4kHardwareDecoding", supports4k);
        ret.put("preferred4kDecoder", preferred4k);
        ret.put("decoders4K", decoders4K);
        call.resolve(ret);
    }

    @PluginMethod
    public void setFloatingOverlay(PluginCall call) {
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                try {
                    activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    if (getBridge() != null && getBridge().getWebView() != null) {
                        getBridge().getWebView().setKeepScreenOn(false);
                    }
                } catch (Exception ignored) {}
            });
        }
        call.resolve();
    }

    @PluginMethod
    public void setAudioFocusConfig(PluginCall call) {
        focusLevel = call.getInt("level", 4);
        boolean isPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", false));
        if (audioManager == null) {
            call.resolve();
            return;
        }
        if (focusLevel <= 1 || !isPlaying) {
            abandonAudioFocus();
            call.resolve();
            return;
        }

        if (focusListener == null) {
            focusListener = focusChange -> {
                if (focusChange == AudioManager.AUDIOFOCUS_LOSS || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                    emitMediaAction("focus_pause", null);
                } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
                    emitMediaAction(focusLevel >= 3 ? "focus_duck" : "focus_pause", null);
                } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
                    emitMediaAction("focus_unduck", null);
                    emitMediaAction("focus_regain", null);
                }
            };
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest == null) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build();
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(attrs)
                    .setOnAudioFocusChangeListener(focusListener)
                    .build();
            }
            audioManager.requestAudioFocus(audioFocusRequest);
        } else {
            audioManager.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN);
        }
        call.resolve();
    }

    private void abandonAudioFocus() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
            } else if (focusListener != null) {
                audioManager.abandonAudioFocus(focusListener);
            }
        } catch (Exception ignored) {}
    }

    @PluginMethod
    public void getSystemVolume(PluginCall call) {
        JSObject ret = new JSObject();
        if (audioManager != null) {
            int cur = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
            int max = Math.max(1, audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC));
            ret.put("isMuted", cur <= 0);
            ret.put("ratio", (double) cur / (double) max);
        } else {
            ret.put("isMuted", false);
            ret.put("ratio", 1.0);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void openSystemEqualizer(PluginCall call) {
        JSObject ret = new JSObject();
        boolean opened = false;
        Activity activity = getActivity();
        if (activity != null) {
            try {
                Intent eq = new Intent(AudioEffect.ACTION_DISPLAY_AUDIO_EFFECT_CONTROL_PANEL);
                eq.putExtra(AudioEffect.EXTRA_PACKAGE_NAME, activity.getPackageName());
                eq.putExtra(AudioEffect.EXTRA_CONTENT_TYPE, AudioEffect.CONTENT_TYPE_MUSIC);
                activity.startActivityForResult(eq, 9012);
                opened = true;
            } catch (Exception ignored) {
                opened = false;
            }
        }
        ret.put("opened", opened);
        call.resolve(ret);
    }
}
