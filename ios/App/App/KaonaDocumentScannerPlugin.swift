import Foundation
import UIKit
import Capacitor
import VisionKit
import UniformTypeIdentifiers

/// Document scanner (VisionKit, the same scanner as Notes: edge detection, perspective
/// correction, several pages) and "Save to…" export of the resulting PDF into Files
/// (iCloud Drive, On My iPhone, connected SMB servers such as the Hetzner Storage Box…).
///
/// Pages are returned to JS as JPEG base64, downscaled to `maxDimension` (long side) so the
/// bridge stays light; the PDF itself is assembled in JS with pdf-lib.
@objc(KaonaDocumentScannerPlugin)
public class KaonaDocumentScannerPlugin: CAPPlugin,
    CAPBridgedPlugin,
    VNDocumentCameraViewControllerDelegate,
    UIDocumentPickerDelegate,
    UIAdaptivePresentationControllerDelegate
{
    public let identifier = "KaonaDocumentScannerPlugin"
    public let jsName = "KaonaDocumentScanner"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "exportPdf", returnType: CAPPluginReturnPromise),
    ]

    private static let maxPages = 60
    private static let maxExportBytes = 200 * 1024 * 1024

    private var pendingScanCall: CAPPluginCall?
    private var pendingExportCall: CAPPluginCall?
    private var pendingExportTempDir: URL?
    private var scanMaxDimension: CGFloat = 2000
    private var scanQuality: CGFloat = 0.8

    private var exportRoot: URL {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("kaona-scan-export", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    override public func load() {
        super.load()
        try? FileManager.default.removeItem(at: exportRoot)
    }

    private func topPresentingViewController() -> UIViewController? {
        var vc = self.bridge?.viewController
        while let presented = vc?.presentedViewController {
            vc = presented
        }
        return vc
    }

    // MARK: - Availability

    @objc func isAvailable(_ call: CAPPluginCall) {
        call.resolve(["available": VNDocumentCameraViewController.isSupported])
    }

    // MARK: - Scan

    @objc func scan(_ call: CAPPluginCall) {
        guard VNDocumentCameraViewController.isSupported else {
            call.reject("Le scanner de documents n'est pas disponible sur cet appareil.", "UNAVAILABLE")
            return
        }
        if pendingScanCall != nil {
            call.reject("Un scan est déjà en cours.", "BUSY")
            return
        }
        let requestedMax = call.getDouble("maxDimension") ?? 2000
        scanMaxDimension = CGFloat(min(max(requestedMax, 800), 4000))
        let requestedQuality = call.getDouble("quality") ?? 0.8
        scanQuality = CGFloat(min(max(requestedQuality, 0.4), 0.95))

        pendingScanCall = call
        call.keepAlive = true
        DispatchQueue.main.async {
            guard let presenter = self.topPresentingViewController() else {
                self.finishScan(reject: "Impossible d'ouvrir le scanner.", code: "NO_VIEW")
                return
            }
            let scanner = VNDocumentCameraViewController()
            scanner.delegate = self
            scanner.modalPresentationStyle = .fullScreen
            presenter.present(scanner, animated: true)
        }
    }

    public func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
        let pageCount = min(scan.pageCount, Self.maxPages)
        let maxDim = scanMaxDimension
        let quality = scanQuality
        // Read the images before dismissing: the scan object is only valid during this callback
        var images: [UIImage] = []
        for i in 0..<pageCount {
            images.append(scan.imageOfPage(at: i))
        }
        controller.dismiss(animated: true)
        DispatchQueue.global(qos: .userInitiated).async {
            var pages: [[String: Any]] = []
            for image in images {
                autoreleasepool {
                    let resized = Self.downscale(image, maxDimension: maxDim)
                    guard let data = resized.jpegData(compressionQuality: quality) else { return }
                    pages.append([
                        "base64": data.base64EncodedString(),
                        "width": Int(resized.size.width * resized.scale),
                        "height": Int(resized.size.height * resized.scale),
                    ])
                }
            }
            DispatchQueue.main.async {
                guard let call = self.pendingScanCall else { return }
                self.pendingScanCall = nil
                call.keepAlive = false
                call.resolve([
                    "cancelled": false,
                    "pages": pages,
                    "truncated": scan.pageCount > Self.maxPages,
                ])
            }
        }
    }

    public func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
        controller.dismiss(animated: true)
        guard let call = pendingScanCall else { return }
        pendingScanCall = nil
        call.keepAlive = false
        call.resolve(["cancelled": true, "pages": []])
    }

    public func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: Error) {
        controller.dismiss(animated: true)
        finishScan(reject: error.localizedDescription, code: "SCAN_FAILED")
    }

    private func finishScan(reject message: String, code: String) {
        guard let call = pendingScanCall else { return }
        pendingScanCall = nil
        call.keepAlive = false
        call.reject(message, code)
    }

    private static func downscale(_ image: UIImage, maxDimension: CGFloat) -> UIImage {
        let pixelW = image.size.width * image.scale
        let pixelH = image.size.height * image.scale
        let longSide = max(pixelW, pixelH)
        let ratio = longSide > maxDimension ? maxDimension / longSide : 1
        let target = CGSize(width: floor(pixelW * ratio), height: floor(pixelH * ratio))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: target, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: target))
        }
    }

    // MARK: - Export ("Save to…" in Files)

    @objc func exportPdf(_ call: CAPPluginCall) {
        guard let base64 = call.getString("base64"), let data = Data(base64Encoded: base64) else {
            call.reject("PDF manquant.", "BAD_INPUT")
            return
        }
        guard data.count <= Self.maxExportBytes else {
            call.reject("PDF trop volumineux.", "TOO_LARGE")
            return
        }
        if pendingExportCall != nil {
            call.reject("Un enregistrement est déjà en cours.", "BUSY")
            return
        }
        let fileName = Self.sanitizedPdfName(call.getString("fileName") ?? "Scan.pdf")

        // One private temp folder per export, so the name shown in Files is exactly fileName
        let dir = exportRoot.appendingPathComponent(UUID().uuidString, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let fileURL = dir.appendingPathComponent(fileName)
            try data.write(to: fileURL, options: .atomic)
            pendingExportTempDir = dir
            pendingExportCall = call
            call.keepAlive = true
            DispatchQueue.main.async {
                guard let presenter = self.topPresentingViewController() else {
                    self.finishExport(["saved": false])
                    return
                }
                let picker = UIDocumentPickerViewController(forExporting: [fileURL], asCopy: true)
                picker.delegate = self
                picker.presentationController?.delegate = self
                presenter.present(picker, animated: true)
            }
        } catch {
            try? FileManager.default.removeItem(at: dir)
            call.reject("Impossible de préparer le PDF : \(error.localizedDescription)", "WRITE_FAILED")
        }
    }

    public func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        finishExport(["saved": true, "name": urls.first?.lastPathComponent ?? ""])
    }

    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        finishExport(["saved": false])
    }

    public func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        finishExport(["saved": false])
    }

    private func finishExport(_ result: [String: Any]) {
        if let dir = pendingExportTempDir {
            try? FileManager.default.removeItem(at: dir)
            pendingExportTempDir = nil
        }
        guard let call = pendingExportCall else { return }
        pendingExportCall = nil
        call.keepAlive = false
        call.resolve(result)
    }

    /// Keeps a plain file name: no path separators or control characters, always ends in .pdf.
    static func sanitizedPdfName(_ raw: String) -> String {
        let forbidden = CharacterSet(charactersIn: "/\\:?%*|\"<>").union(.controlCharacters).union(.newlines)
        var name = raw.components(separatedBy: forbidden).joined(separator: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        while name.hasPrefix(".") || name.hasPrefix(" ") { name.removeFirst() }
        if name.isEmpty { name = "Scan" }
        if !name.lowercased().hasSuffix(".pdf") { name += ".pdf" }
        if name.count > 120 { name = String(name.prefix(116)) + ".pdf" }
        return name
    }
}
