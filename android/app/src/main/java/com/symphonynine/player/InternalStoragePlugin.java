package com.symphonynine.player;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.View;
import android.view.WindowManager;
import android.webkit.MimeTypeMap;
import android.webkit.WebView;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@CapacitorPlugin(
    name = "InternalStorage",
    permissions = {
        @Permission(
            alias = "media",
            strings = {
                Manifest.permission.READ_MEDIA_AUDIO,
                Manifest.permission.READ_MEDIA_VIDEO,
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.POST_NOTIFICATIONS
            }
        ),
        @Permission(
            alias = "legacyStorage",
            strings = {
                Manifest.permission.READ_EXTERNAL_STORAGE,
                Manifest.permission.WRITE_EXTERNAL_STORAGE
            }
        )
    }
)
public class InternalStoragePlugin extends Plugin {

    private static final Set<String> AUDIO_EXTS = new HashSet<>(Arrays.asList(
        "mp3", "m4a", "aac", "heaac", "adts", "ogg", "oga", "opus", "wma", "spx", "speex",
        "amr", "awb", "3ga", "ra", "rm", "ram", "flac", "alac", "caf", "wav", "wave",
        "aiff", "aif", "aifc", "ape", "mpc", "mp+", "mpp", "wv", "tta", "ac3", "ec3", "eac3",
        "dts", "dtshd", "thd", "truehd", "mlp", "pcm", "raw", "lpcm", "ulaw", "mulaw", "alaw",
        "au", "snd", "adpcm", "vox", "dsf", "dff", "dsdiff", "mid", "midi", "smf", "kar",
        "mka", "webm", "weba", "m4b", "m4p", "m4r"
    ));

    private static final Set<String> VIDEO_EXTS = new HashSet<>(Arrays.asList(
        "mp4", "m4v", "mkv", "webm", "mov", "avi", "wmv", "asf", "flv", "f4v", "ts", "m2ts",
        "mts", "3gp", "3g2", "mpg", "mpeg", "mpe", "vob", "ogv", "ogm", "divx", "xvid",
        "rmvb", "rv", "mxf", "wtv", "qt", "hevc", "h265", "h264", "av1"
    ));

    private static final Set<String> PDF_EXTS = new HashSet<>(Arrays.asList("pdf"));

    private static final Set<String> IMAGE_EXTS = new HashSet<>(Arrays.asList(
        "jpg", "jpeg", "png", "gif", "webp", "bmp", "avif", "svg", "heic", "heif"
    ));

    private static final Set<String> SUB_LYRIC_EXTS = new HashSet<>(Arrays.asList(
        "srt", "vtt", "ass", "ssa", "sub", "lrc", "txt"
    ));

    private final Map<String, File> writeSessions = new HashMap<>();

