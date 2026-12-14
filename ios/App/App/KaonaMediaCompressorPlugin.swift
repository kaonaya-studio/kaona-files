import Foundation
import UIKit
import Capacitor
import Photos
import PhotosUI
import AVFoundation
import ImageIO
import UniformTypeIdentifiers

@objc(KaonaMediaCompressorPlugin)
public class KaonaMediaCompressorPlugin: CAPPlugin,
    CAPBridgedPlugin,
    PHPickerViewControllerDelegate,
    UIDocumentPickerDelegate,
    UIAdaptivePresentationControllerDelegate
{
    public let identifier = "KaonaMediaCompressorPlugin"
    public let jsName = "KaonaMediaCompressor"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pickPhotosAndVideos", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pickFiles", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "compressMedia", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveToPhotos", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareFiles", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readFileBase64", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cleanupTempFiles", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stripPhotoMetadata", returnType: CAPPluginReturnPromise),
    ]

    private var pendingPickerCall: CAPPluginCall?
    private let workQueue = DispatchQueue(label: "fr.lucasmoreau.kaona.files.media", qos: .userInitiated)

    private var mediaCacheRoot: URL {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("kaona-media-compressor", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    override public func load() {
        super.load()
        try? FileManager.default.removeItem(at: self.mediaCacheRoot)
    }

    private func isConfinedToMediaCache(_ url: URL) -> Bool {
        let standardized = url.standardizedFileURL.resolvingSymlinksInPath()
        let root = mediaCacheRoot.standardizedFileURL.resolvingSymlinksInPath()
        return standardized.path.hasPrefix(root.path)
    }

    private func topPresentingViewController() -> UIViewController? {
        var vc = self.bridge?.viewController
        while let presented = vc?.presentedViewController {
            vc = presented
        }
        return vc
    }

    // MARK: - Pick Photos & Videos from iPhone Camera Roll (PHPickerViewController)

    @objc func pickPhotosAndVideos(_ call: CAPPluginCall) {
        let allowMultiple = call.getBool("allowMultiple") ?? true
        let mediaFilter = call.getString("mediaFilter") ?? "all"

        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            guard let presenter = self.topPresentingViewController() else {
                call.reject("Unable to present iOS Photos picker.")
                return
            }

            if let stale = self.pendingPickerCall {
                stale.resolve(["canceled": true, "items": []])
                self.pendingPickerCall = nil
            }
            self.pendingPickerCall = call

            var config = PHPickerConfiguration(photoLibrary: .shared())
            config.selectionLimit = allowMultiple ? 0 : 1
            config.preferredAssetRepresentationMode = .current

            switch mediaFilter {
            case "images":
                config.filter = .images
            case "videos":
                config.filter = .videos
            default:
                config.filter = .any(of: [.images, .videos])
            }

            let picker = PHPickerViewController(configuration: config)
            picker.delegate = self
            picker.presentationController?.delegate = self
            presenter.present(picker, animated: true)
        }
    }

    public func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        if let call = pendingPickerCall {
            pendingPickerCall = nil
            call.resolve(["canceled": true, "items": []])
        }
    }

    public func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard let call = pendingPickerCall else { return }
        pendingPickerCall = nil

        if results.isEmpty {
            call.resolve(["canceled": true, "items": []])
            return
        }

        let inDir = mediaCacheRoot.appendingPathComponent("in", isDirectory: true)
        try? FileManager.default.createDirectory(at: inDir, withIntermediateDirectories: true)

        let group = DispatchGroup()
        let lock = NSLock()
        var orderedItems = Array<[String: Any]?>(repeating: nil, count: results.count)

        for (index, result) in results.enumerated() {
            let provider = result.itemProvider
            let isVideo = provider.hasItemConformingToTypeIdentifier(UTType.movie.identifier)
                || provider.hasItemConformingToTypeIdentifier(UTType.video.identifier)
            let isImage = !isVideo && provider.hasItemConformingToTypeIdentifier(UTType.image.identifier)

            guard isVideo || isImage else { continue }
            let targetType = isVideo ? UTType.movie.identifier : UTType.image.identifier

            group.enter()
            provider.loadFileRepresentation(forTypeIdentifier: targetType) { [weak self] tempUrl, _ in
                defer { group.leave() }
                guard let self = self, let tempUrl = tempUrl else { return }

                let rawName = tempUrl.lastPathComponent.isEmpty
                    ? (isVideo ? "video.mov" : "photo.jpg")
                    : tempUrl.lastPathComponent
                let itemId = "media_\(UUID().uuidString.prefix(8))"
                let destUrl = inDir.appendingPathComponent("\(itemId)_\(rawName)")
                try? FileManager.default.removeItem(at: destUrl)

                do {
                    try FileManager.default.copyItem(at: tempUrl, to: destUrl)
                } catch {
                    return
                }

                let info = self.inspectMediaFile(
                    id: itemId,
                    url: destUrl,
                    kind: isVideo ? "video" : "image",
                    displayName: provider.suggestedName.flatMap { suggested in
                        let ext = destUrl.pathExtension
                        return ext.isEmpty ? suggested : "\(suggested).\(ext)"
                    } ?? rawName
                )

                lock.lock()
                orderedItems[index] = info
                lock.unlock()
            }
        }

        group.notify(queue: .main) {
            let compacted = orderedItems.compactMap { $0 }
            call.resolve([
                "canceled": compacted.isEmpty,
                "items": compacted,
            ])
        }
    }

    // MARK: - Pick Photos & Videos from iOS Files / iCloud Drive (UIDocumentPickerViewController)

    @objc func pickFiles(_ call: CAPPluginCall) {
        let allowMultiple = call.getBool("allowMultiple") ?? true
        let mediaFilter = call.getString("mediaFilter") ?? "all"

        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            guard let presenter = self.topPresentingViewController() else {
                call.reject("Unable to present Files picker.")
                return
            }

            if let stale = self.pendingPickerCall {
                stale.resolve(["canceled": true, "items": []])
                self.pendingPickerCall = nil
            }
            self.pendingPickerCall = call

            let contentTypes: [UTType]
            switch mediaFilter {
            case "images":
                contentTypes = [.image]
            case "audio":
                contentTypes = [.audio]
            default:
                contentTypes = [.image, .movie, .video, .audio, .audiovisualContent]
            }
            let picker = UIDocumentPickerViewController(
                forOpeningContentTypes: contentTypes,
                asCopy: true
            )
            picker.allowsMultipleSelection = allowMultiple
            picker.delegate = self
            picker.presentationController?.delegate = self
            presenter.present(picker, animated: true)
        }
    }

    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        if let call = pendingPickerCall {
            pendingPickerCall = nil
            call.resolve(["canceled": true, "items": []])
        }
    }

    public func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let call = pendingPickerCall else { return }
        pendingPickerCall = nil

        if urls.isEmpty {
            call.resolve(["canceled": true, "items": []])
            return
        }

        workQueue.async { [weak self] in
            guard let self = self else { return }
            let inDir = self.mediaCacheRoot.appendingPathComponent("in", isDirectory: true)
            try? FileManager.default.createDirectory(at: inDir, withIntermediateDirectories: true)

            var items: [[String: Any]] = []
            for url in urls {
                let accessed = url.startAccessingSecurityScopedResource()
                defer {
                    if accessed { url.stopAccessingSecurityScopedResource() }
                }

                let ext = url.pathExtension.lowercased()
                let isVideo = UTType(filenameExtension: ext)?.conforms(to: .movie) == true
                    || UTType(filenameExtension: ext)?.conforms(to: .video) == true
                    || ["mp4", "mov", "m4v", "avi", "mkv", "webm", "3gp"].contains(ext)
                let isAudio = !isVideo && (UTType(filenameExtension: ext)?.conforms(to: .audio) == true
                    || ["mp3", "m4a", "aac", "wav", "aif", "aiff", "caf", "flac"].contains(ext))

                let itemId = "media_\(UUID().uuidString.prefix(8))"
                let rawName = url.lastPathComponent.isEmpty ? (isVideo ? "video.mov" : "image.jpg") : url.lastPathComponent
                let destUrl = inDir.appendingPathComponent("\(itemId)_\(rawName)")
                try? FileManager.default.removeItem(at: destUrl)
                do {
                    try FileManager.default.copyItem(at: url, to: destUrl)
                } catch {
                    continue
                }

                items.append(
                    self.inspectMediaFile(
                        id: itemId,
                        url: destUrl,
                        kind: isVideo ? "video" : (isAudio ? "audio" : "image"),
                        displayName: rawName
                    )
                )
            }

            DispatchQueue.main.async {
                call.resolve([
                    "canceled": items.isEmpty,
                    "items": items,
                ])
            }
        }
    }

    // MARK: - Media Inspection & Thumbnail Generation

    private func inspectMediaFile(id: String, url: URL, kind: String, displayName: String) -> [String: Any] {
        let sizeBytes = (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? NSNumber)?.intValue ?? 0
        var width = 0
        var height = 0
        var durationSec: Double? = nil
        var thumbnailDataUrl = ""

        if kind == "audio" {
            let asset = AVURLAsset(url: url)
            let secs = CMTimeGetSeconds(asset.duration)
            if secs.isFinite && secs > 0 {
                durationSec = (secs * 10.0).rounded() / 10.0
            }
        } else if kind == "video" {
            let asset = AVURLAsset(url: url)
            let secs = CMTimeGetSeconds(asset.duration)
            if secs.isFinite && secs > 0 {
                durationSec = (secs * 10.0).rounded() / 10.0
            }
            if let track = asset.tracks(withMediaType: .video).first {
                let rect = CGRect(origin: .zero, size: track.naturalSize).applying(track.preferredTransform)
                width = Int(abs(rect.width).rounded())
                height = Int(abs(rect.height).rounded())
            }
            let generator = AVAssetImageGenerator(asset: asset)
            generator.appliesPreferredTrackTransform = true
            generator.maximumSize = CGSize(width: 240, height: 240)
            if let cgThumb = try? generator.copyCGImage(at: CMTime(seconds: min(0.5, (durationSec ?? 0) * 0.25), preferredTimescale: 600), actualTime: nil),
               let jpeg = UIImage(cgImage: cgThumb).jpegData(compressionQuality: 0.72) {
                thumbnailDataUrl = "data:image/jpeg;base64,\(jpeg.base64EncodedString())"
            }
        } else {
            if let src = CGImageSourceCreateWithURL(url as CFURL, nil) {
                if let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any] {
                    let rawW = (props[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue ?? 0
                    let rawH = (props[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue ?? 0
                    let orient = (props[kCGImagePropertyOrientation] as? NSNumber)?.intValue ?? 1
                    if orient >= 5 && orient <= 8 {
                        width = rawH
                        height = rawW
                    } else {
                        width = rawW
                        height = rawH
                    }
                }
                let thumbOpts: [CFString: Any] = [
                    kCGImageSourceCreateThumbnailFromImageAlways: true,
                    kCGImageSourceCreateThumbnailWithTransform: true,
                    kCGImageSourceThumbnailMaxPixelSize: 240,
                ]
                if let cgThumb = CGImageSourceCreateThumbnailAtIndex(src, 0, thumbOpts as CFDictionary),
                   let jpeg = UIImage(cgImage: cgThumb).jpegData(compressionQuality: 0.72) {
                    thumbnailDataUrl = "data:image/jpeg;base64,\(jpeg.base64EncodedString())"
                }
            }
        }

        var result: [String: Any] = [
            "id": id,
            "fileName": displayName,
            "kind": kind,
            "localPath": url.path,
            "originalBytes": sizeBytes,
            "width": width,
            "height": height,
            "thumbnailDataUrl": thumbnailDataUrl,
        ]
        if let dur = durationSec {
            result["durationSec"] = dur
        }
        return result
    }

    // MARK: - Native Hardware-Accelerated Compression

    @objc func compressMedia(_ call: CAPPluginCall) {
        guard let localPath = call.getString("localPath"), !localPath.isEmpty else {
            call.reject("Missing localPath parameter.")
            return
        }
        let itemId = call.getString("id") ?? UUID().uuidString
        let kind = call.getString("kind") ?? "image"
        let inputUrl = URL(fileURLWithPath: localPath)
        guard isConfinedToMediaCache(inputUrl) else {
            call.reject("Security violation: path is outside media cache.")
            return
        }

        guard FileManager.default.fileExists(atPath: inputUrl.path) else {
            call.reject("Source media file not found.")
            return
        }

        if kind == "audio" {
            let audioPreset = call.getString("audioPreset") ?? "balanced"
            compressAudioNative(call: call, itemId: itemId, inputUrl: inputUrl, presetKey: audioPreset)
        } else if kind == "video" {
            let videoPreset = call.getString("videoPreset") ?? "balanced"
            let preferHevc = call.getBool("preferHevc") ?? false
            // Same "No GPS/EXIF" setting as photos: the position is not written into the video
            let stripLocation = call.getBool("stripExif") ?? true
            compressVideoNative(
                call: call,
                itemId: itemId,
                inputUrl: inputUrl,
                presetKey: videoPreset,
                preferHevc: preferHevc,
                stripLocation: stripLocation
            )
        } else {
            let quality = call.getDouble("imageQuality") ?? 0.72
            let maxDimension = call.getInt("imageMaxDimension") ?? 1920
            let outputFormat = call.getString("imageFormat") ?? "jpeg"
            let stripExif = call.getBool("stripExif") ?? true
            compressImageNative(
                call: call,
                itemId: itemId,
                inputUrl: inputUrl,
                quality: quality,
                maxDimension: maxDimension,
                outputFormat: outputFormat,
                stripExif: stripExif
            )
        }
    }

    private func compressImageNative(
        call: CAPPluginCall,
        itemId: String,
        inputUrl: URL,
        quality: Double,
        maxDimension: Int,
        outputFormat: String,
        stripExif: Bool
    ) {
        workQueue.async { [weak self] in
            guard let self = self else { return }
            self.notifyListeners("compressionProgress", data: ["id": itemId, "progress": 15])

            guard let src = CGImageSourceCreateWithURL(inputUrl as CFURL, nil) else {
                DispatchQueue.main.async { call.reject("Unable to read image file.") }
                return
            }

            let rawProps = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any] ?? [:]
            let rawW = (rawProps[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue ?? 0
            let rawH = (rawProps[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue ?? 0
            let orient = (rawProps[kCGImagePropertyOrientation] as? NSNumber)?.intValue ?? 1
            let origW = (orient >= 5 && orient <= 8) ? rawH : rawW
            let origH = (orient >= 5 && orient <= 8) ? rawW : rawH
            let longestEdge = max(origW, origH, 1)

            let targetLongest = maxDimension > 0 ? min(maxDimension, longestEdge) : longestEdge
            let decodeOpts: [CFString: Any] = [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: targetLongest,
                kCGImageSourceShouldCacheImmediately: true,
            ]

            guard let cgImage = CGImageSourceCreateThumbnailAtIndex(src, 0, decodeOpts as CFDictionary) else {
                DispatchQueue.main.async { call.reject("Unable to decode image.") }
                return
            }

            self.notifyListeners("compressionProgress", data: ["id": itemId, "progress": 60])

            let outDir = self.mediaCacheRoot.appendingPathComponent("out", isDirectory: true)
            try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)

            let supportedTypes = (CGImageDestinationCopyTypeIdentifiers() as? [String]) ?? []
            let wantHeic = outputFormat.lowercased() == "heic" && supportedTypes.contains(UTType.heic.identifier)
            let destType = wantHeic ? UTType.heic.identifier : UTType.jpeg.identifier
            let ext = wantHeic ? "heic" : "jpg"

            let baseName = inputUrl.deletingPathExtension().lastPathComponent
            let outUrl = outDir.appendingPathComponent("\(baseName)_kaona.\(ext)")
            try? FileManager.default.removeItem(at: outUrl)

            let clampedQ = max(0.15, min(0.95, quality))
            var destProps: [CFString: Any] = [
                kCGImageDestinationLossyCompressionQuality: clampedQ,
                kCGImagePropertyOrientation: 1,
            ]

            if !stripExif {
                for (k, v) in rawProps {
                    if k != kCGImagePropertyOrientation && k != kCGImagePropertyPixelWidth && k != kCGImagePropertyPixelHeight {
                        destProps[k] = v
                    }
                }
                destProps[kCGImageDestinationLossyCompressionQuality] = clampedQ
                destProps[kCGImagePropertyOrientation] = 1
            }

            guard let dest = CGImageDestinationCreateWithURL(outUrl as CFURL, destType as CFString, 1, nil) else {
                DispatchQueue.main.async { call.reject("Unable to initialize image encoder.") }
                return
            }

            CGImageDestinationAddImage(dest, cgImage, destProps as CFDictionary)
            guard CGImageDestinationFinalize(dest) else {
                DispatchQueue.main.async { call.reject("Image compression failed.") }
                return
            }

            let outSize = (try? FileManager.default.attributesOfItem(atPath: outUrl.path)[.size] as? NSNumber)?.intValue ?? 0
            let previewThumbOpts: [CFString: Any] = [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: 320,
            ]
            var outThumb = ""
            if let outSrc = CGImageSourceCreateWithURL(outUrl as CFURL, nil),
               let cgOutThumb = CGImageSourceCreateThumbnailAtIndex(outSrc, 0, previewThumbOpts as CFDictionary),
               let jpegThumb = UIImage(cgImage: cgOutThumb).jpegData(compressionQuality: 0.72) {
                outThumb = "data:image/jpeg;base64,\(jpegThumb.base64EncodedString())"
            }

            self.notifyListeners("compressionProgress", data: ["id": itemId, "progress": 100])

            DispatchQueue.main.async {
                call.resolve([
                    "outputPath": outUrl.path,
                    "outputFileName": outUrl.lastPathComponent,
                    "mimeType": wantHeic ? "image/heic" : "image/jpeg",
                    "compressedBytes": outSize,
                    "width": cgImage.width,
                    "height": cgImage.height,
                    "thumbnailDataUrl": outThumb,
                ])
            }
        }
    }

    private func compressVideoNative(
        call: CAPPluginCall,
        itemId: String,
        inputUrl: URL,
        presetKey: String,
        preferHevc: Bool,
        stripLocation: Bool
    ) {
        let asset = AVURLAsset(url: inputUrl)
        let compatible = AVAssetExportSession.exportPresets(compatibleWith: asset)

        let candidates: [String]
        switch presetKey {
        case "compact", "whatsapp":
            candidates = [
                AVAssetExportPreset960x540,
                AVAssetExportPreset640x480,
                AVAssetExportPresetMediumQuality,
                AVAssetExportPresetLowQuality,
            ]
        case "high":
            if preferHevc {
                candidates = [
                    AVAssetExportPresetHEVC1920x1080,
                    AVAssetExportPreset1920x1080,
                    AVAssetExportPresetHEVCHighestQuality,
                    AVAssetExportPresetHighestQuality,
                ]
            } else {
                candidates = [
                    AVAssetExportPreset1920x1080,
                    AVAssetExportPresetHighestQuality,
                    AVAssetExportPresetMediumQuality,
                ]
            }
        default: // "balanced" (720p HD)
            if preferHevc {
                candidates = [
                    AVAssetExportPreset1280x720,
                    AVAssetExportPresetHEVC1920x1080,
                    AVAssetExportPresetMediumQuality,
                ]
            } else {
                candidates = [
                    AVAssetExportPreset1280x720,
                    AVAssetExportPresetMediumQuality,
                    AVAssetExportPreset960x540,
                ]
            }
        }

        guard let chosenPreset = candidates.first(where: { compatible.contains($0) }) ?? compatible.first,
              let exportSession = AVAssetExportSession(asset: asset, presetName: chosenPreset)
        else {
            call.reject("No compatible hardware video export preset available for this file.")
            return
        }

        let outDir = mediaCacheRoot.appendingPathComponent("out", isDirectory: true)
        try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)

        let fileType: AVFileType = exportSession.supportedFileTypes.contains(.mp4) ? .mp4 : (exportSession.supportedFileTypes.first ?? .mov)
        let ext = fileType == .mp4 ? "mp4" : "mov"
        let baseName = inputUrl.deletingPathExtension().lastPathComponent
        let outUrl = outDir.appendingPathComponent("\(baseName)_kaona.\(ext)")
        try? FileManager.default.removeItem(at: outUrl)

        exportSession.outputURL = outUrl
        exportSession.outputFileType = fileType
        exportSession.shouldOptimizeForNetworkUse = true
        if stripLocation {
            // Drops the position and the device identifiers, and writes no source metadata at all
            exportSession.metadataItemFilter = AVMetadataItemFilter.forSharing()
            exportSession.metadata = []
        }

        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            self.notifyListeners("compressionProgress", data: ["id": itemId, "progress": 2])

            let timer = Timer.scheduledTimer(withTimeInterval: 0.15, repeats: true) { [weak self, weak exportSession] t in
                guard let self = self, let session = exportSession else {
                    t.invalidate()
                    return
                }
                let pct = max(2, min(99, Int((session.progress * 100.0).rounded())))
                self.notifyListeners("compressionProgress", data: ["id": itemId, "progress": pct])
            }

            exportSession.exportAsynchronously { [weak self] in
                DispatchQueue.main.async {
                    timer.invalidate()
                    guard let self = self else { return }

                    switch exportSession.status {
                    case .completed:
                        self.workQueue.async {
                            let outAsset = AVURLAsset(url: outUrl)
                            // Re-read the exported file: any position left means it is refused, never declared clean
                            if stripLocation && KaonaMediaCompressorPlugin.assetHasLocation(outAsset) {
                                try? FileManager.default.removeItem(at: outUrl)
                                DispatchQueue.main.async {
                                    call.reject("Une position reste dans cette vidéo : elle n'a pas été enregistrée.", "LOCATION_LEFT")
                                }
                                return
                            }
                            let outSize = (try? FileManager.default.attributesOfItem(atPath: outUrl.path)[.size] as? NSNumber)?.intValue ?? 0
                            var outW = 0
                            var outH = 0
                            if let track = outAsset.tracks(withMediaType: .video).first {
                                let rect = CGRect(origin: .zero, size: track.naturalSize).applying(track.preferredTransform)
                                outW = Int(abs(rect.width).rounded())
                                outH = Int(abs(rect.height).rounded())
                            }
                            self.notifyListeners("compressionProgress", data: ["id": itemId, "progress": 100])
                            DispatchQueue.main.async {
                                call.resolve([
                                    "outputPath": outUrl.path,
                                    "outputFileName": outUrl.lastPathComponent,
                                    "mimeType": fileType == .mp4 ? "video/mp4" : "video/quicktime",
                                    "compressedBytes": outSize,
                                    "width": outW,
                                    "height": outH,
                                    "presetUsed": chosenPreset,
                                ])
                            }
                        }
                    case .cancelled:
                        call.reject("Video compression canceled.")
                    default:
                        let msg = exportSession.error?.localizedDescription ?? "Hardware video compression failed."
                        call.reject(msg)
                    }
                }
            }
        }
    }

    /// A position in any metadata of the file: common key "location", QuickTime ISO 6709
    /// (mdta/com.apple.quicktime.location.ISO6709), the ©xyz atom (udta/%A9xyz), at file or track level.
    private static func assetHasLocation(_ asset: AVAsset) -> Bool {
        var items = asset.metadata + asset.commonMetadata
        for format in asset.availableMetadataFormats {
            items += asset.metadata(forFormat: format)
        }
        for track in asset.tracks {
            items += track.metadata + track.commonMetadata
        }
        for item in items {
            if item.commonKey == .commonKeyLocation { return true }
            let identifier = (item.identifier?.rawValue ?? "").lowercased()
            let key = ((item.key as? String) ?? "").lowercased()
            if identifier.contains("location") || identifier.contains("xyz") || key.contains("location") || key.contains("xyz") {
                return true
            }
        }
        return false
    }

    // MARK: - Audio to AAC (.m4a), AVAssetReader → AVAssetWriter

    private func compressAudioNative(call: CAPPluginCall, itemId: String, inputUrl: URL, presetKey: String) {
        workQueue.async { [weak self] in
            guard let self = self else { return }
            let asset = AVURLAsset(url: inputUrl)
            guard let track = asset.tracks(withMediaType: .audio).first else {
                DispatchQueue.main.async { call.reject("No audio track in this file.") }
                return
            }

            var channels = 2
            var sourceRate = 44_100.0
            if let first = track.formatDescriptions.first {
                let desc = first as! CMAudioFormatDescription
                if let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(desc)?.pointee {
                    channels = max(1, min(2, Int(asbd.mChannelsPerFrame)))
                    if asbd.mSampleRate > 0 { sourceRate = asbd.mSampleRate }
                }
            }
            let outRate: Double = sourceRate >= 48_000 ? 48_000 : (sourceRate >= 44_100 ? 44_100 : max(22_050, sourceRate))
            let stereoBitrate: Int
            switch presetKey {
            case "compact": stereoBitrate = 64_000
            case "high": stereoBitrate = 192_000
            default: stereoBitrate = 128_000
            }
            let bitrate = channels == 1 ? max(32_000, stereoBitrate / 2) : stereoBitrate

            let outDir = self.mediaCacheRoot.appendingPathComponent("out", isDirectory: true)
            try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
            let baseName = inputUrl.deletingPathExtension().lastPathComponent
            let outUrl = outDir.appendingPathComponent("\(baseName)_kaona.m4a")
            try? FileManager.default.removeItem(at: outUrl)

            let reader: AVAssetReader
            let writer: AVAssetWriter
            do {
                reader = try AVAssetReader(asset: asset)
                writer = try AVAssetWriter(outputURL: outUrl, fileType: .m4a)
            } catch {
                DispatchQueue.main.async { call.reject(error.localizedDescription) }
                return
            }
            let pcmSettings: [String: Any] = [
                AVFormatIDKey: kAudioFormatLinearPCM,
                AVSampleRateKey: outRate,
                AVNumberOfChannelsKey: channels,
                AVLinearPCMBitDepthKey: 16,
                AVLinearPCMIsFloatKey: false,
                AVLinearPCMIsBigEndianKey: false,
                AVLinearPCMIsNonInterleaved: false,
            ]
            let readerOutput = AVAssetReaderTrackOutput(track: track, outputSettings: pcmSettings)
            readerOutput.alwaysCopiesSampleData = false
            guard reader.canAdd(readerOutput) else {
                DispatchQueue.main.async { call.reject("Unable to read this audio file.") }
                return
            }
            reader.add(readerOutput)

            let aacSettings: [String: Any] = [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: outRate,
                AVNumberOfChannelsKey: channels,
                AVEncoderBitRateKey: bitrate,
            ]
            let input = AVAssetWriterInput(mediaType: .audio, outputSettings: aacSettings)
            input.expectsMediaDataInRealTime = false
            guard writer.canAdd(input) else {
                DispatchQueue.main.async { call.reject("Unable to encode AAC with these settings.") }
                return
            }
            writer.add(input)

            guard writer.startWriting(), reader.startReading() else {
                let msg = writer.error?.localizedDescription ?? reader.error?.localizedDescription ?? "Audio compression failed."
                DispatchQueue.main.async { call.reject(msg) }
                return
            }
            writer.startSession(atSourceTime: .zero)
            self.notifyListeners("compressionProgress", data: ["id": itemId, "progress": 2])

            let totalSecs = max(0.1, CMTimeGetSeconds(asset.duration))
            let audioQueue = DispatchQueue(label: "fr.lucasmoreau.kaona.files.media.audio")
            var finished = false
            var lastPct = 2

            func finish(_ ok: Bool, _ message: String?) {
                if finished { return }
                finished = true
                if !ok {
                    reader.cancelReading()
                    writer.cancelWriting()
                    try? FileManager.default.removeItem(at: outUrl)
                    DispatchQueue.main.async { call.reject(message ?? "Audio compression failed.") }
                    return
                }
                input.markAsFinished()
                writer.finishWriting {
                    if writer.status != .completed {
                        try? FileManager.default.removeItem(at: outUrl)
                        DispatchQueue.main.async { call.reject(writer.error?.localizedDescription ?? "Audio compression failed.") }
                        return
                    }
                    let outSize = (try? FileManager.default.attributesOfItem(atPath: outUrl.path)[.size] as? NSNumber)?.intValue ?? 0
                    self.notifyListeners("compressionProgress", data: ["id": itemId, "progress": 100])
                    DispatchQueue.main.async {
                        call.resolve([
                            "outputPath": outUrl.path,
                            "outputFileName": outUrl.lastPathComponent,
                            "mimeType": "audio/mp4",
                            "compressedBytes": outSize,
                            "width": 0,
                            "height": 0,
                        ])
                    }
                }
            }

            input.requestMediaDataWhenReady(on: audioQueue) {
                while input.isReadyForMoreMediaData && !finished {
                    guard let buffer = readerOutput.copyNextSampleBuffer() else {
                        if reader.status == .failed {
                            finish(false, reader.error?.localizedDescription)
                        } else {
                            finish(true, nil)
                        }
                        return
                    }
                    if !input.append(buffer) {
                        finish(false, writer.error?.localizedDescription)
                        return
                    }
                    let secs = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(buffer))
                    let pct = max(2, min(99, Int((secs / totalSecs) * 100.0)))
                    if pct >= lastPct + 3 {
                        lastPct = pct
                        self.notifyListeners("compressionProgress", data: ["id": itemId, "progress": pct])
                    }
                }
            }
        }
    }

    // MARK: - Photo privacy: remove the position (or every metadata field) without re-encoding

    /// Text that only appears where a position is written (EXIF/XMP/IPTC names, a video's ©xyz atom).
    private static let locationMarkers: [String] = [
        "GPSLatitude", "GPSLongitude", "GpsLatitude", "GpsLongitude", "GPSPosition", "photoshop:City",
        "photoshop:State", "photoshop:Country", "Iptc4xmpCore:Location", "Iptc4xmpCore:CountryCode",
        "LocationCreated", "LocationShown", "\u{00A9}xyz",
    ]

    private static let iptcLocationKeys: [CFString] = [
        kCGImagePropertyIPTCCity, kCGImagePropertyIPTCSubLocation, kCGImagePropertyIPTCProvinceState,
        kCGImagePropertyIPTCCountryPrimaryLocationName, kCGImagePropertyIPTCCountryPrimaryLocationCode,
    ]

    private static func isLocationKey(prefix: String, name: String) -> Bool {
        let n = name.lowercased()
        if n.contains("gps") || n.contains("latitude") || n.contains("longitude") { return true }
        let p = prefix.lowercased()
        if p == "photoshop" || p.hasPrefix("iptc4xmp") || p == "iptc" {
            return ["city", "state", "country", "countrycode", "location", "sublocation", "provincestate",
                    "locationcreated", "locationshown", "worldregion"].contains(n)
        }
        return false
    }

    private static func dataContainsLocation(_ data: Data) -> Bool {
        for marker in locationMarkers {
            if let needle = marker.data(using: .isoLatin1), data.range(of: needle) != nil { return true }
        }
        return false
    }

    /// Location tag paths at the top level of the metadata tree (a structure holding a place goes whole).
    private static func locationTagPaths(_ metadata: CGImageMetadata) -> [String] {
        var found = Set<String>()
        let options = [kCGImageMetadataEnumerateRecursively: true] as CFDictionary
        CGImageMetadataEnumerateTagsUsingBlock(metadata, nil, options) { path, tag in
            let name = (CGImageMetadataTagCopyName(tag) as String?) ?? ""
            let prefix = (CGImageMetadataTagCopyPrefix(tag) as String?) ?? ""
            if isLocationKey(prefix: prefix, name: name) {
                let full = path as String
                let top = full.split(whereSeparator: { $0 == "[" || $0 == "." || $0 == "/" }).first.map(String.init) ?? full
                found.insert(top)
            }
            return true
        }
        return Array(found)
    }

    private static func hasLocation(source: CGImageSource, data: Data) -> Bool {
        let count = CGImageSourceGetCount(source)
        for i in 0..<max(count, 1) {
            if let props = CGImageSourceCopyPropertiesAtIndex(source, i, nil) as? [CFString: Any] {
                if let gps = props[kCGImagePropertyGPSDictionary] as? [CFString: Any], !gps.isEmpty { return true }
                if let iptc = props[kCGImagePropertyIPTCDictionary] as? [CFString: Any],
                   iptcLocationKeys.contains(where: { iptc[$0] != nil }) { return true }
            }
            if let meta = CGImageSourceCopyMetadataAtIndex(source, i, nil), !locationTagPaths(meta).isEmpty { return true }
        }
        return dataContainsLocation(data)
    }

    @objc func stripPhotoMetadata(_ call: CAPPluginCall) {
        guard let localPath = call.getString("localPath"), !localPath.isEmpty else {
            call.reject("Missing localPath parameter.", "BAD_INPUT")
            return
        }
        let inputUrl = URL(fileURLWithPath: localPath)
        guard isConfinedToMediaCache(inputUrl), FileManager.default.fileExists(atPath: inputUrl.path) else {
            call.reject("Security violation: path is outside media cache.", "BAD_INPUT")
            return
        }
        let all = (call.getString("mode") ?? "location") == "all"

        workQueue.async { [weak self] in
            guard let self = self else { return }
            func fail(_ message: String, _ code: String, _ cleanup: URL? = nil) {
                if let u = cleanup { try? FileManager.default.removeItem(at: u) }
                DispatchQueue.main.async { call.reject(message, code) }
            }

            guard let originalData = try? Data(contentsOf: inputUrl),
                  let src = CGImageSourceCreateWithData(originalData as CFData, nil),
                  let type = CGImageSourceGetType(src) else {
                fail("Photo illisible.", "UNREADABLE")
                return
            }
            let typeId = type as String
            let writable = (CGImageDestinationCopyTypeIdentifiers() as? [String]) ?? []
            let allowed = [UTType.jpeg.identifier, UTType.heic.identifier, UTType.heif.identifier, UTType.png.identifier]
            guard allowed.contains(typeId), writable.contains(typeId) else {
                fail("Format non pris en charge ici (JPEG, HEIC et PNG).", "UNSUPPORTED")
                return
            }
            let hadLocation = Self.hasLocation(source: src, data: originalData)

            var options: [CFString: Any] = [
                kCGImageDestinationMergeMetadata: false,
                kCGImageMetadataShouldExcludeGPS: true,
            ]
            if all {
                let meta = CGImageMetadataCreateMutable()
                if let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
                   let orientation = props[kCGImagePropertyOrientation] {
                    _ = CGImageMetadataSetValueMatchingImageProperty(
                        meta, kCGImagePropertyTIFFDictionary, kCGImagePropertyTIFFOrientation, orientation as CFTypeRef)
                }
                options[kCGImageDestinationMetadata] = meta
            } else if let existing = CGImageSourceCopyMetadataAtIndex(src, 0, nil),
                      let mutable = CGImageMetadataCreateMutableCopy(existing) {
                for path in Self.locationTagPaths(existing) {
                    _ = CGImageMetadataRemoveTagWithPath(mutable, nil, path as CFString)
                }
                options[kCGImageDestinationMetadata] = mutable
            }

            var base = inputUrl.deletingPathExtension().lastPathComponent
            if base.hasPrefix("media_"), base.count > 15 { base = String(base.dropFirst(15)) }
            let ext = inputUrl.pathExtension.isEmpty ? "jpg" : inputUrl.pathExtension
            let outName = "\(base)\(all ? " (sans métadonnées)" : " (sans position)").\(ext)"
            let outDir = self.mediaCacheRoot.appendingPathComponent("out/\(UUID().uuidString.prefix(8))", isDirectory: true)
            try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
            let outUrl = outDir.appendingPathComponent(outName)

            guard let dest = CGImageDestinationCreateWithURL(outUrl as CFURL, type, CGImageSourceGetCount(src), nil) else {
                fail("Impossible d'écrire la copie.", "IO")
                return
            }
            var cfError: Unmanaged<CFError>?
            guard CGImageDestinationCopyImageSource(dest, src, options as CFDictionary, &cfError) else {
                let msg = cfError?.takeRetainedValue().localizedDescription ?? "Impossible d'écrire la copie."
                fail(msg, "IO", outDir)
                return
            }

            // Re-read the copy: any position left means the photo is refused, never declared clean
            guard let outData = try? Data(contentsOf: outUrl),
                  let outSrc = CGImageSourceCreateWithData(outData as CFData, nil),
                  CGImageSourceGetCount(outSrc) > 0 else {
                fail("La copie est illisible.", "IO", outDir)
                return
            }
            if Self.hasLocation(source: outSrc, data: outData) {
                fail("Une position reste dans cette photo : elle n'a pas été enregistrée.", "LOCATION_LEFT", outDir)
                return
            }
            if all, let props = CGImageSourceCopyPropertiesAtIndex(outSrc, 0, nil) as? [CFString: Any] {
                let tiff = props[kCGImagePropertyTIFFDictionary] as? [CFString: Any] ?? [:]
                let exif = props[kCGImagePropertyExifDictionary] as? [CFString: Any] ?? [:]
                if tiff[kCGImagePropertyTIFFMake] != nil || tiff[kCGImagePropertyTIFFModel] != nil
                    || exif[kCGImagePropertyExifDateTimeOriginal] != nil {
                    fail("Des métadonnées restent dans cette photo : elle n'a pas été enregistrée.", "META_LEFT", outDir)
                    return
                }
            }

            let mime: String
            switch typeId {
            case UTType.png.identifier: mime = "image/png"
            case UTType.heic.identifier, UTType.heif.identifier: mime = "image/heic"
            default: mime = "image/jpeg"
            }
            DispatchQueue.main.async {
                call.resolve([
                    "outputPath": outUrl.path,
                    "outputFileName": outName,
                    "mimeType": mime,
                    "compressedBytes": outData.count,
                    "hadLocation": hadLocation,
                ])
            }
        }
    }

    // MARK: - Save Compressed Photo/Video Directly to iPhone Photos Library

    @objc func saveToPhotos(_ call: CAPPluginCall) {
        guard let outputPath = call.getString("outputPath"), !outputPath.isEmpty else {
            call.reject("Missing outputPath.")
            return
        }
        let kind = call.getString("kind") ?? "image"
        if kind == "audio" {
            call.reject("Photos ne garde pas les fichiers audio : utilisez Partager.", "UNSUPPORTED")
            return
        }
        let fileUrl = URL(fileURLWithPath: outputPath)
        guard isConfinedToMediaCache(fileUrl) else {
            call.reject("Security violation: path is outside media cache.")
            return
        }
        guard FileManager.default.fileExists(atPath: fileUrl.path) else {
            call.reject("Compressed file not found.")
            return
        }

        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else {
                DispatchQueue.main.async {
                    call.reject("Autorisation Photos requise dans Réglages > Kaona Files pour enregistrer dans la pellicule.")
                }
                return
            }

            PHPhotoLibrary.shared().performChanges({
                if kind == "video" {
                    PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: fileUrl)
                } else {
                    PHAssetChangeRequest.creationRequestForAssetFromImage(atFileURL: fileUrl)
                }
            }) { success, error in
                DispatchQueue.main.async {
                    if success {
                        call.resolve(["ok": true])
                    } else {
                        call.reject(error?.localizedDescription ?? "Failed to save to Photos.")
                    }
                }
            }
        }
    }

    // MARK: - Share / Export via Native iOS Share Sheet

    @objc func shareFiles(_ call: CAPPluginCall) {
        let paths = call.getArray("outputPaths", String.self) ?? []
        let urls = paths
            .map { URL(fileURLWithPath: $0) }
            .filter { FileManager.default.fileExists(atPath: $0.path) && self.isConfinedToMediaCache($0) }
        guard !urls.isEmpty else {
            call.reject("No compressed files found to share.")
            return
        }

        DispatchQueue.main.async { [weak self] in
            guard let self = self, let presenter = self.topPresentingViewController() else {
                call.reject("Unable to present iOS Share Sheet.")
                return
            }
            let activity = UIActivityViewController(activityItems: urls, applicationActivities: nil)
            if let popover = activity.popoverPresentationController {
                popover.sourceView = presenter.view
                popover.sourceRect = CGRect(
                    x: presenter.view.bounds.midX,
                    y: presenter.view.bounds.midY,
                    width: 1,
                    height: 1
                )
                popover.permittedArrowDirections = []
            }
            presenter.present(activity, animated: true) {
                call.resolve(["ok": true])
            }
        }
    }

    // MARK: - Read File Base64 & Cleanup

    @objc func readFileBase64(_ call: CAPPluginCall) {
        guard let path = call.getString("outputPath"), !path.isEmpty else {
            call.reject("Missing outputPath.")
            return
        }
        let url = URL(fileURLWithPath: path)
        guard isConfinedToMediaCache(url) else {
            call.reject("Security violation: path is outside media cache.")
            return
        }
        workQueue.async {
            guard let data = try? Data(contentsOf: url) else {
                DispatchQueue.main.async { call.reject("Unable to read compressed file.") }
                return
            }
            let b64 = data.base64EncodedString()
            DispatchQueue.main.async {
                call.resolve([
                    "base64": b64,
                    "sizeBytes": data.count,
                ])
            }
        }
    }

    @objc func cleanupTempFiles(_ call: CAPPluginCall) {
        let paths = call.getArray("paths", String.self)
        workQueue.async { [weak self] in
            guard let self = self else { return }
            if let paths = paths, !paths.isEmpty {
                for p in paths {
                    let u = URL(fileURLWithPath: p)
                    if self.isConfinedToMediaCache(u) {
                        try? FileManager.default.removeItem(at: u)
                    }
                }
            } else {
                try? FileManager.default.removeItem(at: self.mediaCacheRoot)
            }
            DispatchQueue.main.async {
                call.resolve(["ok": true])
            }
        }
    }
}
