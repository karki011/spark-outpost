import AppKit
import MacControlCore
import ScreenCaptureKit
import Vision

@available(macOS 14, *)
private final class WindowCapture {
    let done = DispatchSemaphore(value: 0)
    var pixels: CGImage?

    func start(pid: Int32, number: CGWindowID, bounds: CGRect) {
        SCShareableContent.getExcludingDesktopWindows(true, onScreenWindowsOnly: true) { content, _ in
            guard let window = content?.windows.first(where: { $0.windowID == number }),
                  window.owningApplication?.processID == pid,
                  window.frame.integral == bounds.integral else {
                self.done.signal()
                return
            }
            let filter = SCContentFilter(desktopIndependentWindow: window)
            let config = SCStreamConfiguration()
            config.showsCursor = false
            config.ignoreShadowsSingleWindow = true
            let ratio = min(1, 1280 / max(bounds.width, bounds.height))
            config.width = max(1, Int(bounds.width * ratio))
            config.height = max(1, Int(bounds.height * ratio))
            SCScreenshotManager.captureImage(contentFilter: filter, configuration: config) { pixels, _ in
                self.pixels = pixels
                self.done.signal()
            }
        }
    }
}

@available(macOS 14, *)
func screenImage(
    pid: Int32, number: CGWindowID, bounds: CGRect, crop: ScreenBounds?
) throws -> (jpeg: String, text: String, labels: [ScreenLabel]) {
    guard CGPreflightScreenCaptureAccess() else { throw ScreenError.recording }
    let area = try crop?.region(in: bounds) ?? CGRect(origin: .zero, size: bounds.size)
    let capture = WindowCapture()
    capture.start(pid: pid, number: number, bounds: bounds)
    guard capture.done.wait(timeout: .now() + .seconds(5)) == .success, let image = capture.pixels else {
        throw ScreenError.unavailable
    }
    return try recognizeScreen(image, area: area, bounds: bounds)
}

func recognizeScreen(_ image: CGImage, area: CGRect, bounds: CGRect) throws -> (jpeg: String, text: String, labels: [ScreenLabel]) {
    let xRatio = CGFloat(image.width) / bounds.width
    let yRatio = CGFloat(image.height) / bounds.height
    let left = ceil(area.minX * xRatio)
    let top = ceil(area.minY * yRatio)
    let rect = CGRect(
        x: left, y: top,
        width: floor(area.maxX * xRatio) - left,
        height: floor(area.maxY * yRatio) - top
    )
    guard !rect.isEmpty, let pixels = image.cropping(to: rect),
          let jpeg = NSBitmapImageRep(cgImage: pixels).representation(
            using: .jpeg, properties: [.compressionFactor: 0.86]
          ), jpeg.count <= 1_250_000 else { throw ScreenError.unavailable }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    try VNImageRequestHandler(cgImage: pixels).perform([request])
    let labels = (request.results ?? []).compactMap { observation -> ScreenLabel? in
        guard let best = observation.topCandidates(1).first else { return nil }
        let box = observation.boundingBox
        let region = CGRect(
            x: bounds.minX + (left + box.minX * rect.width) / xRatio,
            y: bounds.minY + (top + (1 - box.maxY) * rect.height) / yRatio,
            width: box.width * rect.width / xRatio, height: box.height * rect.height / yRatio
        )
        return ScreenLabel(text: best.string, rect: region, confidence: best.confidence)
    }
    let text = labels.map { $0.text }.joined(separator: "\n")
    return (jpeg.base64EncodedString(), text, labels)
}
