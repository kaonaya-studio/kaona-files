package fr.lucasmoreau.kaona.files;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanner;
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Document scanner (ML Kit Document Scanner from Google Play services: edge detection,
 * perspective correction, several pages, no camera permission needed in this app) and
 * "Save to…" export of the resulting PDF through the system file picker (ACTION_CREATE_DOCUMENT).
 *
 * Pages are returned to JS as JPEG base64, downscaled to maxDimension (long side); the PDF itself
 * is assembled in JS with pdf-lib, the same way as on iOS.
 */
@CapacitorPlugin(name = "KaonaDocumentScanner")
public class KaonaDocumentScannerPlugin extends Plugin {

    private static final int MAX_PAGES = 60;
    private static final int MAX_EXPORT_BYTES = 200 * 1024 * 1024;

    private ActivityResultLauncher<IntentSenderRequest> scanLauncher;
    private PluginCall pendingScanCall;
    private int scanMaxDimension = 2000;
    private int scanQuality = 80;
    private byte[] pendingExportBytes;

    @Override
    public void load() {
        // Registered while the activity is being created (plugins load in BridgeActivity.onCreate),
        // as ActivityResult launchers must be.
        scanLauncher = getActivity().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            this::onScanResult
        );
    }

    private boolean playServicesReady() {
        return GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(getContext()) == ConnectionResult.SUCCESS;
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("available", playServicesReady());
        call.resolve(ret);
    }

    @PluginMethod
    public void scan(PluginCall call) {
        if (!playServicesReady()) {
            call.reject("Le scanner de documents nécessite les services Google Play.", "UNAVAILABLE");
            return;
        }
        if (pendingScanCall != null) {
            call.reject("Un scan est déjà en cours.", "BUSY");
            return;
        }
        Double requestedMax = call.getDouble("maxDimension", 2000.0);
        scanMaxDimension = (int) Math.min(Math.max(requestedMax == null ? 2000 : requestedMax, 800), 4000);
        Double requestedQuality = call.getDouble("quality", 0.8);
        scanQuality = (int) Math.round(Math.min(Math.max(requestedQuality == null ? 0.8 : requestedQuality, 0.4), 0.95) * 100);

        GmsDocumentScannerOptions options = new GmsDocumentScannerOptions.Builder()
            .setGalleryImportAllowed(true)
            .setPageLimit(MAX_PAGES)
            .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
            .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
            .build();
        GmsDocumentScanner scanner = GmsDocumentScanning.getClient(options);
        pendingScanCall = call;
        call.setKeepAlive(true);
        scanner
            .getStartScanIntent(getActivity())
            .addOnSuccessListener(intentSender -> scanLauncher.launch(new IntentSenderRequest.Builder(intentSender).build()))
            .addOnFailureListener(e -> finishScanWithError("Impossible d'ouvrir le scanner : " + e.getMessage(), "SCAN_FAILED"));
    }

    private void onScanResult(ActivityResult result) {
        final PluginCall call = pendingScanCall;
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK) {
            pendingScanCall = null;
            call.setKeepAlive(false);
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            ret.put("pages", new JSArray());
            call.resolve(ret);
            return;
        }
        final GmsDocumentScanningResult scanResult = GmsDocumentScanningResult.fromActivityResultIntent(result.getData());
        new Thread(() -> {
            try {
                JSArray pages = new JSArray();
                if (scanResult != null && scanResult.getPages() != null) {
                    for (GmsDocumentScanningResult.Page page : scanResult.getPages()) {
                        JSObject encoded = encodePage(page.getImageUri());
                        if (encoded != null) pages.put(encoded);
                    }
                }
                JSObject ret = new JSObject();
                ret.put("cancelled", false);
                ret.put("pages", pages);
                ret.put("truncated", false);
                pendingScanCall = null;
                call.setKeepAlive(false);
                call.resolve(ret);
            } catch (Exception e) {
                finishScanWithError("Lecture du scan impossible : " + e.getMessage(), "SCAN_FAILED");
            }
        }).start();
    }

    private JSObject encodePage(Uri uri) throws Exception {
        // Bounds first, then a power-of-two subsample close to the target, then an exact resize
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        try (InputStream is = getContext().getContentResolver().openInputStream(uri)) {
            BitmapFactory.decodeStream(is, null, bounds);
        }
        int longSide = Math.max(bounds.outWidth, bounds.outHeight);
        if (longSide <= 0) return null;
        int sample = 1;
        while (longSide / (sample * 2) >= scanMaxDimension) sample *= 2;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        Bitmap bitmap;
        try (InputStream is = getContext().getContentResolver().openInputStream(uri)) {
            bitmap = BitmapFactory.decodeStream(is, null, opts);
        }
        if (bitmap == null) return null;
        int w = bitmap.getWidth();
        int h = bitmap.getHeight();
        int decodedLong = Math.max(w, h);
        if (decodedLong > scanMaxDimension) {
            float ratio = scanMaxDimension / (float) decodedLong;
            Bitmap scaled = Bitmap.createScaledBitmap(bitmap, Math.round(w * ratio), Math.round(h * ratio), true);
            if (scaled != bitmap) bitmap.recycle();
            bitmap = scaled;
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bitmap.compress(Bitmap.CompressFormat.JPEG, scanQuality, out);
        JSObject page = new JSObject();
        page.put("base64", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
        page.put("width", bitmap.getWidth());
        page.put("height", bitmap.getHeight());
        bitmap.recycle();
        return page;
    }

    private void finishScanWithError(String message, String code) {
        PluginCall call = pendingScanCall;
        if (call == null) return;
        pendingScanCall = null;
        call.setKeepAlive(false);
        call.reject(message, code);
    }

    // "Save to…": the system picker lets the user choose any document provider (Drive, local
    // storage, a connected SMB/WebDAV provider app…).
    @PluginMethod
    public void exportPdf(PluginCall call) {
        String base64 = call.getString("base64");
        if (base64 == null || base64.isEmpty()) {
            call.reject("PDF manquant.", "BAD_INPUT");
            return;
        }
        byte[] bytes;
        try {
            bytes = Base64.decode(base64, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            call.reject("PDF illisible.", "BAD_INPUT");
            return;
        }
        if (bytes.length > MAX_EXPORT_BYTES) {
            call.reject("PDF trop volumineux.", "TOO_LARGE");
            return;
        }
        pendingExportBytes = bytes;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/pdf");
        intent.putExtra(Intent.EXTRA_TITLE, sanitizedPdfName(call.getString("fileName", "Scan.pdf")));
        startActivityForResult(call, intent, "onExportResult");
    }

    @ActivityCallback
    private void onExportResult(PluginCall call, ActivityResult result) {
        final byte[] bytes = pendingExportBytes;
        pendingExportBytes = null;
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null || bytes == null) {
            JSObject ret = new JSObject();
            ret.put("saved", false);
            call.resolve(ret);
            return;
        }
        final Uri target = data.getData();
        new Thread(() -> {
            try (OutputStream os = getContext().getContentResolver().openOutputStream(target, "w")) {
                if (os == null) throw new IllegalStateException("destination fermée");
                os.write(bytes);
                os.flush();
                JSObject ret = new JSObject();
                ret.put("saved", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Enregistrement impossible : " + e.getMessage(), "WRITE_FAILED");
            }
        }).start();
    }

    static String sanitizedPdfName(String raw) {
        String name = raw == null ? "" : raw.replaceAll("[/\\\\:?%*|\"<>\\p{Cntrl}]", " ").trim();
        name = name.replaceAll("^[.\\s]+", "");
        if (name.isEmpty()) name = "Scan";
        if (!name.toLowerCase().endsWith(".pdf")) name = name + ".pdf";
        if (name.length() > 120) name = name.substring(0, 116) + ".pdf";
        return name;
    }
}
