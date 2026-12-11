package com.symphonynine.player;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Shader;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.SystemClock;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import android.util.Base64;
import androidx.core.app.NotificationCompat;
import androidx.media.session.MediaButtonReceiver;

public class MediaPlaybackService extends Service {

    public static final String CHANNEL_ID = "symphony_media_channel";
    public static final int NOTIFICATION_ID = 9009;

    public static final String ACTION_UPDATE_MEDIA = "com.symphonynine.player.UPDATE_MEDIA";
    public static final String ACTION_UPDATE_POSITION = "com.symphonynine.player.UPDATE_POSITION";
    public static final String ACTION_CLEAR_MEDIA = "com.symphonynine.player.CLEAR_MEDIA";

    public static final String ACTION_CMD_PLAY_PAUSE = "com.symphonynine.player.CMD_PLAY_PAUSE";
    public static final String ACTION_CMD_PREV = "com.symphonynine.player.CMD_PREV";
    public static final String ACTION_CMD_NEXT = "com.symphonynine.player.CMD_NEXT";
    public static final String ACTION_CMD_FAVORITE = "com.symphonynine.player.CMD_FAVORITE";
    public static final String ACTION_CMD_STOP = "com.symphonynine.player.CMD_STOP";

    private static final String CUSTOM_ACTION_FAVORITE = "com.symphonynine.player.CUSTOM_FAVORITE";
    private static final String CUSTOM_ACTION_CLOSE = "com.symphonynine.player.CUSTOM_CLOSE";

    private MediaSessionCompat mediaSession;
    private String currentTitle = "Fang of Justice";
    private String currentArtist = "<unknown>";
    private String currentAlbum = "";
    private boolean currentPlaying = false;
    private boolean currentFavorite = false;
    private boolean currentIsVideo = false;
    private long currentDurationMs = 0L;
    private long currentPositionMs = 0L;
    private float currentPlaybackRate = 1.0f;
    private Bitmap currentArtwork = null;
    private String lastArtworkSignature = "";
    private boolean lastArtworkIsVideo = false;

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();

