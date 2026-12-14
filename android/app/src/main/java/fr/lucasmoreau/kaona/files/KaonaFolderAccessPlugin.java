package fr.lucasmoreau.kaona.files;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Sources of the Explore tab on Android, the same contract as the iOS KaonaFolderAccess plugin
 * (src/sources/folderSources.ts):
 *
 *  - "local": the app's own folder (external app-specific storage, reachable over USB);
 *  - folders picked with the system folder picker (ACTION_OPEN_DOCUMENT_TREE): phone storage,
 *    SD card, Nextcloud, Google Drive or any DocumentsProvider. The persistable grant is kept, and
 *    released when the source is removed.
 *
 * Paths are relative to the source root, "/"-separated, and resolved one name at a time, so a
 * path from JS can never leave the folder the user granted. Nothing is ever overwritten or deleted.
 */
@CapacitorPlugin(name = "KaonaFolderAccess")
public class KaonaFolderAccessPlugin extends Plugin {

    private static final String LOCAL_ID = "local";
    private static final String PREFS = "kaona.files.folderSources";
    private static final String PREFS_KEY = "sources.v1";
    private static final long MAX_READ_BYTES = 800L * 1024 * 1024;
    private static final int MAX_WRITE_BYTES = 300 * 1024 * 1024;
    private static final int MAX_ENTRIES = 5000;

    private final ExecutorService io = Executors.newSingleThreadExecutor();

    // MARK: - Stored sources

    private static final class Stored {
        final String id;
        final String name;
        final Uri tree;

