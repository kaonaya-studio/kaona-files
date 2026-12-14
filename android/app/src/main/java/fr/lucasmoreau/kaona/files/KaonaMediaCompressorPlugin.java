package fr.lucasmoreau.kaona.files;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.MimeTypeMap;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.OptIn;
import androidx.core.content.FileProvider;
import androidx.exifinterface.media.ExifInterface;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.Metadata;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.effect.Presentation;
import androidx.media3.muxer.BufferInfo;
import androidx.media3.muxer.Muxer;
import androidx.media3.muxer.MuxerException;
import androidx.media3.transformer.AudioEncoderSettings;
import androidx.media3.transformer.Composition;
import androidx.media3.transformer.DefaultMuxer;
import androidx.media3.transformer.DefaultEncoderFactory;
import androidx.media3.transformer.EditedMediaItem;
import androidx.media3.transformer.Effects;
import androidx.media3.transformer.EncoderUtil;
import androidx.media3.transformer.ExportException;
import androidx.media3.transformer.ExportResult;
import androidx.media3.transformer.ProgressHolder;
import androidx.media3.transformer.Transformer;
import androidx.media3.transformer.VideoEncoderSettings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.collect.ImmutableList;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;

/**
 * Android side of the Compress tab, the same contract as the iOS KaonaMediaCompressor plugin
 * (src/utils/mediaCompressor.ts):
 *
 *  - images: decoded and scaled with BitmapFactory, re-encoded to JPEG or WebP;
 *  - video: Media3 Transformer (MediaCodec hardware encoders), H.264 or HEVC, scaled down;
 *  - audio: Media3 Transformer to AAC in an .m4a file;
 *  - photo privacy: removes the position (or every metadata field) without re-encoding, then
 *    re-reads the copy and refuses it if any position is still found.
 *
 * Every file it touches lives in cache/kaona-media-compressor (copies of what the user picked, and
 * the outputs); paths coming back from JS are checked against that folder.
 */
@OptIn(markerClass = UnstableApi.class)
@CapacitorPlugin(name = "KaonaMediaCompressor")
public class KaonaMediaCompressorPlugin extends Plugin {

