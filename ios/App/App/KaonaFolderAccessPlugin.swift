import Foundation
import UIKit
import Capacitor
import UniformTypeIdentifiers

/// File sources for the Library explorer: "On this iPhone" (the app's Documents folder, also
/// visible in Files) plus any folder the user picks in the system picker: iCloud Drive, On My
/// iPhone, Nextcloud or any other File Provider, or an SMB server connected in Files (such as the
/// Hetzner Storage Box).
///
/// A picked folder is kept as a security-scoped bookmark in UserDefaults, so it reopens after a
/// restart without asking again. No password ever reaches the app: the Files app owns the
/// connection. JS only ever sends a source id and a path relative to that source's root; every
/// path is checked to stay inside the root.
///
/// Reading copies the file into a private temp folder and returns its path, which the web view
/// fetches through Capacitor's file URL (no base64 over the bridge for large documents).
@objc(KaonaFolderAccessPlugin)
public class KaonaFolderAccessPlugin: CAPPlugin,
    CAPBridgedPlugin,
    UIDocumentPickerDelegate,
    UIAdaptivePresentationControllerDelegate
{
    public let identifier = "KaonaFolderAccessPlugin"
    public let jsName = "KaonaFolderAccess"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "listSources", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "addFolder", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "removeSource", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "list", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "writeFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "createFolder", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "releaseReadCopies", returnType: CAPPluginReturnPromise),
    ]

    static let localSourceId = "local"
    private static let defaultsKey = "kaona.files.folderSources.v1"
    private static let maxReadBytes: Int64 = 800 * 1024 * 1024
    private static let maxWriteBytes = 300 * 1024 * 1024
    private static let maxEntries = 5000

    private struct StoredSource: Codable {
        let id: String
        var name: String
        var bookmark: Data
        let addedAt: Double
    }

    private var pendingAddCall: CAPPluginCall?
    // Concurrent: a slow or unreachable server (SMB over 4G) must not hold up the other sources.
    private let ioQueue = DispatchQueue(label: "fr.lucasmoreau.kaona.files.folder-access", qos: .userInitiated, attributes: .concurrent)
    private let storeLock = NSLock()

    private var readRoot: URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("kaona-source-reads", isDirectory: true)
    }

    override public func load() {
        super.load()
        try? FileManager.default.removeItem(at: readRoot)
    }

    // MARK: - Stored sources

    private func loadSources() -> [StoredSource] {
        storeLock.lock()
        defer { storeLock.unlock() }
        guard let data = UserDefaults.standard.data(forKey: Self.defaultsKey) else { return [] }
        return (try? JSONDecoder().decode([StoredSource].self, from: data)) ?? []
    }

    private func saveSources(_ sources: [StoredSource]) {
        storeLock.lock()
        defer { storeLock.unlock() }
        if let data = try? JSONEncoder().encode(sources) {
            UserDefaults.standard.set(data, forKey: Self.defaultsKey)
        }
    }

    private var documentsURL: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    }

    /// Root URL of a source, with a flag telling whether security-scoped access was started
    /// (the caller must then stop it). Refreshes a stale bookmark in place.
    private func resolveRoot(_ sourceId: String) throws -> (url: URL, scoped: Bool) {
        if sourceId == Self.localSourceId {
            return (documentsURL, false)
        }
        var sources = loadSources()
        guard let index = sources.firstIndex(where: { $0.id == sourceId }) else {
            throw FolderAccessError.unknownSource
        }
        var stale = false
        let url: URL
        do {
            url = try URL(resolvingBookmarkData: sources[index].bookmark, options: [], relativeTo: nil, bookmarkDataIsStale: &stale)
        } catch {
            throw FolderAccessError.unavailable(error.localizedDescription)
        }
        let scoped = url.startAccessingSecurityScopedResource()
        if stale, let fresh = try? url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil) {
            sources[index].bookmark = fresh
            saveSources(sources)
        }
        return (url, scoped)
    }

    /// Validates a path relative to the root (no "..", ".", empty or hidden components) and
    /// checks the result stays under the root once symlinks are resolved.
    private func resolveInside(root: URL, relativePath: String) throws -> URL {
        let parts = relativePath.split(separator: "/", omittingEmptySubsequences: true).map(String.init)
        var url = root
        for part in parts {
            if part == "." || part == ".." || part.hasPrefix(".") || part.contains("\\") || part.contains("\0") {
                throw FolderAccessError.badPath
            }
            url.appendPathComponent(part)
        }
        let rootPath = root.standardizedFileURL.resolvingSymlinksInPath().path
        let targetPath = url.standardizedFileURL.resolvingSymlinksInPath().path
        guard targetPath == rootPath || targetPath.hasPrefix(rootPath.hasSuffix("/") ? rootPath : rootPath + "/") else {
            throw FolderAccessError.badPath
        }
        return url
    }

    /// A plain file or folder name: no separators or control characters, no leading dot.
    static func sanitizedName(_ raw: String) -> String? {
        let forbidden = CharacterSet(charactersIn: "/\\:?%*|\"<>").union(.controlCharacters).union(.newlines)
        var name = raw.components(separatedBy: forbidden).joined(separator: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        while name.hasPrefix(".") || name.hasPrefix(" ") { name.removeFirst() }
        if name.count > 180 { name = String(name.prefix(180)) }
        return name.isEmpty ? nil : name
    }

    private func sourceDict(id: String, name: String, kind: String, available: Bool) -> [String: Any] {
        return ["id": id, "name": name, "kind": kind, "available": available]
    }

    // MARK: - Sources

    @objc func listSources(_ call: CAPPluginCall) {
        ioQueue.async {
            var out: [[String: Any]] = [self.sourceDict(id: Self.localSourceId, name: "", kind: "local", available: true)]
            // Stored list only: no reachability probe here, so a server that times out never
            // empties the Sources card. Whether a source answers is found out when it is opened.
            for source in self.loadSources() {
                out.append(self.sourceDict(id: source.id, name: source.name, kind: "folder", available: true))
            }
            call.resolve(["sources": out])
        }
    }

    @objc func addFolder(_ call: CAPPluginCall) {
        if pendingAddCall != nil {
            call.reject("Un choix de dossier est déjà en cours.", "BUSY")
            return
        }
        pendingAddCall = call
        call.keepAlive = true
        DispatchQueue.main.async {
            guard let presenter = self.topPresentingViewController() else {
                self.finishAdd(nil, error: "Aucune fenêtre pour afficher le sélecteur.")
                return
            }
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder], asCopy: false)
            picker.allowsMultipleSelection = false
            picker.delegate = self
            picker.presentationController?.delegate = self
            presenter.present(picker, animated: true)
        }
    }

    public func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let url = urls.first else {
            finishAdd(nil, error: nil)
            return
        }
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        do {
            let bookmark = try url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil)
            let name = (try? url.resourceValues(forKeys: [.localizedNameKey]).localizedName) ?? url.lastPathComponent
            var sources = loadSources()
            let source = StoredSource(id: UUID().uuidString, name: name, bookmark: bookmark, addedAt: Date().timeIntervalSince1970)
            sources.append(source)
            saveSources(sources)
            finishAdd(sourceDict(id: source.id, name: source.name, kind: "folder", available: true), error: nil)
        } catch {
            finishAdd(nil, error: "Impossible de garder l'accès à ce dossier : \(error.localizedDescription)")
        }
    }

    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        finishAdd(nil, error: nil)
    }

    public func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        finishAdd(nil, error: nil)
    }

    private func finishAdd(_ source: [String: Any]?, error: String?) {
        guard let call = pendingAddCall else { return }
        pendingAddCall = nil
        call.keepAlive = false
        if let error = error {
            call.reject(error, "ADD_FAILED")
        } else if let source = source {
            call.resolve(["cancelled": false, "source": source])
        } else {
            call.resolve(["cancelled": true])
        }
    }

    @objc func removeSource(_ call: CAPPluginCall) {
        guard let id = call.getString("sourceId"), id != Self.localSourceId else {
            call.reject("Source invalide.", "BAD_INPUT")
            return
        }
        ioQueue.async {
            self.saveSources(self.loadSources().filter { $0.id != id })
            call.resolve(["removed": true])
        }
    }

    // MARK: - Browse

    @objc func list(_ call: CAPPluginCall) {
        guard let sourceId = call.getString("sourceId") else {
            call.reject("Source manquante.", "BAD_INPUT")
            return
        }
        let relativePath = call.getString("path") ?? ""
        ioQueue.async {
            self.withRoot(call, sourceId) { root in
                let dir = try self.resolveInside(root: root, relativePath: relativePath)
                var entries: [[String: Any]] = []
                var coordError: NSError?
                var listError: Error?
                NSFileCoordinator(filePresenter: nil).coordinate(readingItemAt: dir, options: [], error: &coordError) { coordinated in
                    do {
                        let keys: [URLResourceKey] = [.isDirectoryKey, .fileSizeKey, .contentModificationDateKey, .ubiquitousItemDownloadingStatusKey]
                        let urls = try FileManager.default.contentsOfDirectory(at: coordinated, includingPropertiesForKeys: keys, options: [])
                        for url in urls.prefix(Self.maxEntries) {
                            var name = url.lastPathComponent
                            var downloaded = true
                            // iCloud placeholders: ".Name.pdf.icloud" stands for "Name.pdf", not downloaded yet
                            if name.hasPrefix(".") && name.hasSuffix(".icloud") {
                                name = String(name.dropFirst().dropLast(".icloud".count))
                                downloaded = false
                            } else if name.hasPrefix(".") {
                                continue
                            }
                            let values = try? url.resourceValues(forKeys: Set(keys))
                            if let status = values?.ubiquitousItemDownloadingStatus, status == .notDownloaded {
                                downloaded = false
                            }
                            var entry: [String: Any] = [
                                "name": name,
                                "isDirectory": values?.isDirectory ?? false,
                                "downloaded": downloaded,
                            ]
                            if let size = values?.fileSize { entry["size"] = size }
                            if let date = values?.contentModificationDate { entry["modified"] = date.timeIntervalSince1970 * 1000 }
                            entries.append(entry)
                        }
                    } catch {
                        listError = error
                    }
                }
                if let error = coordError ?? listError { throw FolderAccessError.io(error.localizedDescription) }
                call.resolve(["entries": entries, "truncated": entries.count >= Self.maxEntries])
            }
        }
    }

    // MARK: - Read (copy to a private temp file, fetched by the web view)

    @objc func readFile(_ call: CAPPluginCall) {
        guard let sourceId = call.getString("sourceId"), let relativePath = call.getString("path"), !relativePath.isEmpty else {
            call.reject("Fichier manquant.", "BAD_INPUT")
            return
        }
        ioQueue.async {
            self.withRoot(call, sourceId) { root in
                let file = try self.resolveInside(root: root, relativePath: relativePath)
                let destDir = self.readRoot.appendingPathComponent(UUID().uuidString, isDirectory: true)
                try FileManager.default.createDirectory(at: destDir, withIntermediateDirectories: true)
                // Neutral name: the path becomes a URL, and "#", "?" or "%" in a real name would break
                // the fetch. JS already knows the real name.
                let ext = file.pathExtension.isEmpty ? "bin" : file.pathExtension.lowercased()
                let dest = destDir.appendingPathComponent("document.\(ext)")
                var coordError: NSError?
                var copyError: Error?
                // Coordinated read: downloads iCloud / File Provider (Nextcloud) items first
                NSFileCoordinator(filePresenter: nil).coordinate(readingItemAt: file, options: [.withoutChanges], error: &coordError) { coordinated in
                    do {
                        let size = (try coordinated.resourceValues(forKeys: [.fileSizeKey]).fileSize).map(Int64.init) ?? 0
                        if size > Self.maxReadBytes { throw FolderAccessError.tooLarge }
                        try FileManager.default.copyItem(at: coordinated, to: dest)
                    } catch {
                        copyError = error
                    }
                }
                if let error = coordError ?? copyError {
                    try? FileManager.default.removeItem(at: destDir)
                    if let known = error as? FolderAccessError { throw known }
                    throw FolderAccessError.io(error.localizedDescription)
                }
                let size = (try? dest.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
                call.resolve(["path": dest.path, "name": file.lastPathComponent, "size": size])
            }
        }
    }

    @objc func releaseReadCopies(_ call: CAPPluginCall) {
        ioQueue.async {
            try? FileManager.default.removeItem(at: self.readRoot)
            call.resolve()
        }
    }

    // MARK: - Write

    @objc func writeFile(_ call: CAPPluginCall) {
        guard let sourceId = call.getString("sourceId"),
              let rawName = call.getString("name"), let name = Self.sanitizedName(rawName),
              let base64 = call.getString("base64"), let data = Data(base64Encoded: base64) else {
            call.reject("Fichier manquant.", "BAD_INPUT")
            return
        }
        guard data.count <= Self.maxWriteBytes else {
            call.reject("Fichier trop volumineux.", "TOO_LARGE")
            return
        }
        let relativeDir = call.getString("path") ?? ""
        ioQueue.async {
            self.withRoot(call, sourceId) { root in
                let dir = try self.resolveInside(root: root, relativePath: relativeDir)
                let target = Self.uniqueURL(in: dir, name: name)
                var coordError: NSError?
                var writeError: Error?
                NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: target, options: [], error: &coordError) { coordinated in
                    do { try data.write(to: coordinated, options: .withoutOverwriting) } catch { writeError = error }
                }
                if let error = coordError ?? writeError { throw FolderAccessError.io(error.localizedDescription) }
                call.resolve(["name": target.lastPathComponent])
            }
        }
    }

    @objc func createFolder(_ call: CAPPluginCall) {
        guard let sourceId = call.getString("sourceId"),
              let rawName = call.getString("name"), let name = Self.sanitizedName(rawName) else {
            call.reject("Nom de dossier invalide.", "BAD_INPUT")
            return
        }
        let relativeDir = call.getString("path") ?? ""
        ioQueue.async {
            self.withRoot(call, sourceId) { root in
                let dir = try self.resolveInside(root: root, relativePath: relativeDir)
                let target = dir.appendingPathComponent(name, isDirectory: true)
                if FileManager.default.fileExists(atPath: target.path) { throw FolderAccessError.exists }
                var coordError: NSError?
                var mkError: Error?
                NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: target, options: [], error: &coordError) { coordinated in
                    do { try FileManager.default.createDirectory(at: coordinated, withIntermediateDirectories: false) } catch { mkError = error }
                }
                if let error = coordError ?? mkError { throw FolderAccessError.io(error.localizedDescription) }
                call.resolve(["name": name])
            }
        }
    }

    // MARK: - Helpers

    private func withRoot(_ call: CAPPluginCall, _ sourceId: String, _ body: (URL) throws -> Void) {
        do {
            let resolved = try resolveRoot(sourceId)
            defer { if resolved.scoped { resolved.url.stopAccessingSecurityScopedResource() } }
            try body(resolved.url)
        } catch let error as FolderAccessError {
            call.reject(error.message, error.code)
        } catch {
            call.reject(error.localizedDescription, "IO")
        }
    }

    /// "Name.pdf", then "Name 2.pdf", "Name 3.pdf"… so nothing is ever overwritten.
    static func uniqueURL(in dir: URL, name: String) -> URL {
        var candidate = dir.appendingPathComponent(name)
        let ext = candidate.pathExtension
        let base = ext.isEmpty ? name : String(name.dropLast(ext.count + 1))
        var n = 2
        while FileManager.default.fileExists(atPath: candidate.path) && n < 1000 {
            candidate = dir.appendingPathComponent(ext.isEmpty ? "\(base) \(n)" : "\(base) \(n).\(ext)")
            n += 1
        }
        return candidate
    }

    private func topPresentingViewController() -> UIViewController? {
        var vc = self.bridge?.viewController
        while let presented = vc?.presentedViewController {
            vc = presented
        }
        return vc
    }
}

enum FolderAccessError: Error {
    case unknownSource
    case unavailable(String)
    case badPath
    case tooLarge
    case exists
    case io(String)

    var code: String {
        switch self {
        case .unknownSource: return "UNKNOWN_SOURCE"
        case .unavailable: return "UNAVAILABLE"
        case .badPath: return "BAD_PATH"
        case .tooLarge: return "TOO_LARGE"
        case .exists: return "EXISTS"
        case .io: return "IO"
        }
    }

    var message: String {
        switch self {
        case .unknownSource: return "Source inconnue."
        case .unavailable(let detail): return "Dossier injoignable : \(detail)"
        case .badPath: return "Chemin refusé."
        case .tooLarge: return "Fichier trop volumineux."
        case .exists: return "Un élément porte déjà ce nom."
        case .io(let detail): return detail
        }
    }
}
