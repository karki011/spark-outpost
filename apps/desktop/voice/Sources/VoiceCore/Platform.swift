import CryptoKit
import Foundation

public protocol SpeechDetector: AnyObject {
    func reset()
    func probability(_ frame: [Float]) -> Float
}

public final class DecodeToken {
    private let lock = NSLock()
    private var cancelled = false
    public init() {}
    public var isCancelled: Bool { lock.withLock { cancelled } }
    func cancel() { lock.withLock { cancelled = true } }
}

public protocol SpeechModel: AnyObject {
    func makeDetector() -> SpeechDetector?
    func resetDetector()
    func probability(_ frame: [Float]) -> Float
    func transcribe(
        _ samples: [Float], language: String, hint: String, draft: Bool, token: DecodeToken?,
        done: @escaping (String) -> Void
    )
}

public protocol Platform: AnyObject {
    var sessionUnlocked: Bool { get }
    var fileInputAllowed: Bool { get }
    func status() -> HelperStatus
    func loadModel(path: String, vad: String) -> SpeechModel?
    func startInput(
        file: String?, onFrames: @escaping ([Float]) -> Void, onEnd: @escaping () -> Void
    ) -> ErrorCode?
    func stopInput()
    func startSystemAudio(
        file: String?, onFrames: @escaping ([Float]) -> Void, onState: @escaping (Bool) -> Void)
    func stopSystemAudio()
    func speak(text: String, voice: String?, done: @escaping (Bool) -> Void)
    func hush()
    func watchKeys(fn: Bool, hold: Bool, take: Bool, onKey: @escaping (KeyEvent) -> Void) -> KeyWatch?
}

public func sha256(ofFile path: String) -> String? {
    guard let handle = FileHandle(forReadingAtPath: path) else { return nil }
    defer { try? handle.close() }
    var hasher = SHA256()
    while true {
        let chunk = handle.readData(ofLength: 1 << 20)
        if chunk.isEmpty { break }
        hasher.update(data: chunk)
    }
    return hasher.finalize().map { String(format: "%02x", $0) }.joined()
}

public func cleanTranscript(_ text: String) -> String {
    let withoutTags = text.replacingOccurrences(
        of: #"\[[^\]]*\]|\([^)]*\)|\*[^*]*\*"#, with: " ", options: .regularExpression)
    return withoutTags
        .split(whereSeparator: { $0.isWhitespace })
        .joined(separator: " ")
}