    private static final long MAX_PICK_BYTES = 4L * 1024 * 1024 * 1024;
    private static final int MAX_BASE64_BYTES = 200 * 1024 * 1024;

    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());

    @Override
    public void load() {
        deleteTree(cacheRoot());
    }

    private File cacheRoot() {
        File dir = new File(getContext().getCacheDir(), "kaona-media-compressor");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        return dir;
    }

    private File subDir(String name) {
        File dir = new File(cacheRoot(), name);
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        return dir;
    }

    private boolean confined(File f) {
        try {
            String root = cacheRoot().getCanonicalPath();
            String p = f.getCanonicalPath();
            return p.startsWith(root + File.separator);
        } catch (IOException e) {
            return false;
        }
    }

    private void progress(String id, int pct) {
        JSObject data = new JSObject();
        data.put("id", id);
        data.put("progress", pct);
        notifyListeners("compressionProgress", data);
    }

    // MARK: - Pickers

    @PluginMethod
    public void pickPhotosAndVideos(PluginCall call) {
        boolean multiple = Boolean.TRUE.equals(call.getBoolean("allowMultiple", true));
        String filter = call.getString("mediaFilter", "all");
        Intent intent;
        if (ActivityResultContracts.PickVisualMedia.isPhotoPickerAvailable(getContext())) {
            intent = new Intent(MediaStore.ACTION_PICK_IMAGES);
            if ("images".equals(filter)) intent.setType("image/*");
            else if ("videos".equals(filter)) intent.setType("video/*");
            if (multiple) intent.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, 50);
        } else {
            intent = openDocumentIntent(multiple, "images".equals(filter)
                ? new String[] { "image/*" }
                : "videos".equals(filter) ? new String[] { "video/*" } : new String[] { "image/*", "video/*" });
        }
        startActivityForResult(call, intent, "onPicked");
    }

    @PluginMethod
    public void pickFiles(PluginCall call) {
        boolean multiple = Boolean.TRUE.equals(call.getBoolean("allowMultiple", true));
        String filter = call.getString("mediaFilter", "all");
        String[] types = "images".equals(filter)
            ? new String[] { "image/*" }
            : "audio".equals(filter) ? new String[] { "audio/*" } : new String[] { "image/*", "video/*", "audio/*" };
        startActivityForResult(call, openDocumentIntent(multiple, types), "onPicked");
    }

    private static Intent openDocumentIntent(boolean multiple, String[] mimeTypes) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes);
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
        return intent;
    }

    @ActivityCallback
    private void onPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            resolveCanceled(call);
            return;
        }
        final List<Uri> uris = new ArrayList<>();
        ClipData clip = data.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) uris.add(clip.getItemAt(i).getUri());
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }
        if (uris.isEmpty()) {
            resolveCanceled(call);
            return;
        }
        work.execute(() -> {
            JSArray items = new JSArray();
            File inDir = subDir("in");
            for (Uri uri : uris) {
                try {
                    String name = displayName(uri);
                    String mime = getContext().getContentResolver().getType(uri);
                    String kind = kindOf(mime, name);
                    if (kind == null) continue;
                    String id = "media_" + UUID.randomUUID().toString().substring(0, 8);
                    File dest = new File(inDir, id + "_" + safeFileName(name));
                    copyUri(uri, dest);
                    items.put(inspect(id, dest, kind, name));
                } catch (Exception ignored) {
                    // A file that cannot be copied is left out, as on iOS
                }
            }
            JSObject ret = new JSObject();
            ret.put("canceled", items.length() == 0);
            ret.put("items", items);
            call.resolve(ret);
        });
    }

    private static void resolveCanceled(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("canceled", true);
        ret.put("items", new JSArray());
        call.resolve(ret);
    }

    private String displayName(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) return c.getString(0);
        } catch (Exception ignored) {
        }
        String last = uri.getLastPathSegment();
        return last != null && !last.isEmpty() ? last : "media";
    }

    static String safeFileName(String name) {
        String cleaned = name.replaceAll("[/\\\\:?%*|\"<>\\p{Cntrl}]", " ").trim();
        while (cleaned.startsWith(".")) cleaned = cleaned.substring(1);
        if (cleaned.length() > 120) cleaned = cleaned.substring(cleaned.length() - 120);
        return cleaned.isEmpty() ? "media" : cleaned;
    }

    private static String extOf(String name) {
        int dot = name.lastIndexOf('.');
        return dot > 0 ? name.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
    }

    static String kindOf(String mime, String name) {
        if (mime != null) {
            if (mime.startsWith("image/")) return "image";
            if (mime.startsWith("video/")) return "video";
            if (mime.startsWith("audio/")) return "audio";
        }
        String ext = extOf(name);
        switch (ext) {
            case "jpg": case "jpeg": case "png": case "webp": case "heic": case "heif": case "bmp": case "gif":
                return "image";
            case "mp4": case "mov": case "m4v": case "3gp": case "webm": case "mkv":
                return "video";
            case "mp3": case "m4a": case "aac": case "wav": case "flac": case "ogg": case "opus": case "amr":
                return "audio";
            default:
                return null;
        }
    }

    private void copyUri(Uri uri, File dest) throws IOException {
        try (InputStream in = getContext().getContentResolver().openInputStream(uri); OutputStream out = new FileOutputStream(dest)) {
            if (in == null) throw new IOException("Lecture impossible.");
            byte[] buf = new byte[64 * 1024];
            long total = 0;
            int n;
            while ((n = in.read(buf)) != -1) {
                total += n;
                if (total > MAX_PICK_BYTES) throw new IOException("Fichier trop volumineux.");
                out.write(buf, 0, n);
            }
        } catch (IOException e) {
            //noinspection ResultOfMethodCallIgnored
            dest.delete();
            throw e;
        }
    }

    // MARK: - Inspection

    private JSObject inspect(String id, File file, String kind, String displayName) {
        JSObject o = new JSObject();
        o.put("id", id);
        o.put("fileName", displayName);
        o.put("kind", kind);
        o.put("localPath", file.getAbsolutePath());
        o.put("originalBytes", file.length());
        int width = 0;
        int height = 0;
        String thumb = "";
        if ("image".equals(kind)) {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(file.getAbsolutePath(), bounds);
            int rotation = exifRotation(file);
            boolean swap = rotation == 90 || rotation == 270;
            width = swap ? bounds.outHeight : bounds.outWidth;
            height = swap ? bounds.outWidth : bounds.outHeight;
            Bitmap bmp = decodeScaled(file, 240, rotation);
            if (bmp != null) {
                thumb = toJpegDataUrl(bmp, 72);
                bmp.recycle();
            }
        } else {
            MediaMetadataRetriever r = new MediaMetadataRetriever();
            try {
                r.setDataSource(file.getAbsolutePath());
                String dur = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                if (dur != null) o.put("durationSec", Math.round(Long.parseLong(dur) / 100.0) / 10.0);
                if ("video".equals(kind)) {
                    int w = parseInt(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH));
                    int h = parseInt(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT));
                    int rot = parseInt(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION));
                    boolean swap = rot == 90 || rot == 270;
                    width = swap ? h : w;
                    height = swap ? w : h;
                    Bitmap frame = r.getFrameAtTime(500_000, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                    if (frame != null) {
                        Bitmap small = scaleToLongest(frame, 240);
                        thumb = toJpegDataUrl(small, 72);
                        if (small != frame) small.recycle();
                        frame.recycle();
                    }
                }
            } catch (Exception ignored) {
            } finally {
                try {
                    r.release();
                } catch (Exception ignored) {
                }
            }
        }
        o.put("width", width);
        o.put("height", height);
        o.put("thumbnailDataUrl", thumb);
        return o;
    }

    private static int parseInt(String s) {
        try {
            return s == null ? 0 : Integer.parseInt(s.trim());
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private static int exifRotation(File f) {
        try {
            return new ExifInterface(f.getAbsolutePath()).getRotationDegrees();
        } catch (Exception e) {
            return 0;
        }
    }

    /** Decodes with a power-of-two sample size, then scales exactly to the longest edge, upright. */
    private static Bitmap decodeScaled(File file, int targetLongest, int rotation) {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(file.getAbsolutePath(), bounds);
        int longest = Math.max(bounds.outWidth, bounds.outHeight);
        if (longest <= 0) return null;
        int target = targetLongest > 0 ? Math.min(targetLongest, longest) : longest;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = 1;
        while (longest / (opts.inSampleSize * 2) >= target) opts.inSampleSize *= 2;
        Bitmap decoded = BitmapFactory.decodeFile(file.getAbsolutePath(), opts);
        if (decoded == null) return null;
        float scale = (float) target / Math.max(decoded.getWidth(), decoded.getHeight());
        Matrix m = new Matrix();
        if (scale < 1f) m.postScale(scale, scale);
        if (rotation != 0) m.postRotate(rotation);
        if (m.isIdentity()) return decoded;
        Bitmap out = Bitmap.createBitmap(decoded, 0, 0, decoded.getWidth(), decoded.getHeight(), m, true);
        if (out != decoded) decoded.recycle();
        return out;
    }

    private static Bitmap scaleToLongest(Bitmap src, int longest) {
        int l = Math.max(src.getWidth(), src.getHeight());
        if (l <= longest) return src;
        float s = (float) longest / l;
        return Bitmap.createScaledBitmap(src, Math.max(1, Math.round(src.getWidth() * s)), Math.max(1, Math.round(src.getHeight() * s)), true);
    }

    private static String toJpegDataUrl(Bitmap bmp, int quality) {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, quality, bos);
        return "data:image/jpeg;base64," + Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
    }

    // MARK: - Compression

    @PluginMethod
    public void compressMedia(PluginCall call) {
        String localPath = call.getString("localPath");
        if (localPath == null || localPath.isEmpty()) {
            call.reject("Missing localPath parameter.");
            return;
        }
        File in = new File(localPath);
        if (!confined(in)) {
            call.reject("Security violation: path is outside media cache.");
            return;
        }
        if (!in.isFile()) {
            call.reject("Source media file not found.");
            return;
        }
        String id = call.getString("id", UUID.randomUUID().toString());
        String kind = call.getString("kind", "image");
        if ("video".equals(kind)) {
            compressVideo(call, id, in);
        } else if ("audio".equals(kind)) {
            compressAudio(call, id, in);
        } else {
            work.execute(() -> compressImage(call, id, in));
        }
    }

    private void compressImage(PluginCall call, String id, File in) {
        try {
            progress(id, 15);
            double q = call.getDouble("imageQuality", 0.72);
            int quality = (int) Math.round(Math.max(0.15, Math.min(0.95, q)) * 100);
            int maxDim = call.getInt("imageMaxDimension", 1920);
            String format = call.getString("imageFormat", "jpeg");
            boolean stripExif = Boolean.TRUE.equals(call.getBoolean("stripExif", true));
            int rotation = exifRotation(in);
            Bitmap bmp = decodeScaled(in, maxDim, rotation);
            if (bmp == null) throw new IOException("Unable to decode image.");
            progress(id, 60);
            boolean webp = "webp".equals(format);
            String ext = webp ? "webp" : "jpg";
            File out = new File(subDir("out"), baseName(in) + "_kaona." + ext);
            Bitmap.CompressFormat cf;
            if (webp) {
                cf = Build.VERSION.SDK_INT >= 30 ? Bitmap.CompressFormat.WEBP_LOSSY : legacyWebp();
            } else {
                cf = Bitmap.CompressFormat.JPEG;
            }
            try (OutputStream os = new FileOutputStream(out)) {
                if (!bmp.compress(cf, quality, os)) throw new IOException("Image compression failed.");
            }
            int w = bmp.getWidth();
            int h = bmp.getHeight();
            Bitmap thumbBmp = scaleToLongest(bmp, 320);
            String thumb = toJpegDataUrl(thumbBmp, 72);
            if (thumbBmp != bmp) thumbBmp.recycle();
            bmp.recycle();
            if (!stripExif && !webp) copyDescriptiveExif(in, out);
            progress(id, 100);
            JSObject ret = new JSObject();
            ret.put("outputPath", out.getAbsolutePath());
            ret.put("outputFileName", out.getName());
            ret.put("mimeType", webp ? "image/webp" : "image/jpeg");
            ret.put("compressedBytes", out.length());
            ret.put("width", w);
            ret.put("height", h);
            ret.put("thumbnailDataUrl", thumb);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "Image compression failed." : e.getMessage());
        }
    }

    @SuppressWarnings("deprecation")
    private static Bitmap.CompressFormat legacyWebp() {
        return Bitmap.CompressFormat.WEBP;
    }

    /** "Keep metadata": the descriptive EXIF fields follow the photo (the pixels are already upright). */
    private static void copyDescriptiveExif(File src, File dst) {
        try {
            ExifInterface a = new ExifInterface(src.getAbsolutePath());
            ExifInterface b = new ExifInterface(dst.getAbsolutePath());
            List<String> tags = new ArrayList<>();
            Collections.addAll(tags, GPS_TAGS);
            Collections.addAll(tags,
                ExifInterface.TAG_MAKE, ExifInterface.TAG_MODEL, ExifInterface.TAG_DATETIME,
                ExifInterface.TAG_DATETIME_ORIGINAL, ExifInterface.TAG_DATETIME_DIGITIZED,
                ExifInterface.TAG_OFFSET_TIME_ORIGINAL, ExifInterface.TAG_EXPOSURE_TIME, ExifInterface.TAG_F_NUMBER,
                ExifInterface.TAG_PHOTOGRAPHIC_SENSITIVITY, ExifInterface.TAG_FOCAL_LENGTH, ExifInterface.TAG_FLASH,
                ExifInterface.TAG_WHITE_BALANCE, ExifInterface.TAG_ARTIST, ExifInterface.TAG_COPYRIGHT,
                ExifInterface.TAG_IMAGE_DESCRIPTION, ExifInterface.TAG_LENS_MAKE, ExifInterface.TAG_LENS_MODEL);
            for (String t : tags) {
                String v = a.getAttribute(t);
                if (v != null) b.setAttribute(t, v);
            }
            b.setAttribute(ExifInterface.TAG_ORIENTATION, String.valueOf(ExifInterface.ORIENTATION_NORMAL));
            b.saveAttributes();
        } catch (Exception ignored) {
            // The compressed photo stays valid without them
        }
    }

    private static String baseName(File f) {
        String n = f.getName();
        int dot = n.lastIndexOf('.');
        return dot > 0 ? n.substring(0, dot) : n;
    }

    private void compressVideo(PluginCall call, String id, File in) {
        String preset = call.getString("videoPreset", "balanced");
        boolean stripLocation = Boolean.TRUE.equals(call.getBoolean("stripExif", true));
        boolean preferHevc = Boolean.TRUE.equals(call.getBoolean("preferHevc", false));
        int shortSide;
        int bitrate;
        switch (preset == null ? "balanced" : preset) {
            case "compact":
            case "whatsapp":
                shortSide = 540;
                bitrate = 1_500_000;
                break;
            case "high":
                shortSide = 1080;
                bitrate = 8_000_000;
                break;
            default:
                shortSide = 720;
                bitrate = 3_500_000;
                break;
        }
        int[] dims = videoDisplaySize(in);
        String mime = preferHevc && !EncoderUtil.getSupportedEncoders(MimeTypes.VIDEO_H265).isEmpty()
            ? MimeTypes.VIDEO_H265
            : MimeTypes.VIDEO_H264;
        if (MimeTypes.VIDEO_H265.equals(mime)) bitrate = (int) (bitrate * 0.7);
        final int videoBitrate = bitrate;

        List<androidx.media3.common.Effect> videoEffects = new ArrayList<>();
        if (dims[0] > 0 && dims[1] > 0 && Math.min(dims[0], dims[1]) > shortSide) {
            float scale = (float) shortSide / Math.min(dims[0], dims[1]);
            int tw = even(Math.round(dims[0] * scale));
            int th = even(Math.round(dims[1] * scale));
            videoEffects.add(Presentation.createForWidthAndHeight(tw, th, Presentation.LAYOUT_SCALE_TO_FIT));
        }
        EditedMediaItem item = new EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(in)))
            .setEffects(new Effects(Collections.emptyList(), videoEffects))
            .build();
        File out = new File(subDir("out"), baseName(in) + "_kaona.mp4");
        //noinspection ResultOfMethodCallIgnored
        out.delete();

        main.post(() -> {
            DefaultEncoderFactory encoders = new DefaultEncoderFactory.Builder(getContext())
                .setRequestedVideoEncoderSettings(new VideoEncoderSettings.Builder().setBitrate(videoBitrate).build())
                .setEnableFallback(true)
                .build();
            runTransformer(call, id, item, out, new Transformer.Builder(getContext())
                .setEncoderFactory(encoders)
                .setVideoMimeType(mime)
                .setAudioMimeType(MimeTypes.AUDIO_AAC), "video/mp4", stripLocation);
        });
    }

    private void compressAudio(PluginCall call, String id, File in) {
        String preset = call.getString("audioPreset", "balanced");
        int bitrate = "compact".equals(preset) ? 64_000 : "high".equals(preset) ? 192_000 : 128_000;
        // The sound of a filmed video carries the film's position too
        boolean stripLocation = Boolean.TRUE.equals(call.getBoolean("stripExif", true));
        EditedMediaItem item = new EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(in)))
            .setRemoveVideo(true)
            .build();
        File out = new File(subDir("out"), baseName(in) + "_kaona.m4a");
        //noinspection ResultOfMethodCallIgnored
        out.delete();
        main.post(() -> {
            DefaultEncoderFactory encoders = new DefaultEncoderFactory.Builder(getContext())
                .setRequestedAudioEncoderSettings(new AudioEncoderSettings.Builder().setBitrate(bitrate).build())
                .setEnableFallback(true)
                .build();
            runTransformer(call, id, item, out, new Transformer.Builder(getContext())
                .setEncoderFactory(encoders)
                .setAudioMimeType(MimeTypes.AUDIO_AAC), "audio/mp4", stripLocation);
        });
    }

    /**
     * Runs on the main looper, as Transformer requires; progress is polled every 200 ms.
     * With stripLocation (the "No GPS/EXIF" setting), the muxer never writes the source's position
     * and the file produced is re-read: a position still found means it is deleted and refused.
     */
    private void runTransformer(PluginCall call, String id, EditedMediaItem item, File out, Transformer.Builder builder, String mimeType, boolean stripLocation) {
        final Transformer[] holder = new Transformer[1];
        final Runnable[] poll = new Runnable[1];
        if (stripLocation) builder.setMuxerFactory(new NoMetadataMuxerFactory());
        Transformer transformer = builder
            .addListener(new Transformer.Listener() {
                @Override
                public void onCompleted(Composition composition, ExportResult exportResult) {
                    main.removeCallbacks(poll[0]);
                    work.execute(() -> {
                        if (stripLocation) {
                            String left = mediaLocationLeft(out);
                            if (left != null) {
                                //noinspection ResultOfMethodCallIgnored
                                out.delete();
                                boolean video = "video/mp4".equals(mimeType);
                                call.reject(left.isEmpty()
                                    ? (video ? "Impossible de vérifier la position de cette vidéo : elle n'a pas été enregistrée."
                                             : "Impossible de vérifier la position de ce fichier : il n'a pas été enregistré.")
                                    : (video ? "Une position reste dans cette vidéo : elle n'a pas été enregistrée."
                                             : "Une position reste dans ce fichier : il n'a pas été enregistré."),
                                    "LOCATION_LEFT");
                                return;
                            }
                        }
                        int[] dims = "video/mp4".equals(mimeType) ? videoDisplaySize(out) : new int[] { 0, 0 };
                        progress(id, 100);
                        JSObject ret = new JSObject();
                        ret.put("outputPath", out.getAbsolutePath());
                        ret.put("outputFileName", out.getName());
                        ret.put("mimeType", mimeType);
                        ret.put("compressedBytes", out.length());
                        ret.put("width", dims[0]);
                        ret.put("height", dims[1]);
                        call.resolve(ret);
                    });
                }

                @Override
                public void onError(Composition composition, ExportResult exportResult, ExportException exportException) {
                    main.removeCallbacks(poll[0]);
                    //noinspection ResultOfMethodCallIgnored
                    out.delete();
                    String msg = exportException.getMessage();
                    call.reject(msg == null ? "Hardware compression failed." : msg);
                }
            })
            .build();
        holder[0] = transformer;
        ProgressHolder ph = new ProgressHolder();
        poll[0] = new Runnable() {
            @Override
            public void run() {
                if (holder[0].getProgress(ph) == Transformer.PROGRESS_STATE_AVAILABLE) {
                    progress(id, Math.max(2, Math.min(99, ph.progress)));
                }
                main.postDelayed(this, 200);
            }
        };
        progress(id, 2);
        transformer.start(item, out.getAbsolutePath());
        main.postDelayed(poll[0], 200);
    }

    /**
     * The position written in a video or audio file, as Android reads it (the ©xyz atom).
     * Returns null when there is none, "" when the file cannot be read (refused as well).
     */
    private static String mediaLocationLeft(File f) {
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(f.getAbsolutePath());
            String loc = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_LOCATION);
            return loc == null || loc.trim().isEmpty() ? null : loc;
        } catch (Exception e) {
            return "";
        } finally {
            try {
                r.release();
            } catch (Exception ignored) {
            }
        }
    }

    /**
     * Media3's default muxer (DefaultMuxer, Android's MediaMuxer) with every metadata entry dropped.
     * In Media3 1.8.0 the only entry it writes is the position (Mp4LocationData → MediaMuxer.setLocation);
     * the rotation travels with the track format, so the video still plays upright.
     */
    private static final class NoMetadataMuxerFactory implements Muxer.Factory {
        private final Muxer.Factory inner = new DefaultMuxer.Factory();

        @Override
        public Muxer create(String path) throws MuxerException {
            final Muxer muxer = inner.create(path);
            return new Muxer() {
                @Override
                public int addTrack(Format format) throws MuxerException {
                    return muxer.addTrack(format);
                }

                @Override
                public void writeSampleData(int trackId, ByteBuffer data, BufferInfo bufferInfo) throws MuxerException {
                    muxer.writeSampleData(trackId, data, bufferInfo);
                }

                @Override
                public void addMetadataEntry(Metadata.Entry entry) {
                    // Dropped: no position (nor any other source metadata) in the file produced
                }

                @Override
                public void close() throws MuxerException {
                    muxer.close();
                }
            };
        }

        @Override
        public ImmutableList<String> getSupportedSampleMimeTypes(int trackType) {
            return inner.getSupportedSampleMimeTypes(trackType);
        }

        @Override
        public boolean supportsWritingNegativeTimestampsInEditList() {
            return inner.supportsWritingNegativeTimestampsInEditList();
        }
    }

    private static int even(int v) {
        return Math.max(2, v - (v % 2));
    }

    /** Width and height as displayed (rotation applied). */
    private static int[] videoDisplaySize(File f) {
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(f.getAbsolutePath());
            int w = parseInt(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH));
            int h = parseInt(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT));
            int rot = parseInt(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION));
            return rot == 90 || rot == 270 ? new int[] { h, w } : new int[] { w, h };
        } catch (Exception e) {
            return new int[] { 0, 0 };
        } finally {
            try {
                r.release();
            } catch (Exception ignored) {
            }
        }
    }

    // MARK: - Photo privacy (position / all metadata), without re-encoding

    /**
     * Every GPS tag androidx.exifinterface 1.4.x knows, written out: these are compile-time
     * constants, so reading them by reflection finds nothing once R8 has stripped the fields.
     */
    private static final String[] GPS_TAGS = {
        ExifInterface.TAG_GPS_VERSION_ID, ExifInterface.TAG_GPS_LATITUDE_REF, ExifInterface.TAG_GPS_LATITUDE,
        ExifInterface.TAG_GPS_LONGITUDE_REF, ExifInterface.TAG_GPS_LONGITUDE, ExifInterface.TAG_GPS_ALTITUDE_REF,
        ExifInterface.TAG_GPS_ALTITUDE, ExifInterface.TAG_GPS_TIMESTAMP, ExifInterface.TAG_GPS_SATELLITES,
        ExifInterface.TAG_GPS_STATUS, ExifInterface.TAG_GPS_MEASURE_MODE, ExifInterface.TAG_GPS_DOP,
        ExifInterface.TAG_GPS_SPEED_REF, ExifInterface.TAG_GPS_SPEED, ExifInterface.TAG_GPS_TRACK_REF,
        ExifInterface.TAG_GPS_TRACK, ExifInterface.TAG_GPS_IMG_DIRECTION_REF, ExifInterface.TAG_GPS_IMG_DIRECTION,
        ExifInterface.TAG_GPS_MAP_DATUM, ExifInterface.TAG_GPS_DEST_LATITUDE_REF, ExifInterface.TAG_GPS_DEST_LATITUDE,
        ExifInterface.TAG_GPS_DEST_LONGITUDE_REF, ExifInterface.TAG_GPS_DEST_LONGITUDE,
        ExifInterface.TAG_GPS_DEST_BEARING_REF, ExifInterface.TAG_GPS_DEST_BEARING,
        ExifInterface.TAG_GPS_DEST_DISTANCE_REF, ExifInterface.TAG_GPS_DEST_DISTANCE,
        ExifInterface.TAG_GPS_PROCESSING_METHOD, ExifInterface.TAG_GPS_AREA_INFORMATION,
        ExifInterface.TAG_GPS_DATESTAMP, ExifInterface.TAG_GPS_DIFFERENTIAL, ExifInterface.TAG_GPS_H_POSITIONING_ERROR,
    };

    /**
     * Everything that says who, when or with what (the position is GPS_TAGS). The orientation and the
     * technical description of the image (size, colour space, resolution) stay.
     */
    private static final String[] PERSONAL_TAGS = {
        ExifInterface.TAG_MAKE, ExifInterface.TAG_MODEL, ExifInterface.TAG_SOFTWARE, ExifInterface.TAG_ARTIST,
        ExifInterface.TAG_COPYRIGHT, ExifInterface.TAG_IMAGE_DESCRIPTION, ExifInterface.TAG_USER_COMMENT,
        ExifInterface.TAG_MAKER_NOTE, ExifInterface.TAG_DATETIME, ExifInterface.TAG_DATETIME_ORIGINAL,
        ExifInterface.TAG_DATETIME_DIGITIZED, ExifInterface.TAG_OFFSET_TIME, ExifInterface.TAG_OFFSET_TIME_ORIGINAL,
        ExifInterface.TAG_OFFSET_TIME_DIGITIZED, ExifInterface.TAG_SUBSEC_TIME, ExifInterface.TAG_SUBSEC_TIME_ORIGINAL,
        ExifInterface.TAG_SUBSEC_TIME_DIGITIZED, ExifInterface.TAG_CAMERA_OWNER_NAME, ExifInterface.TAG_BODY_SERIAL_NUMBER,
        ExifInterface.TAG_LENS_MAKE, ExifInterface.TAG_LENS_MODEL, ExifInterface.TAG_LENS_SERIAL_NUMBER,
        ExifInterface.TAG_LENS_SPECIFICATION, ExifInterface.TAG_IMAGE_UNIQUE_ID, ExifInterface.TAG_EXPOSURE_TIME,
        ExifInterface.TAG_F_NUMBER, ExifInterface.TAG_PHOTOGRAPHIC_SENSITIVITY, ExifInterface.TAG_FOCAL_LENGTH,
        ExifInterface.TAG_FOCAL_LENGTH_IN_35MM_FILM, ExifInterface.TAG_FLASH, ExifInterface.TAG_WHITE_BALANCE,
        ExifInterface.TAG_EXPOSURE_PROGRAM, ExifInterface.TAG_EXPOSURE_MODE, ExifInterface.TAG_EXPOSURE_BIAS_VALUE,
        ExifInterface.TAG_METERING_MODE, ExifInterface.TAG_SCENE_CAPTURE_TYPE, ExifInterface.TAG_APERTURE_VALUE,
        ExifInterface.TAG_SHUTTER_SPEED_VALUE, ExifInterface.TAG_BRIGHTNESS_VALUE, ExifInterface.TAG_SUBJECT_AREA,
        ExifInterface.TAG_SUBJECT_DISTANCE, ExifInterface.TAG_DIGITAL_ZOOM_RATIO, ExifInterface.TAG_XMP,
    };

    /**
     * Text that only appears where a position is written in a photo (XMP/IPTC property names; the
     * EXIF GPS block is checked tag by tag). "exif:GPS" covers every XMP GPS property (altitude,
     * destination, GPS date...). No video atom here: only JPEG, PNG and WebP come this way, and a
     * 4-byte name such as ©xyz can turn up by chance inside compressed image data.
     */
    private static final String[] LOCATION_MARKERS = {
        "GPSLatitude", "GPSLongitude", "GpsLatitude", "GpsLongitude", "GPSPosition", "exif:GPS", "photoshop:City",
        "photoshop:State", "photoshop:Country", "Iptc4xmpCore:Location", "Iptc4xmpCore:CountryCode",
        "LocationCreated", "LocationShown",
    };

    @PluginMethod
    public void stripPhotoMetadata(PluginCall call) {
        String localPath = call.getString("localPath");
        String mode = call.getString("mode", "location");
        if (localPath == null) {
            call.reject("Missing localPath parameter.", "BAD_INPUT");
            return;
        }
        File in = new File(localPath);
        if (!confined(in) || !in.isFile()) {
            call.reject("Security violation: path is outside media cache.", "BAD_INPUT");
            return;
        }
        work.execute(() -> {
            File out = null;
            try {
                String ext = extOf(in.getName());
                if (!ext.equals("jpg") && !ext.equals("jpeg") && !ext.equals("png") && !ext.equals("webp")) {
                    throw new MetaRefused("Format non pris en charge ici (JPEG, PNG et WebP).", "UNSUPPORTED");
                }
                boolean all = "all".equals(mode);
                byte[] original = readAll(in);
                boolean hadLocation = hasLocation(in, original);
                String suffix = all ? " (sans métadonnées)" : " (sans position)";
                String outName = stripInputPrefix(baseName(in)) + suffix + "." + ext;
                out = new File(subDir("out"), UUID.randomUUID().toString().substring(0, 8) + "_" + safeFileName(outName));
                try (OutputStream os = new FileOutputStream(out)) {
                    os.write(original);
                }
                ExifInterface exif = new ExifInterface(out.getAbsolutePath());
                for (String t : GPS_TAGS) exif.setAttribute(t, null);
                if (all) {
                    for (String t : PERSONAL_TAGS) exif.setAttribute(t, null);
                } else {
                    String xmp = exif.getAttribute(ExifInterface.TAG_XMP);
                    if (xmp != null && containsLocation(xmp.getBytes(StandardCharsets.ISO_8859_1))) {
                        exif.setAttribute(ExifInterface.TAG_XMP, null);
                    }
                }
                exif.saveAttributes();
                if (ext.equals("jpg") || ext.equals("jpeg")) {
                    byte[] cleaned = stripJpegSegments(readAll(out), all);
                    try (OutputStream os = new FileOutputStream(out)) {
                        os.write(cleaned);
                    }
                }
                // Re-read the copy: any position left means the photo is refused, never declared clean
                byte[] result = readAll(out);
                if (hasLocation(out, result) || anyGpsTagLeft(out)) {
                    throw new MetaRefused("Une position reste dans cette photo : elle n'a pas été enregistrée.", "LOCATION_LEFT");
                }
                if (all) {
                    // Every field cleared above must really be gone (not just the camera and the date)
                    ExifInterface check = new ExifInterface(out.getAbsolutePath());
                    for (String t : PERSONAL_TAGS) {
                        if (check.getAttribute(t) != null) {
                            throw new MetaRefused("Des métadonnées restent dans cette photo : elle n'a pas été enregistrée.", "META_LEFT");
                        }
                    }
                }
                JSObject ret = new JSObject();
                ret.put("outputPath", out.getAbsolutePath());
                ret.put("outputFileName", outName);
                ret.put("mimeType", ext.equals("png") ? "image/png" : ext.equals("webp") ? "image/webp" : "image/jpeg");
                ret.put("compressedBytes", out.length());
                ret.put("hadLocation", hadLocation);
                call.resolve(ret);
            } catch (MetaRefused e) {
                if (out != null) //noinspection ResultOfMethodCallIgnored
                    out.delete();
                call.reject(e.getMessage(), e.code);
            } catch (Exception e) {
                if (out != null) //noinspection ResultOfMethodCallIgnored
                    out.delete();
                call.reject(e.getMessage() == null ? "Lecture impossible." : e.getMessage(), "IO");
            }
        });
    }

    private static final class MetaRefused extends Exception {
        final String code;

        MetaRefused(String message, String code) {
            super(message);
            this.code = code;
        }
    }

    /** "media_ab12cd34_IMG_0001" → "IMG_0001" (the pick prefix is ours, not the user's name). */
    private static String stripInputPrefix(String name) {
        return name.matches("^media_[0-9a-f]{8}_.+") ? name.substring(15) : name;
    }

    private static boolean hasLocation(File f, byte[] bytes) {
        try {
            ExifInterface e = new ExifInterface(f.getAbsolutePath());
            if (e.getLatLong() != null) return true;
            for (String t : GPS_TAGS) {
                if (ExifInterface.TAG_GPS_VERSION_ID.equals(t)) continue;
                if (e.getAttribute(t) != null) return true;
            }
        } catch (Exception ignored) {
            // Unreadable EXIF: the byte scan below still decides
        }
        return containsLocation(bytes) || jpegHasIptcLocation(bytes);
    }

    /** After cleaning, not a single GPS tag may remain (GPSVersionID included); unreadable counts as left. */
    private static boolean anyGpsTagLeft(File f) {
        try {
            ExifInterface e = new ExifInterface(f.getAbsolutePath());
            if (e.getLatLong() != null) return true;
            for (String t : GPS_TAGS) {
                if (e.getAttribute(t) != null) return true;
            }
            return false;
        } catch (Exception ex) {
            return true;
        }
    }

    private static boolean containsLocation(byte[] bytes) {
        for (String marker : LOCATION_MARKERS) {
            if (indexOf(bytes, marker.getBytes(StandardCharsets.ISO_8859_1), 0) >= 0) return true;
        }
        return false;
    }

    private static int indexOf(byte[] hay, byte[] needle, int from) {
        outer:
        for (int i = from; i <= hay.length - needle.length; i++) {
            for (int j = 0; j < needle.length; j++) {
                if (hay[i + j] != needle[j]) continue outer;
            }
            return i;
        }
        return -1;
    }

    /** IPTC-IIM location datasets (2:90 city, 2:92 sublocation, 2:95 state, 2:100/101 country). */
    private static boolean iptcHasLocation(byte[] b, int start, int end) {
        for (int i = start; i + 2 < end; i++) {
            if (b[i] == 0x1C && b[i + 1] == 0x02) {
                int ds = b[i + 2] & 0xFF;
                if (ds == 90 || ds == 92 || ds == 95 || ds == 100 || ds == 101) return true;
            }
        }
        return false;
    }

    private static boolean jpegHasIptcLocation(byte[] b) {
        if (b.length < 4 || (b[0] & 0xFF) != 0xFF || (b[1] & 0xFF) != 0xD8) return false;
        int i = 2;
        while (i + 4 <= b.length && (b[i] & 0xFF) == 0xFF) {
            int marker = b[i + 1] & 0xFF;
            if (marker == 0xDA || marker == 0xD9) break;
            int len = ((b[i + 2] & 0xFF) << 8) | (b[i + 3] & 0xFF);
            if (len < 2 || i + 2 + len > b.length) break;
            if (marker == 0xED && iptcHasLocation(b, i + 4, i + 2 + len)) return true;
            i += 2 + len;
        }
        return false;
    }

    /**
     * Drops, before the image data, the segments ExifInterface leaves alone: IPTC (APP13) when it
     * holds a place, or always in "all" mode, plus comments (COM) in "all" mode. The image data is
     * copied byte for byte.
     */
    private static byte[] stripJpegSegments(byte[] b, boolean all) throws MetaRefused {
        if (b.length < 4 || (b[0] & 0xFF) != 0xFF || (b[1] & 0xFF) != 0xD8) throw new MetaRefused("JPEG illisible.", "UNREADABLE");
        ByteArrayOutputStream out = new ByteArrayOutputStream(b.length);
        out.write(b, 0, 2);
        int i = 2;
        while (true) {
            if (i + 4 > b.length || (b[i] & 0xFF) != 0xFF) throw new MetaRefused("JPEG illisible.", "UNREADABLE");
            int marker = b[i + 1] & 0xFF;
            if (marker == 0xDA) break;
            int len = ((b[i + 2] & 0xFF) << 8) | (b[i + 3] & 0xFF);
            if (len < 2 || i + 2 + len > b.length) throw new MetaRefused("JPEG illisible.", "UNREADABLE");
            boolean xmp = marker == 0xE1 && (startsWith(b, i + 4, "http://ns.adobe.com/xap/1.0/") || startsWith(b, i + 4, "http://ns.adobe.com/xmp/extension/"));
            boolean drop = (marker == 0xED && (all || iptcHasLocation(b, i + 4, i + 2 + len)))
                || (marker == 0xFE && all)
                || (xmp && (all || containsLocation(java.util.Arrays.copyOfRange(b, i + 4, i + 2 + len))));
            if (!drop) out.write(b, i, 2 + len);
            i += 2 + len;
        }
        out.write(b, i, b.length - i);
        return out.toByteArray();
    }

    private static boolean startsWith(byte[] b, int at, String ascii) {
        byte[] p = ascii.getBytes(StandardCharsets.ISO_8859_1);
        if (at + p.length > b.length) return false;
        for (int k = 0; k < p.length; k++) {
            if (b[at + k] != p[k]) return false;
        }
        return true;
    }

    private static byte[] readAll(File f) throws IOException {
        try (InputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream bos = new ByteArrayOutputStream((int) Math.min(f.length(), Integer.MAX_VALUE));
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) != -1) bos.write(buf, 0, n);
            return bos.toByteArray();
        }
    }

    // MARK: - Save, share, read, clean up

    @PluginMethod
    public void saveToPhotos(PluginCall call) {
        String path = call.getString("outputPath");
        String kind = call.getString("kind", "image");
        if (path == null) {
            call.reject("Missing outputPath.");
            return;
        }
        File f = new File(path);
        if (!confined(f) || !f.isFile()) {
            call.reject("Security violation: path is outside media cache.");
            return;
        }
        if (Build.VERSION.SDK_INT < 29) {
            call.reject("L'enregistrement dans la galerie demande Android 10 ou plus récent. Utilisez « Partager ».", "UNSUPPORTED");
            return;
        }
        work.execute(() -> {
            ContentResolver cr = getContext().getContentResolver();
            Uri collection;
            String relative;
            if ("video".equals(kind)) {
                collection = MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                relative = "Movies/Kaona Files";
            } else if ("audio".equals(kind)) {
                collection = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                relative = "Music/Kaona Files";
            } else {
                collection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                relative = "Pictures/Kaona Files";
            }
            String displayName = stripInputPrefix(f.getName().replaceFirst("^[0-9a-f]{8}_", ""));
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, displayName);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mimeFor(f.getName()));
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, relative);
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri item = null;
            try {
                item = cr.insert(collection, values);
                if (item == null) throw new IOException("Failed to save to the gallery.");
                try (OutputStream os = cr.openOutputStream(item); InputStream is = new FileInputStream(f)) {
                    if (os == null) throw new IOException("Failed to save to the gallery.");
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = is.read(buf)) != -1) os.write(buf, 0, n);
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                cr.update(item, done, null, null);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            } catch (Exception e) {
                if (item != null) cr.delete(item, null, null);
                call.reject(e.getMessage() == null ? "Failed to save to the gallery." : e.getMessage());
            }
        });
    }

    private static String mimeFor(String name) {
        String m = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extOf(name));
        if (m != null) return m;
        return extOf(name).equals("m4a") ? "audio/mp4" : "application/octet-stream";
    }

    @PluginMethod
    public void shareFiles(PluginCall call) {
        JSONArray paths = call.getArray("outputPaths", new com.getcapacitor.JSArray());
        ArrayList<Uri> uris = new ArrayList<>();
        String authority = getContext().getPackageName() + ".fileprovider";
        for (int i = 0; i < paths.length(); i++) {
            File f = new File(paths.optString(i, ""));
            if (!confined(f) || !f.isFile()) continue;
            uris.add(FileProvider.getUriForFile(getContext(), authority, f));
        }
        if (uris.isEmpty()) {
            call.reject("No compressed files found to share.");
            return;
        }
        Intent send;
        if (uris.size() == 1) {
            send = new Intent(Intent.ACTION_SEND);
            send.putExtra(Intent.EXTRA_STREAM, uris.get(0));
            send.setType(getContext().getContentResolver().getType(uris.get(0)));
        } else {
            send = new Intent(Intent.ACTION_SEND_MULTIPLE);
            send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
            send.setType("*/*");
        }
        ClipData clip = ClipData.newRawUri("", uris.get(0));
        for (int i = 1; i < uris.size(); i++) clip.addItem(new ClipData.Item(uris.get(i)));
        send.setClipData(clip);
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent chooser = Intent.createChooser(send, null);
        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getActivity().startActivity(chooser);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void readFileBase64(PluginCall call) {
        String path = call.getString("outputPath");
        if (path == null) {
            call.reject("Missing outputPath.");
            return;
        }
        File f = new File(path);
        if (!confined(f) || !f.isFile()) {
            call.reject("Security violation: path is outside media cache.");
            return;
        }
        if (f.length() > MAX_BASE64_BYTES) {
            call.reject("File too large to read here.");
            return;
        }
        work.execute(() -> {
            try {
                byte[] data = readAll(f);
                JSObject ret = new JSObject();
                ret.put("base64", Base64.encodeToString(data, Base64.NO_WRAP));
                ret.put("sizeBytes", data.length);
                call.resolve(ret);
            } catch (IOException e) {
                call.reject("Unable to read compressed file.");
            }
        });
    }

    @PluginMethod
    public void cleanupTempFiles(PluginCall call) {
        JSONArray paths = call.getArray("paths", null);
        work.execute(() -> {
            if (paths != null && paths.length() > 0) {
                for (int i = 0; i < paths.length(); i++) {
                    File f = new File(paths.optString(i, ""));
                    if (confined(f)) //noinspection ResultOfMethodCallIgnored
                        f.delete();
                }
            } else {
                deleteTree(cacheRoot());
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        });
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        File[] children = f.listFiles();
        if (children != null) for (File c : children) deleteTree(c);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }
}