    private boolean hasMediaPermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            boolean audio = ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_MEDIA_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
            boolean video = ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_MEDIA_VIDEO)
                == PackageManager.PERMISSION_GRANTED;
            boolean images = ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_MEDIA_IMAGES)
                == PackageManager.PERMISSION_GRANTED;
            return (audio && video && images) || hasAllFilesAccess();
        }
        boolean legacyRead = ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_EXTERNAL_STORAGE)
            == PackageManager.PERMISSION_GRANTED;
        return legacyRead || hasAllFilesAccess();
    }

    private boolean hasAllFilesAccess() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return Environment.isExternalStorageManager();
        }
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_EXTERNAL_STORAGE)
            == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasOverlayPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return Settings.canDrawOverlays(getContext());
        }
        return true;
    }

    private JSObject buildPermissionStatus() {
        JSObject ret = new JSObject();
        ret.put("granted", hasMediaPermissions());
        ret.put("allFilesGranted", hasAllFilesAccess());
        ret.put("overlayGranted", hasOverlayPermission());
        return ret;
    }

    @PluginMethod
    public void checkPermissions(PluginCall call) {
        call.resolve(buildPermissionStatus());
    }

    @PluginMethod
    public void requestAllStoragePermissions(PluginCall call) {
        boolean openAllFiles = call.getBoolean("openAllFilesSettings", true);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (getPermissionState("media") != PermissionState.GRANTED) {
                requestPermissionForAlias("media", call, "onStoragePermissionsResult");
                return;
            }
        } else if (getPermissionState("legacyStorage") != PermissionState.GRANTED) {
            requestPermissionForAlias("legacyStorage", call, "onStoragePermissionsResult");
            return;
        }

        if (openAllFiles && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && !Environment.isExternalStorageManager()) {
            openManageAllFilesSettings();
        }
        call.resolve(buildPermissionStatus());
    }

    @PermissionCallback
    private void onStoragePermissionsResult(PluginCall call) {
        boolean openAllFiles = call.getBoolean("openAllFilesSettings", true);
        if (openAllFiles && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && !Environment.isExternalStorageManager()) {
            openManageAllFilesSettings();
        }
        call.resolve(buildPermissionStatus());
    }

    private void openManageAllFilesSettings() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        Activity activity = getActivity();
        if (activity == null) return;
        try {
            Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
            intent.setData(Uri.parse("package:" + activity.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(intent);
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(fallback);
            } catch (Exception ignored) {
                // Ignore if OS blocks intent
            }
        }
    }

    @PluginMethod
    public void requestOverlayPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(getContext())) {
            Activity activity = getActivity();
            if (activity != null) {
                try {
                    Intent intent = new Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + activity.getPackageName())
                    );
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(intent);
                } catch (Exception ignored) {
                    // Ignore
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("overlayGranted", hasOverlayPermission());
        call.resolve(ret);
    }

    @PluginMethod
    public void requestHardwareAcceleration(PluginCall call) {
        boolean keepScreenOn = Boolean.TRUE.equals(call.getBoolean("keepScreenOn", false));
        Activity activity = getActivity();
        boolean windowHw = false;
        boolean webViewHw = false;
        boolean layerHw = false;
        boolean keepScreenApplied = false;

        if (activity != null) {
            final boolean[] flags = new boolean[4];
            activity.runOnUiThread(() -> {
                try {
                    activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);
                    flags[0] = (activity.getWindow().getAttributes().flags
                        & WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED) != 0;
                    if (keepScreenOn) {
                        activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        flags[3] = true;
                    } else {
                        activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    }
                    if (getBridge() != null && getBridge().getWebView() != null) {
                        WebView wv = getBridge().getWebView();
                        wv.setLayerType(View.LAYER_TYPE_HARDWARE, null);
                        flags[1] = wv.isHardwareAccelerated();
                        flags[2] = wv.getLayerType() == View.LAYER_TYPE_HARDWARE;
                    }
                } catch (Exception ignored) {
                    // Ignore
                }
            });
            windowHw = true;
            webViewHw = true;
            layerHw = true;
            keepScreenApplied = keepScreenOn;
        }

        JSArray decoders4K = new JSArray();
        String preferredDecoder = "";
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
                            if (preferredDecoder.isEmpty()) preferredDecoder = info.getName();
                            break;
                        }
                    }
                }
            }
        } catch (Exception ignored) {
            // Ignore codec query error
        }

        JSObject ret = new JSObject();
        ret.put("requested", true);
        ret.put("hardwareAccelerated", windowHw || webViewHw);
        ret.put("windowHardwareAccelerated", windowHw);
        ret.put("webViewHardwareAccelerated", webViewHw);
        ret.put("layerTypeHardware", layerHw);
        ret.put("keepScreenOnApplied", keepScreenApplied);
        ret.put("supports4kHardwareDecoding", supports4k);
        ret.put("decoders4K", decoders4K);
        ret.put("preferredDecoder", preferredDecoder);
        call.resolve(ret);
    }

    @PluginMethod
    public void scanInternalStorage(PluginCall call) {
        boolean includeVideos = Boolean.TRUE.equals(call.getBoolean("includeVideos", true));
        getBridge().execute(() -> {
            JSArray filesArr = new JSArray();
            Set<String> folderSet = new LinkedHashSet<>();
            Set<String> seenPaths = new HashSet<>();

            File root = Environment.getExternalStorageDirectory();
            String rootPrefix = root != null ? root.getAbsolutePath() : "/storage/emulated/0";
            if (!rootPrefix.endsWith("/")) rootPrefix += "/";

            if (root != null && root.exists() && root.canRead() && hasAllFilesAccess()) {
                walkDirectory(root, rootPrefix, includeVideos, filesArr, folderSet, seenPaths);
            }

            // Always supplement with MediaStore so songs, videos, images, and PDFs show up even before All-Files toggle
            scanMediaStore(includeVideos, rootPrefix, filesArr, folderSet, seenPaths);

            JSArray foldersArr = new JSArray();
            for (String f : folderSet) foldersArr.put(f);

            JSObject ret = new JSObject();
            ret.put("files", filesArr);
            ret.put("folders", foldersArr);
            ret.put("rootName", "Internal Storage");
            call.resolve(ret);
        });
    }

    private boolean shouldSkipDirectory(String name) {
        if (name == null || name.isEmpty() || name.startsWith(".")) return true;
        String lower = name.toLowerCase(Locale.US);
        return lower.equals("android") || lower.equals("cache") || lower.equals("thumbnails");
    }

    private boolean isSupportedMediaFile(String ext, boolean includeVideos) {
        if (AUDIO_EXTS.contains(ext) || PDF_EXTS.contains(ext) || IMAGE_EXTS.contains(ext) || SUB_LYRIC_EXTS.contains(ext)) {
            return true;
        }
        return includeVideos && VIDEO_EXTS.contains(ext);
    }

    private String getExtensionLower(String name) {
        int dot = name.lastIndexOf('.');
        if (dot <= 0 || dot >= name.length() - 1) return "";
        return name.substring(dot + 1).toLowerCase(Locale.US);
    }

    private String guessMimeType(String ext) {
        if (ext.equals("pdf")) return "application/pdf";
        String guessed = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        if (guessed != null && !guessed.isEmpty()) return guessed;
        if (AUDIO_EXTS.contains(ext)) return "audio/*";
        if (VIDEO_EXTS.contains(ext)) return "video/*";
        if (IMAGE_EXTS.contains(ext)) return "image/*";
        return "application/octet-stream";
    }

    private void addFileEntry(
        File file,
        String rootPrefix,
        String mimeOverride,
        JSArray filesArr,
        Set<String> folderSet,
        Set<String> seenPaths
    ) {
        String abs = file.getAbsolutePath();
        if (!seenPaths.add(abs)) return;
        String rel = abs.startsWith(rootPrefix) ? abs.substring(rootPrefix.length()) : file.getName();
        int slash = rel.lastIndexOf('/');
        String folderPath = slash > 0 ? rel.substring(0, slash) : "";
        if (!folderPath.isEmpty()) folderSet.add(folderPath);

        String ext = getExtensionLower(file.getName());
        JSObject obj = new JSObject();
        obj.put("name", file.getName());
        obj.put("relativePath", rel);
        obj.put("folderPath", folderPath);
        obj.put("size", file.length());
        obj.put("lastModified", file.lastModified());
        obj.put("mimeType", (mimeOverride != null && !mimeOverride.isEmpty()) ? mimeOverride : guessMimeType(ext));
        obj.put("absolutePath", abs);
        filesArr.put(obj);
    }

    private void walkDirectory(
        File dir,
        String rootPrefix,
        boolean includeVideos,
        JSArray filesArr,
        Set<String> folderSet,
        Set<String> seenPaths
    ) {
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File child : children) {
            if (child.isDirectory()) {
                if (!shouldSkipDirectory(child.getName())) {
                    walkDirectory(child, rootPrefix, includeVideos, filesArr, folderSet, seenPaths);
                }
            } else if (child.isFile() && !child.isHidden() && child.length() > 0) {
                String ext = getExtensionLower(child.getName());
                if (isSupportedMediaFile(ext, includeVideos)) {
                    addFileEntry(child, rootPrefix, null, filesArr, folderSet, seenPaths);
                }
            }
        }
    }

    private void scanMediaStore(
        boolean includeVideos,
        String rootPrefix,
        JSArray filesArr,
        Set<String> folderSet,
        Set<String> seenPaths
    ) {
        ContentResolver cr = getContext().getContentResolver();
        Uri[] collections = includeVideos
            ? new Uri[] {
                MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                MediaStore.Files.getContentUri("external")
            }
            : new Uri[] {
                MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                MediaStore.Files.getContentUri("external")
            };

        String[] projection = new String[] {
            MediaStore.MediaColumns.DATA,
            MediaStore.MediaColumns.MIME_TYPE
        };

        for (Uri uri : collections) {
            try (Cursor cursor = cr.query(uri, projection, null, null, null)) {
                if (cursor == null) continue;
                int dataCol = cursor.getColumnIndex(MediaStore.MediaColumns.DATA);
                int mimeCol = cursor.getColumnIndex(MediaStore.MediaColumns.MIME_TYPE);
                if (dataCol < 0) continue;
                while (cursor.moveToNext()) {
                    String path = cursor.getString(dataCol);
                    if (path == null || path.isEmpty()) continue;
                    if (path.contains("/Android/") || path.contains("/.")) continue;
                    File f = new File(path);
                    if (!f.exists() || !f.isFile() || f.length() <= 0) continue;
                    String ext = getExtensionLower(f.getName());
                    if (!isSupportedMediaFile(ext, includeVideos)) continue;
                    String mime = mimeCol >= 0 ? cursor.getString(mimeCol) : null;
                    addFileEntry(f, rootPrefix, mime, filesArr, folderSet, seenPaths);
                }
            } catch (Exception ignored) {
                // Continue with remaining collections
            }
        }
    }

    @PluginMethod
    public void getAudioMetadata(PluginCall call) {
        String absPath = call.getString("absolutePath");
        if (absPath == null || absPath.isEmpty()) {
            call.resolve(new JSObject());
            return;
        }
        getBridge().execute(() -> {
            JSObject ret = new JSObject();
            MediaMetadataRetriever mmr = new MediaMetadataRetriever();
            try {
                mmr.setDataSource(absPath);
                String title = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE);
                String artist = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST);
                String album = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM);
                String genre = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_GENRE);
                String yearStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_YEAR);
                String durStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);

                if (title != null && !title.trim().isEmpty()) ret.put("title", title.trim());
                if (artist != null && !artist.trim().isEmpty()) ret.put("artist", artist.trim());
                if (album != null && !album.trim().isEmpty()) ret.put("album", album.trim());
                if (genre != null && !genre.trim().isEmpty()) ret.put("genre", genre.trim());
                if (yearStr != null && !yearStr.trim().isEmpty()) {
                    try {
                        ret.put("year", Integer.parseInt(yearStr.trim().substring(0, Math.min(4, yearStr.trim().length()))));
                    } catch (Exception ignored) {}
                }
                if (durStr != null && !durStr.trim().isEmpty()) {
                    try {
                        ret.put("duration", Double.parseDouble(durStr.trim()) / 1000.0);
                    } catch (Exception ignored) {}
                }
                byte[] art = mmr.getEmbeddedPicture();
                if (art != null && art.length > 0) {
                    ret.put("artworkDataUrl", "data:image/jpeg;base64," + Base64.encodeToString(art, Base64.NO_WRAP));
                }
            } catch (Exception ignored) {
                // Return partial/empty metadata
            } finally {
                try { mmr.release(); } catch (Exception ignored) {}
            }
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void getVideoMetadata(PluginCall call) {
        String absPath = call.getString("absolutePath");
        boolean skipThumb = Boolean.TRUE.equals(call.getBoolean("skipThumbnail", false));
        if (absPath == null || absPath.isEmpty()) {
            call.resolve(new JSObject());
            return;
        }
        getBridge().execute(() -> {
            JSObject ret = new JSObject();
            MediaMetadataRetriever mmr = new MediaMetadataRetriever();
            try {
                mmr.setDataSource(absPath);
                String durStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                String wStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH);
                String hStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT);
                if (durStr != null) {
                    try { ret.put("duration", Double.parseDouble(durStr.trim()) / 1000.0); } catch (Exception ignored) {}
                }
                if (wStr != null) {
                    try { ret.put("videoWidth", Integer.parseInt(wStr.trim())); } catch (Exception ignored) {}
                }
                if (hStr != null) {
                    try { ret.put("videoHeight", Integer.parseInt(hStr.trim())); } catch (Exception ignored) {}
                }
                if (!skipThumb) {
                    Bitmap frame = mmr.getFrameAtTime(1_500_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                    if (frame == null) frame = mmr.getFrameAtTime(0L);
                    if (frame != null) {
                        ByteArrayOutputStream baos = new ByteArrayOutputStream();
                        frame.compress(Bitmap.CompressFormat.JPEG, 82, baos);
                        ret.put("thumbnailDataUrl", "data:image/jpeg;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP));
                        frame.recycle();
                    }
                }
            } catch (Exception ignored) {
                // Ignore unsupported container
            } finally {
                try { mmr.release(); } catch (Exception ignored) {}
            }
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void deleteFileAtPath(PluginCall call) {
        String absPath = call.getString("absolutePath");
        JSObject ret = new JSObject();
        boolean deleted = false;
        if (absPath != null && !absPath.isEmpty()) {
            File f = new File(absPath);
            if (f.exists()) deleted = f.delete();
        }
        ret.put("deleted", deleted);
        call.resolve(ret);
    }

    @PluginMethod
    public void renameFileAtPath(PluginCall call) {
        String absPath = call.getString("absolutePath");
        String newName = call.getString("newName");
        JSObject ret = new JSObject();
        boolean renamed = false;
        if (absPath != null && newName != null && !newName.trim().isEmpty()) {
            File src = new File(absPath);
            if (src.exists() && src.getParentFile() != null) {
                File dst = new File(src.getParentFile(), newName.trim());
                long origDate = src.lastModified();
                renamed = src.renameTo(dst);
                if (renamed && origDate > 0) dst.setLastModified(origDate);
            }
        }
        ret.put("renamed", renamed);
        call.resolve(ret);
    }

    @PluginMethod
    public void createFolderAtPath(PluginCall call) {
        String parentRel = call.getString("parentRelativePath", "");
        String folderName = call.getString("folderName", "");
        JSObject ret = new JSObject();
        boolean created = false;
        if (folderName != null && !folderName.trim().isEmpty()) {
            File root = Environment.getExternalStorageDirectory();
            File base = (parentRel == null || parentRel.isEmpty()) ? root : new File(root, parentRel);
            File target = new File(base, folderName.trim());
            created = target.exists() || target.mkdirs();
        }
        ret.put("created", created);
        call.resolve(ret);
    }

    @PluginMethod
    public void saveTextFileToDownloads(PluginCall call) {
        String fileName = call.getString("fileName", "symphony-backup.json");
        String content = call.getString("content", "");
        JSObject ret = new JSObject();
        try {
            File downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            if (!downloads.exists()) downloads.mkdirs();
            File out = new File(downloads, fileName);
            try (FileOutputStream fos = new FileOutputStream(out)) {
                fos.write(content.getBytes("UTF-8"));
            }
            ret.put("saved", true);
            ret.put("location", out.getAbsolutePath());
        } catch (Exception e) {
            ret.put("saved", false);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void openVideoExternal(PluginCall call) {
        String absPath = call.getString("absolutePath");
        JSObject ret = new JSObject();
        boolean opened = false;
        if (absPath != null && !absPath.isEmpty()) {
            try {
                File f = new File(absPath);
                if (f.exists()) {
                    Uri uri = FileProvider.getUriForFile(
                        getContext(),
                        getContext().getPackageName() + ".fileprovider",
                        f
                    );
                    Intent intent = new Intent(Intent.ACTION_VIEW);
                    String ext = getExtensionLower(f.getName());
                    intent.setDataAndType(uri, VIDEO_EXTS.contains(ext) ? "video/*" : "*/*");
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(Intent.createChooser(intent, "Open with Video Player").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    opened = true;
                }
            } catch (Exception ignored) {
                opened = false;
            }
        }
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void beginNativeFileWrite(PluginCall call) {
        try {
            String sid = UUID.randomUUID().toString();
            File tmp = File.createTempFile("sym_write_", ".tmp", getContext().getCacheDir());
            writeSessions.put(sid, tmp);
            JSObject ret = new JSObject();
            ret.put("sessionId", sid);
            call.resolve(ret);
        } catch (Exception e) {
            call.resolve(new JSObject());
        }
    }

    @PluginMethod
    public void appendNativeFileChunk(PluginCall call) {
        String sid = call.getString("sessionId");
        String b64 = call.getString("base64Chunk");
        JSObject ret = new JSObject();
        File tmp = sid != null ? writeSessions.get(sid) : null;
        if (tmp == null || b64 == null) {
            ret.put("ok", false);
            call.resolve(ret);
            return;
        }
        try (FileOutputStream fos = new FileOutputStream(tmp, true)) {
            byte[] decoded = Base64.decode(b64, Base64.DEFAULT);
            fos.write(decoded);
            ret.put("ok", true);
        } catch (Exception e) {
            ret.put("ok", false);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void commitNativeFileWritePreservingDate(PluginCall call) {
        String sid = call.getString("sessionId");
        String absPath = call.getString("absolutePath");
        long preserveMs = call.getLong("preserveLastModifiedMs", 0L);
        JSObject ret = new JSObject();
        File tmp = sid != null ? writeSessions.remove(sid) : null;
        if (tmp == null || absPath == null || absPath.isEmpty()) {
            ret.put("written", false);
            call.resolve(ret);
            return;
        }
        File target = new File(absPath);
        long fallbackDate = target.exists() ? target.lastModified() : 0L;
        long targetDate = preserveMs > 0 ? preserveMs : fallbackDate;
        try {
            try (FileInputStream fis = new FileInputStream(tmp);
                 FileOutputStream fos = new FileOutputStream(target, false)) {
                byte[] buf = new byte[32768];
                int n;
                while ((n = fis.read(buf)) > 0) fos.write(buf, 0, n);
            }
            if (targetDate > 0) target.setLastModified(targetDate);
            tmp.delete();
            ret.put("written", true);
            ret.put("size", target.length());
            ret.put("lastModified", target.lastModified());
        } catch (Exception e) {
            ret.put("written", false);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void cancelNativeFileWrite(PluginCall call) {
        String sid = call.getString("sessionId");
        if (sid != null) {
            File tmp = writeSessions.remove(sid);
            if (tmp != null && tmp.exists()) tmp.delete();
        }
        call.resolve();
    }
}
