package fr.lucasmoreau.kaona.files;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(KaonaDocumentScannerPlugin.class);
        registerPlugin(KaonaFolderAccessPlugin.class);
        registerPlugin(KaonaMediaCompressorPlugin.class);
        super.onCreate(savedInstanceState);
        handleIncomingIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        Uri targetUri = null;
        if (Intent.ACTION_VIEW.equals(action)) {
            targetUri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(action)) {
            targetUri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        }
        if (targetUri == null) return;
        // Only content:// URIs granted by the sending app (never file:// or other schemes,
        // which could point at this app's own private files)
        if (!"content".equals(targetUri.getScheme())) return;

        final Uri uri = targetUri;
        new Thread(() -> {
            try (InputStream is = getContentResolver().openInputStream(uri)) {
                if (is == null) return;
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                byte[] chunk = new byte[16384];
                int nRead;
                int total = 0;
                int maxBytes = 85 * 1024 * 1024;
                while ((nRead = is.read(chunk, 0, chunk.length)) != -1) {
                    total += nRead;
                    if (total > maxBytes) return;
                    buffer.write(chunk, 0, nRead);
                }
                String base64 = Base64.encodeToString(buffer.toByteArray(), Base64.NO_WRAP);
                String rawName = resolveDisplayName(uri);
                // JSON-quote the name instead of escaping it by hand (handles quotes,
                // backslashes, line breaks and any Unicode)
                String nameLiteral = JSONObject.quote(rawName);
                final String js = "(function(){"
                    + "var item={name:" + nameLiteral + ",base64:'" + base64 + "'};"
                    + "if(typeof window.__kaonaReceiveNativeFile==='function'){"
                    + "window.__kaonaReceiveNativeFile(item);"
                    + "}else{"
                    + "window.__kaonaPendingNativeFiles=window.__kaonaPendingNativeFiles||[];"
                    + "window.__kaonaPendingNativeFiles.push(item);"
                    + "}"
                    + "})();";

                runOnUiThread(() -> {
                    if (getBridge() != null && getBridge().getWebView() != null) {
                        WebView wv = getBridge().getWebView();
                        wv.postDelayed(() -> wv.evaluateJavascript(js, null), 350);
                    }
                });
            } catch (Exception ignored) {
            }
        }).start();
    }

    private String resolveDisplayName(Uri uri) {
        String result = null;
        if ("content".equals(uri.getScheme())) {
            try (Cursor cursor = getContentResolver().query(uri, null, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (idx >= 0) {
                        result = cursor.getString(idx);
                    }
                }
            } catch (Exception ignored) {
            }
        }
        if (result == null || result.trim().isEmpty()) {
            String last = uri.getLastPathSegment();
            result = (last != null && !last.isEmpty()) ? last : "Document.pdf";
        }
        return result;
    }
}
