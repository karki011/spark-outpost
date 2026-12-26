import ApplicationServices
import Foundation
import VoiceCore

func fnSetting() -> String {
    CFPreferencesAppSynchronize("com.apple.HIToolbox" as CFString)
    CFPreferencesAppSynchronize("com.apple.assistant.support" as CFString)
    let usage = CFPreferencesCopyAppValue("AppleFnUsageType" as CFString, "com.apple.HIToolbox" as CFString) as? Int
    let dictation = CFPreferencesCopyAppValue("Dictation Enabled" as CFString, "com.apple.assistant.support" as CFString) as? Bool ?? false
    switch usage {
    case 0: return dictation ? "dictation" : "free"
    case 1: return "input_source"
    case 3: return "dictation"
    default: return "emoji"
    }
}

func currentArch() -> String {
    #if arch(arm64)
    return "arm64"
    #else
    return "x64"
    #endif
}

final class RealPlatform: Platform {
    var sessionUnlocked: Bool {
        guard let session = CGSessionCopyCurrentDictionary() as? [String: Any],
              session[kCGSessionOnConsoleKey] as? Bool == true,
              session[kCGSessionLoginDoneKey] as? Bool == true else { return false }
        return session["CGSSessionScreenIsLocked"] as? Bool != true
    }

    let fileInputAllowed: Bool
    private let queue: DispatchQueue
    private let microphone = Microphone()
    private let fileInput = FileInput()
    private let systemAudio = SystemAudio()
    private let systemFile = FileInput()
    private let keys = KeyMonitor()
    private var speaker: Speaker?
    private var language = "en"

    init(queue: DispatchQueue, fileInputAllowed: Bool) {
        self.queue = queue
        self.fileInputAllowed = fileInputAllowed
    }

    func status() -> HelperStatus {
        var result = HelperStatus(
            mic: Microphone.permission(), inputMonitoring: KeyMonitor.allowed(), model: false,
            fnSetting: fnSetting(), arch: currentArch(), systemAudio: SystemAudio.supported,
            accessibility: AXIsProcessTrusted())
        result.fnWatching = DispatchQueue.main.sync { keys.active }
        return result
    }

    func loadModel(path: String, vad: String) -> SpeechModel? {
        Transcriber(path: path, vad: vad, reply: queue)
    }

    func startInput(
        file: String?, onFrames: @escaping ([Float]) -> Void, onEnd: @escaping () -> Void
    ) -> ErrorCode? {
        if let file {
            return fileInput.play(path: file, queue: queue, onFrames: onFrames, onEnd: onEnd)
        }
        return microphone.start(queue: queue, onFrames: onFrames)
    }

    func stopInput() {
        fileInput.stop()
        microphone.stop()
    }

    func startSystemAudio(
        file: String?, onFrames: @escaping ([Float]) -> Void, onState: @escaping (Bool) -> Void
    ) {
        guard let file else {
            systemAudio.start(queue: queue, onFrames: onFrames, onState: onState)
            return
        }
        let failure = systemFile.play(path: file, queue: queue, onFrames: onFrames, onEnd: {})
        onState(failure == nil)
    }

    func stopSystemAudio() {
        systemFile.stop()
        systemAudio.stop()
    }

    func speak(text: String, voice: String?, done: @escaping (Bool) -> Void) {
        let queue = self.queue
        DispatchQueue.main.async { [self] in
            let speaker = self.speaker ?? Speaker()
            self.speaker = speaker
            speaker.speak(text: text, voice: voice, language: nil) { interrupted in
                queue.async { done(interrupted) }
            }
        }
    }

    func hush() {
        DispatchQueue.main.async { [self] in speaker?.hush() }
    }

    func watchKeys(fn: Bool, hold: Bool, take: Bool, onKey: @escaping (KeyEvent) -> Void) -> KeyWatch? {
        let queue = self.queue
        return DispatchQueue.main.sync {
            guard fn else {
                keys.stop()
                return .off
            }
            return keys.watch(hold: hold, take: take) { key in queue.async { onKey(key) } }
        }
    }
}