        Stored(String id, String name, Uri tree) {
            this.id = id;
            this.name = name;
            this.tree = tree;
        }
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private List<Stored> loadSources() {
        List<Stored> out = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(prefs().getString(PREFS_KEY, "[]"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                out.add(new Stored(o.getString("id"), o.optString("name", ""), Uri.parse(o.getString("uri"))));
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    private void saveSources(List<Stored> sources) {
        JSONArray arr = new JSONArray();
        try {
            for (Stored s : sources) {
                JSONObject o = new JSONObject();
                o.put("id", s.id);
                o.put("name", s.name);
                o.put("uri", s.tree.toString());
                arr.put(o);
            }
        } catch (Exception ignored) {
        }
        prefs().edit().putString(PREFS_KEY, arr.toString()).apply();
    }

    private Stored findSource(String id) {
        for (Stored s : loadSources()) {
            if (s.id.equals(id)) return s;
        }
        return null;
    }

    private File localRoot() {
        File base = getContext().getExternalFilesDir(null);
        if (base == null) base = getContext().getFilesDir();
        File dir = new File(base, "Documents");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        return dir;
    }

    private File readRoot() {
        return new File(getContext().getCacheDir(), "kaona-source-reads");
    }

    private static JSObject sourceDict(String id, String name, String kind) {
        JSObject o = new JSObject();
        o.put("id", id);
        o.put("name", name);
        o.put("kind", kind);
        o.put("available", true);
        return o;
    }

    @PluginMethod
    public void listSources(PluginCall call) {
        io.execute(() -> {
            JSArray out = new JSArray();
            out.put(sourceDict(LOCAL_ID, "", "local"));
            // Stored list only, as on iOS: whether a provider answers is found out when it is opened.
            for (Stored s : loadSources()) out.put(sourceDict(s.id, s.name, "folder"));
            JSObject ret = new JSObject();
            ret.put("sources", out);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void addFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        startActivityForResult(call, intent, "onFolderPicked");
    }

    @ActivityCallback
    private void onFolderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        final Uri tree = data.getData();
        io.execute(() -> {
            ContentResolver cr = getContext().getContentResolver();
            try {
                try {
                    cr.takePersistableUriPermission(
                        tree,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                    );
                } catch (SecurityException writeRefused) {
                    // Read-only providers grant read only
                    cr.takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                }
                String rootDoc = DocumentsContract.getTreeDocumentId(tree);
                Uri rootUri = DocumentsContract.buildDocumentUriUsingTree(tree, rootDoc);
                String name = queryDisplayName(rootUri);
                if (name == null || name.isEmpty()) name = tree.getLastPathSegment();
                List<Stored> sources = loadSources();
                // The same folder picked twice keeps a single row
                for (Stored s : sources) {
                    if (s.tree.equals(tree)) {
                        JSObject ret = new JSObject();
                        ret.put("cancelled", false);
                        ret.put("source", sourceDict(s.id, s.name, "folder"));
                        call.resolve(ret);
                        return;
                    }
                }
                Stored added = new Stored(UUID.randomUUID().toString(), name, tree);
                sources.add(added);
                saveSources(sources);
                JSObject ret = new JSObject();
                ret.put("cancelled", false);
                ret.put("source", sourceDict(added.id, added.name, "folder"));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Impossible de garder l'accès à ce dossier : " + e.getMessage(), "ADD_FAILED");
            }
        });
    }

    @PluginMethod
    public void removeSource(PluginCall call) {
        String id = call.getString("sourceId");
        if (id == null || LOCAL_ID.equals(id)) {
            call.reject("Source invalide.", "BAD_INPUT");
            return;
        }
        io.execute(() -> {
            List<Stored> kept = new ArrayList<>();
            for (Stored s : loadSources()) {
                if (s.id.equals(id)) {
                    try {
                        getContext()
                            .getContentResolver()
                            .releasePersistableUriPermission(
                                s.tree,
                                Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                            );
                    } catch (Exception ignored) {
                        // Read-only grant, or already gone
                    }
                } else {
                    kept.add(s);
                }
            }
            saveSources(kept);
            JSObject ret = new JSObject();
            ret.put("removed", true);
            call.resolve(ret);
        });
    }

    // MARK: - Path checks

    private static final class BadPath extends Exception {
        final String code;

        BadPath(String message, String code) {
            super(message);
            this.code = code;
        }
    }

    /** Splits a relative path; refuses "..", ".", hidden names, backslashes and NUL. */
    private static List<String> splitPath(String relativePath) throws BadPath {
        List<String> parts = new ArrayList<>();
        if (relativePath == null) return parts;
        for (String part : relativePath.split("/")) {
            if (part.isEmpty()) continue;
            if (part.equals(".") || part.equals("..") || part.startsWith(".") || part.contains("\\") || part.contains("\0")) {
                throw new BadPath("Chemin invalide.", "BAD_PATH");
            }
            parts.add(part);
        }
        return parts;
    }

    /** A plain file or folder name, as on iOS: no separators or control characters, no leading dot. */
    static String sanitizedName(String raw) {
        if (raw == null) return null;
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            if ("/\\:?%*|\"<>".indexOf(c) >= 0 || Character.isISOControl(c)) sb.append(' ');
            else sb.append(c);
        }
        String name = sb.toString().trim();
        while (name.startsWith(".") || name.startsWith(" ")) name = name.substring(1);
        if (name.length() > 180) name = name.substring(0, 180);
        return name.isEmpty() ? null : name;
    }

    private File resolveLocal(String relativePath) throws BadPath, IOException {
        File root = localRoot();
        File f = root;
        for (String part : splitPath(relativePath)) f = new File(f, part);
        String rootPath = root.getCanonicalPath();
        String target = f.getCanonicalPath();
        if (!target.equals(rootPath) && !target.startsWith(rootPath + File.separator)) {
            throw new BadPath("Chemin invalide.", "BAD_PATH");
        }
        return f;
    }

    /** Document id of a relative path inside a granted tree, found one name at a time. */
    private String resolveDocId(Stored s, String relativePath, boolean mustBeDir) throws BadPath {
        String docId = DocumentsContract.getTreeDocumentId(s.tree);
        List<String> parts = splitPath(relativePath);
        for (int i = 0; i < parts.size(); i++) {
            String child = findChild(s.tree, docId, parts.get(i));
            if (child == null) throw new BadPath("Introuvable : " + parts.get(i), "NOT_FOUND");
            docId = child;
        }
        if (mustBeDir) {
            String mime = queryMime(DocumentsContract.buildDocumentUriUsingTree(s.tree, docId));
            if (!DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) throw new BadPath("Ce n'est pas un dossier.", "BAD_PATH");
        }
        return docId;
    }

    private String findChild(Uri tree, String parentDocId, String name) {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parentDocId);
        String[] projection = { DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME };
        try (Cursor c = getContext().getContentResolver().query(children, projection, null, null, null)) {
            if (c == null) return null;
            while (c.moveToNext()) {
                if (name.equals(c.getString(1))) return c.getString(0);
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private String queryDisplayName(Uri doc) {
        try (Cursor c = getContext().getContentResolver().query(doc, new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {
        }
        return null;
    }

    private String queryMime(Uri doc) {
        try (Cursor c = getContext().getContentResolver().query(doc, new String[] { DocumentsContract.Document.COLUMN_MIME_TYPE }, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {
        }
        return null;
    }

    private void rejectFrom(PluginCall call, Exception e) {
        if (e instanceof BadPath) call.reject(e.getMessage(), ((BadPath) e).code);
        else call.reject(e.getMessage() == null ? "Erreur d'accès au dossier." : e.getMessage(), "IO");
    }

    // MARK: - Browse

    @PluginMethod
    public void list(PluginCall call) {
        String sourceId = call.getString("sourceId");
        String path = call.getString("path", "");
        if (sourceId == null) {
            call.reject("Source manquante.", "BAD_INPUT");
            return;
        }
        io.execute(() -> {
            try {
                JSArray entries = new JSArray();
                int count = 0;
                if (LOCAL_ID.equals(sourceId)) {
                    File dir = resolveLocal(path);
                    File[] files = dir.listFiles();
                    if (files != null) {
                        for (File f : files) {
                            if (count >= MAX_ENTRIES) break;
                            if (f.getName().startsWith(".")) continue;
                            JSObject e = new JSObject();
                            e.put("name", f.getName());
                            e.put("isDirectory", f.isDirectory());
                            e.put("downloaded", true);
                            if (f.isFile()) e.put("size", f.length());
                            e.put("modified", f.lastModified());
                            entries.put(e);
                            count++;
                        }
                    }
                } else {
                    Stored s = findSource(sourceId);
                    if (s == null) throw new BadPath("Source introuvable.", "NOT_FOUND");
                    String dirId = resolveDocId(s, path, true);
                    Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(s.tree, dirId);
                    String[] projection = {
                        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                        DocumentsContract.Document.COLUMN_MIME_TYPE,
                        DocumentsContract.Document.COLUMN_SIZE,
                        DocumentsContract.Document.COLUMN_LAST_MODIFIED,
                    };
                    try (Cursor c = getContext().getContentResolver().query(children, projection, null, null, null)) {
                        if (c == null) throw new IOException("Ce dossier ne répond pas.");
                        while (c.moveToNext() && count < MAX_ENTRIES) {
                            String name = c.getString(0);
                            if (name == null || name.startsWith(".")) continue;
                            boolean isDir = DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(1));
                            JSObject e = new JSObject();
                            e.put("name", name);
                            e.put("isDirectory", isDir);
                            e.put("downloaded", true);
                            if (!isDir && !c.isNull(2)) e.put("size", c.getLong(2));
                            if (!c.isNull(3)) e.put("modified", c.getLong(3));
                            entries.put(e);
                            count++;
                        }
                    }
                }
                JSObject ret = new JSObject();
                ret.put("entries", entries);
                ret.put("truncated", count >= MAX_ENTRIES);
                call.resolve(ret);
            } catch (Exception e) {
                rejectFrom(call, e);
            }
        });
    }

    // MARK: - Read (copy to a private cache file, fetched by the web view)

    @PluginMethod
    public void readFile(PluginCall call) {
        String sourceId = call.getString("sourceId");
        String path = call.getString("path");
        if (sourceId == null || path == null || path.isEmpty()) {
            call.reject("Fichier manquant.", "BAD_INPUT");
            return;
        }
        io.execute(() -> {
            File destDir = new File(readRoot(), UUID.randomUUID().toString());
            try {
                List<String> parts = splitPath(path);
                if (parts.isEmpty()) throw new BadPath("Fichier manquant.", "BAD_INPUT");
                String realName = parts.get(parts.size() - 1);
                int dot = realName.lastIndexOf('.');
                String ext = dot > 0 ? realName.substring(dot + 1).toLowerCase().replaceAll("[^a-z0-9]", "") : "";
                if (ext.isEmpty()) ext = "bin";
                if (!destDir.mkdirs()) throw new IOException("Copie impossible.");
                // Neutral name: the path becomes a URL, and "#", "?" or "%" in a real name would break the fetch
                File dest = new File(destDir, "document." + ext);
                InputStream in;
                if (LOCAL_ID.equals(sourceId)) {
                    File f = resolveLocal(path);
                    if (!f.isFile()) throw new BadPath("Introuvable.", "NOT_FOUND");
                    if (f.length() > MAX_READ_BYTES) throw new BadPath("Fichier trop volumineux.", "TOO_LARGE");
                    in = new FileInputStream(f);
                } else {
                    Stored s = findSource(sourceId);
                    if (s == null) throw new BadPath("Source introuvable.", "NOT_FOUND");
                    String docId = resolveDocId(s, path, false);
                    in = getContext().getContentResolver().openInputStream(DocumentsContract.buildDocumentUriUsingTree(s.tree, docId));
                    if (in == null) throw new IOException("Lecture impossible.");
                }
                long total = 0;
                try (InputStream src = in; OutputStream out = new FileOutputStream(dest)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = src.read(buf)) != -1) {
                        total += n;
                        if (total > MAX_READ_BYTES) throw new BadPath("Fichier trop volumineux.", "TOO_LARGE");
                        out.write(buf, 0, n);
                    }
                }
                JSObject ret = new JSObject();
                ret.put("path", dest.getAbsolutePath());
                ret.put("name", realName);
                ret.put("size", total);
                call.resolve(ret);
            } catch (Exception e) {
                deleteTree(destDir);
                rejectFrom(call, e);
            }
        });
    }

    @PluginMethod
    public void releaseReadCopies(PluginCall call) {
        io.execute(() -> {
            deleteTree(readRoot());
            call.resolve();
        });
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        File[] children = f.listFiles();
        if (children != null) for (File c : children) deleteTree(c);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    // MARK: - Write (never overwrites)

    @PluginMethod
    public void writeFile(PluginCall call) {
        String sourceId = call.getString("sourceId");
        String name = sanitizedName(call.getString("name"));
        String base64 = call.getString("base64");
        String dirPath = call.getString("path", "");
        if (sourceId == null || name == null || base64 == null) {
            call.reject("Fichier manquant.", "BAD_INPUT");
            return;
        }
        io.execute(() -> {
            try {
                byte[] data = Base64.decode(base64, Base64.DEFAULT);
                if (data.length > MAX_WRITE_BYTES) throw new BadPath("Fichier trop volumineux.", "TOO_LARGE");
                String finalName;
                if (LOCAL_ID.equals(sourceId)) {
                    File dir = resolveLocal(dirPath);
                    File target = uniqueFile(dir, name);
                    if (!target.createNewFile()) throw new IOException("Ce nom est déjà pris.");
                    try (OutputStream out = new FileOutputStream(target)) {
                        out.write(data);
                    }
                    finalName = target.getName();
                } else {
                    Stored s = findSource(sourceId);
                    if (s == null) throw new BadPath("Source introuvable.", "NOT_FOUND");
                    String dirId = resolveDocId(s, dirPath, true);
                    String unique = uniqueDocName(s.tree, dirId, name);
                    Uri parent = DocumentsContract.buildDocumentUriUsingTree(s.tree, dirId);
                    Uri created = DocumentsContract.createDocument(getContext().getContentResolver(), parent, mimeFor(unique), unique);
                    if (created == null) throw new IOException("Ce dossier refuse l'écriture.");
                    try (OutputStream out = getContext().getContentResolver().openOutputStream(created, "w")) {
                        if (out == null) throw new IOException("Ce dossier refuse l'écriture.");
                        out.write(data);
                    }
                    String actual = queryDisplayName(created);
                    finalName = actual != null ? actual : unique;
                }
                JSObject ret = new JSObject();
                ret.put("name", finalName);
                call.resolve(ret);
            } catch (Exception e) {
                rejectFrom(call, e);
            }
        });
    }

    @PluginMethod
    public void createFolder(PluginCall call) {
        String sourceId = call.getString("sourceId");
        String name = sanitizedName(call.getString("name"));
        String dirPath = call.getString("path", "");
        if (sourceId == null || name == null) {
            call.reject("Nom de dossier invalide.", "BAD_INPUT");
            return;
        }
        io.execute(() -> {
            try {
                if (LOCAL_ID.equals(sourceId)) {
                    File target = new File(resolveLocal(dirPath), name);
                    if (target.exists()) throw new BadPath("Ce nom est déjà pris.", "EXISTS");
                    if (!target.mkdir()) throw new IOException("Création impossible.");
                } else {
                    Stored s = findSource(sourceId);
                    if (s == null) throw new BadPath("Source introuvable.", "NOT_FOUND");
                    String dirId = resolveDocId(s, dirPath, true);
                    if (findChild(s.tree, dirId, name) != null) throw new BadPath("Ce nom est déjà pris.", "EXISTS");
                    Uri parent = DocumentsContract.buildDocumentUriUsingTree(s.tree, dirId);
                    Uri created = DocumentsContract.createDocument(
                        getContext().getContentResolver(),
                        parent,
                        DocumentsContract.Document.MIME_TYPE_DIR,
                        name
                    );
                    if (created == null) throw new IOException("Création impossible.");
                }
                JSObject ret = new JSObject();
                ret.put("name", name);
                call.resolve(ret);
            } catch (Exception e) {
                rejectFrom(call, e);
            }
        });
    }

    /** "Name.pdf", then "Name 2.pdf", "Name 3.pdf"…, as on iOS. */
    private static File uniqueFile(File dir, String name) {
        File candidate = new File(dir, name);
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        int n = 2;
        while (candidate.exists() && n < 1000) {
            candidate = new File(dir, base + " " + n + ext);
            n++;
        }
        return candidate;
    }

    private String uniqueDocName(Uri tree, String dirId, String name) {
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        String candidate = name;
        int n = 2;
        while (findChild(tree, dirId, candidate) != null && n < 1000) {
            candidate = base + " " + n + ext;
            n++;
        }
        return candidate;
    }

    private static String mimeFor(String name) {
        int dot = name.lastIndexOf('.');
        String ext = dot > 0 ? name.substring(dot + 1).toLowerCase() : "";
        String mime = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return mime != null ? mime : "application/octet-stream";
    }
}