        mediaSession = new MediaSessionCompat(this, "SymphonyNo9Session");
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                currentPlaying = true;
                MediaNotificationPlugin.emitMediaAction("play", null);
                refreshPlaybackStateAndNotification();
            }

            @Override
            public void onPause() {
                currentPlaying = false;
                MediaNotificationPlugin.emitMediaAction("pause", null);
                refreshPlaybackStateAndNotification();
            }

            @Override
            public void onSkipToPrevious() {
                MediaNotificationPlugin.emitMediaAction("previous", null);
            }

            @Override
            public void onSkipToNext() {
                MediaNotificationPlugin.emitMediaAction("next", null);
            }

            @Override
            public void onSeekTo(long posMs) {
                currentPositionMs = Math.max(0L, posMs);
                MediaNotificationPlugin.emitMediaAction("seekto", currentPositionMs);
                refreshPlaybackStateAndNotification();
            }

            @Override
            public void onStop() {
                handleStopAndClear();
            }

            @Override
            public void onCustomAction(String action, Bundle extras) {
                if (CUSTOM_ACTION_FAVORITE.equals(action)) {
                    currentFavorite = !currentFavorite;
                    MediaNotificationPlugin.emitMediaAction("favorite", null);
                    refreshPlaybackStateAndNotification();
                } else if (CUSTOM_ACTION_CLOSE.equals(action)) {
                    handleStopAndClear();
                }
            }
        });
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            MediaButtonReceiver.handleIntent(mediaSession, intent);
            String action = intent.getAction();
            if (ACTION_UPDATE_MEDIA.equals(action)) {
                currentTitle = safeStr(intent.getStringExtra("title"), "Fang of Justice");
                currentArtist = safeStr(intent.getStringExtra("artist"), "<unknown>");
                currentAlbum = safeStr(intent.getStringExtra("album"), "");
                currentPlaying = intent.getBooleanExtra("isPlaying", false);
                currentFavorite = intent.getBooleanExtra("isFavorite", false);
                currentIsVideo = intent.getBooleanExtra("isVideo", false);
                currentDurationMs = Math.max(0L, intent.getLongExtra("durationMs", 0L));
                currentPositionMs = Math.max(0L, intent.getLongExtra("positionMs", 0L));
                currentPlaybackRate = Math.max(0.25f, intent.getFloatExtra("playbackRate", 1.0f));

                String artworkB64 = intent.getStringExtra("artworkBase64");
                if (artworkB64 != null && !artworkB64.isEmpty()) {
                    String sig = artworkB64.length() + ":" + artworkB64.substring(0, Math.min(48, artworkB64.length()));
                    if (!sig.equals(lastArtworkSignature) || lastArtworkIsVideo != currentIsVideo || currentArtwork == null) {
                        Bitmap decoded = decodeArtworkBitmap(artworkB64);
                        if (decoded != null) {
                            currentArtwork = currentIsVideo ? applyVideoPlayBadge(decoded) : decoded;
                            lastArtworkSignature = sig;
                            lastArtworkIsVideo = currentIsVideo;
                        }
                    }
                } else if (!lastArtworkSignature.isEmpty() || lastArtworkIsVideo != currentIsVideo || currentArtwork == null) {
                    lastArtworkSignature = "";
                    lastArtworkIsVideo = currentIsVideo;
                    Bitmap fallback = createFallbackArtworkBitmap(currentIsVideo);
                    currentArtwork = currentIsVideo ? applyVideoPlayBadge(fallback) : fallback;
                }
                if (currentArtwork == null) {
                    Bitmap fallback = createFallbackArtworkBitmap(currentIsVideo);
                    currentArtwork = currentIsVideo ? applyVideoPlayBadge(fallback) : fallback;
                }
                refreshPlaybackStateAndNotification();
            } else if (ACTION_UPDATE_POSITION.equals(action)) {
                boolean prevPlaying = currentPlaying;
                long prevDuration = currentDurationMs;
                currentPlaying = intent.getBooleanExtra("isPlaying", currentPlaying);
                long dur = intent.getLongExtra("durationMs", currentDurationMs);
                if (dur > 0L) currentDurationMs = dur;
                currentPositionMs = Math.max(0L, intent.getLongExtra("positionMs", currentPositionMs));
                currentPlaybackRate = Math.max(0.25f, intent.getFloatExtra("playbackRate", currentPlaybackRate));
                if (prevPlaying != currentPlaying || (prevDuration <= 0L && currentDurationMs > 0L)) {
                    refreshPlaybackStateAndNotification();
                } else {
                    updateSessionMetadataAndState();
                }
            } else if (ACTION_CLEAR_MEDIA.equals(action)) {
                clearForegroundNotificationOnly();
            } else if (ACTION_CMD_PLAY_PAUSE.equals(action)) {
                if (currentPlaying) {
                    currentPlaying = false;
                    MediaNotificationPlugin.emitMediaAction("pause", null);
                } else {
                    currentPlaying = true;
                    MediaNotificationPlugin.emitMediaAction("play", null);
                }
                refreshPlaybackStateAndNotification();
            } else if (ACTION_CMD_PREV.equals(action)) {
                MediaNotificationPlugin.emitMediaAction("previous", null);
            } else if (ACTION_CMD_NEXT.equals(action)) {
                MediaNotificationPlugin.emitMediaAction("next", null);
            } else if (ACTION_CMD_FAVORITE.equals(action)) {
                currentFavorite = !currentFavorite;
                MediaNotificationPlugin.emitMediaAction("favorite", null);
                refreshPlaybackStateAndNotification();
            } else if (ACTION_CMD_STOP.equals(action)) {
                handleStopAndClear();
            }
        }
        return START_NOT_STICKY;
    }

    private void handleStopAndClear() {
        currentPlaying = false;
        MediaNotificationPlugin.emitMediaAction("stop", null);
        clearForegroundNotificationOnly();
    }

    private void clearForegroundNotificationOnly() {
        try {
            if (mediaSession != null) {
                mediaSession.setPlaybackState(
                    new PlaybackStateCompat.Builder()
                        .setState(PlaybackStateCompat.STATE_STOPPED, 0L, 0f)
                        .build()
                );
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(NOTIFICATION_ID);
        } catch (Exception ignored) {
            // Ignore cleanup failure
        }
        stopSelf();
    }

    private void updateSessionMetadataAndState() {
        if (mediaSession == null) return;
        MediaMetadataCompat.Builder meta = new MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, currentTitle)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, currentArtist)
            .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, currentAlbum.isEmpty() ? "Fang of Justice" : currentAlbum)
            .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, Math.max(0L, currentDurationMs));
        if (currentArtwork != null) {
            meta.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, currentArtwork);
            meta.putBitmap(MediaMetadataCompat.METADATA_KEY_DISPLAY_ICON, currentArtwork);
        }
        mediaSession.setMetadata(meta.build());

        long actions = PlaybackStateCompat.ACTION_PLAY
            | PlaybackStateCompat.ACTION_PAUSE
            | PlaybackStateCompat.ACTION_PLAY_PAUSE
            | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
            | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
            | PlaybackStateCompat.ACTION_SEEK_TO
            | PlaybackStateCompat.ACTION_STOP;

        PlaybackStateCompat.Builder stateBuilder = new PlaybackStateCompat.Builder()
            .setActions(actions)
            .addCustomAction(
                CUSTOM_ACTION_FAVORITE,
                currentFavorite ? "Unfavorite" : "Favorite",
                currentFavorite ? R.drawable.ic_heart_filled : R.drawable.ic_heart_outline
            )
            .addCustomAction(
                CUSTOM_ACTION_CLOSE,
                "Close",
                R.drawable.ic_close
            )
            .setState(
                currentPlaying ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED,
                currentPositionMs,
                currentPlaying ? currentPlaybackRate : 0f,
                SystemClock.elapsedRealtime()
            );

        mediaSession.setPlaybackState(stateBuilder.build());
        mediaSession.setActive(true);
    }

    private void refreshPlaybackStateAndNotification() {
        updateSessionMetadataAndState();
        Notification notification = buildMediaNotification();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception e) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIFICATION_ID, notification);
        }
    }

    private Notification buildMediaNotification() {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this,
            100,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_music_note)
            .setLargeIcon(currentArtwork)
            .setContentTitle(currentTitle)
            .setContentText(currentArtist)
            .setSubText(currentAlbum.isEmpty() ? null : currentAlbum)
            .setContentIntent(contentIntent)
            .setDeleteIntent(servicePendingIntent(ACTION_CMD_STOP, 105))
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setOngoing(currentPlaying)
            .setShowWhen(false)
            .addAction(
                currentFavorite ? R.drawable.ic_heart_filled : R.drawable.ic_heart_outline,
                currentFavorite ? "Unfavorite" : "Favorite",
                servicePendingIntent(ACTION_CMD_FAVORITE, 101)
            )
            .addAction(
                R.drawable.ic_skip_previous,
                "Previous",
                servicePendingIntent(ACTION_CMD_PREV, 102)
            )
            .addAction(
                currentPlaying ? R.drawable.ic_pause : R.drawable.ic_play,
                currentPlaying ? "Pause" : "Play",
                servicePendingIntent(ACTION_CMD_PLAY_PAUSE, 103)
            )
            .addAction(
                R.drawable.ic_skip_next,
                "Next",
                servicePendingIntent(ACTION_CMD_NEXT, 104)
            )
            .addAction(
                R.drawable.ic_close,
                "Close",
                servicePendingIntent(ACTION_CMD_STOP, 106)
            )
            .setStyle(
                new androidx.media.app.NotificationCompat.MediaStyle()
                    .setMediaSession(mediaSession.getSessionToken())
                    .setShowActionsInCompactView(1, 2, 3)
                    .setShowCancelButton(true)
                    .setCancelButtonIntent(servicePendingIntent(ACTION_CMD_STOP, 107))
            );

        return builder.build();
    }

    private PendingIntent servicePendingIntent(String action, int reqCode) {
        Intent intent = new Intent(this, MediaPlaybackService.class);
        intent.setAction(action);
        return PendingIntent.getService(
            this,
            reqCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Fang of Justice Media Player",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Lock screen and notification playback controls");
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            channel.setShowBadge(false);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.createNotificationChannel(channel);
        }
    }

    private Bitmap decodeArtworkBitmap(String dataUrlOrB64) {
        try {
            String raw = dataUrlOrB64;
            int comma = raw.indexOf(',');
            if (comma >= 0) raw = raw.substring(comma + 1);
            byte[] bytes = Base64.decode(raw, Base64.DEFAULT);
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (Exception e) {
            return null;
        }
    }

    private Bitmap applyVideoPlayBadge(Bitmap src) {
        if (src == null) return null;
        try {
            int w = Math.max(1, src.getWidth());
            int h = Math.max(1, src.getHeight());
            Bitmap out = src.copy(Bitmap.Config.ARGB_8888, true);
            if (out == null) return src;
            Canvas canvas = new Canvas(out);

            float minDim = Math.min(w, h);
            float badgeSize = Math.max(24f, minDim * 0.16f);
            float padX = Math.max(12f, minDim * 0.085f);
            float padBottom = Math.max(12f, minDim * 0.085f);
            float left = padX;
            float bottom = h - padBottom;
            float top = bottom - badgeSize;

            Paint shadow = new Paint(Paint.ANTI_ALIAS_FLAG);
            shadow.setColor(Color.argb(128, 0, 0, 0));
            canvas.drawCircle(left + badgeSize * 0.38f, (top + bottom) * 0.5f, badgeSize * 0.85f, shadow);

            Paint tri = new Paint(Paint.ANTI_ALIAS_FLAG);
            tri.setColor(Color.WHITE);
            tri.setStyle(Paint.Style.FILL);
            Path path = new Path();
            path.moveTo(left, top);
            path.lineTo(left, bottom);
            path.lineTo(left + badgeSize * 0.86f, (top + bottom) * 0.5f);
            path.close();
            canvas.drawPath(path, tri);
            return out;
        } catch (Exception ignored) {
            return src;
        }
    }

    private Bitmap createFallbackArtworkBitmap(boolean isVideo) {
        int size = 256;
        Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        Paint bg = new Paint(Paint.ANTI_ALIAS_FLAG);
        bg.setShader(new LinearGradient(0, 0, size, size, Color.parseColor("#1f1932"), Color.parseColor("#09090b"), Shader.TileMode.CLAMP));
        canvas.drawRect(0, 0, size, size, bg);
        if (!isVideo) {
            Paint note = new Paint(Paint.ANTI_ALIAS_FLAG);
            note.setColor(Color.parseColor("#fde68a"));
            canvas.drawCircle(104, 170, 22, note);
            canvas.drawRect(120, 74, 134, 170, note);
            canvas.drawRect(120, 74, 172, 94, note);
        } else {
            Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
            ring.setColor(Color.argb(60, 56, 189, 248));
            ring.setStyle(Paint.Style.STROKE);
            ring.setStrokeWidth(6f);
            canvas.drawCircle(size * 0.5f, size * 0.5f, 52f, ring);
        }
        return bmp;
    }

    private String safeStr(String s, String fallback) {
        return (s != null && !s.trim().isEmpty()) ? s.trim() : fallback;
    }

    @Override
    public void onDestroy() {
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
