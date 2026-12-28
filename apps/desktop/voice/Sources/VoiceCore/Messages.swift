import Foundation

public struct ListenRequest: Equatable, Sendable {
    public var purpose: Purpose
    public var language: String
    public var hint: String
    public var file: String?
}

public struct MeetingRequest: Equatable, Sendable {
    public var language: String
    public var file: String?
    public var systemFile: String?
}

public enum MeetingSource: String, Sendable {
    case you
    case others
}

public struct SpeakerCredentials: Equatable, Sendable {
    let model: String
    let profile: [Float]
}

public enum Request: Equatable, Sendable {
    case meetingStart(MeetingRequest)
    case wake(String, String?, SpeakerCredentials? = nil, String? = nil)
    case voiceSample(String, String?)
    case voiceSampleCancel
    case releaseSpeaker
    case disarm
    case follow(Bool)
    case quiet
    case meetingStop
    case status
    case load(path: String, sha256: String, vad: String)
    case listen(ListenRequest)
    case stop
    case cancel
    case speak(text: String, voice: String?)
    case hush
    case keys(fn: Bool, hold: Bool, take: Bool)
}

public struct Envelope: Equatable, Sendable {
    public var id: String
    public var request: Request
}

public enum ErrorCode: String, Sendable {
    case invalid
    case micDenied = "mic_denied"
    case noInputDevice = "no_input_device"
    case modelMissing = "model_missing"
    case badModel = "bad_model"
    case busy
    case fileInputOff = "file_input_off"
    case failed
}

public struct HelperStatus: Equatable, Sendable {
    public var mic: String
    public var inputMonitoring: Bool
    public var model: Bool
    public var fnSetting: String
    public var arch: String
    public var systemAudio: Bool
    public var accessibility: Bool
    public var fnWatching = false

    public init(
        mic: String, inputMonitoring: Bool, model: Bool, fnSetting: String, arch: String,
        systemAudio: Bool = false, accessibility: Bool = false
    ) {
        self.systemAudio = systemAudio
        self.accessibility = accessibility
        self.mic = mic
        self.inputMonitoring = inputMonitoring
        self.model = model
        self.fnSetting = fnSetting
        self.arch = arch
    }
}

public enum Message: Equatable, Sendable {
    case status(HelperStatus)
    case loaded
    case level(Float)
    case speech
    case partial(String)
    case final(text: String, reason: EndReason, suggestion: String? = nil)
    case cancelled
    case spoken
    case interrupted
    case hushed
    case keys(taking: Bool)
    case key(KeyEvent)
    case armed
    case waking
    case wakeStop
    case wakeQuestion(String, conversation: Bool = false, verifiedAddressed: Bool = false, addressed: Bool = false, afterWake: Bool = false, suggestion: String? = nil)
    case voiceSample([Float])
    case voiceRejected
    case meetingStarted
    case meetingSystem(Bool)
    case meetingLine(source: MeetingSource, text: String, startMs: Int, endMs: Int)
    case meetingPartial(source: MeetingSource, text: String, startMs: Int)
    case meetingEnded
    case error(ErrorCode, String)
}

private func string(_ object: [String: Any], _ key: String) -> String? {
    object[key] as? String
}

public func parseRequest(_ line: String) -> Result<Envelope, ParseFailure> {
    guard let data = line.data(using: .utf8),
          let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let id = string(object, "id"), !id.isEmpty, id.count <= 100,
          let op = string(object, "op")
    else { return .failure(ParseFailure(id: nil)) }
    guard let request = request(op: op, object: object) else {
        return .failure(ParseFailure(id: id))
    }
    return .success(Envelope(id: id, request: request))
}

public struct ParseFailure: Error, Equatable {
    public var id: String?
}

private func request(op: String, object: [String: Any]) -> Request? {
    switch op {
    case "voice_sample_cancel": return .voiceSampleCancel
    case "voice_sample":
        guard let path = string(object, "speakerModel") else { return nil }
        return .voiceSample(path, string(object, "file"))
    case "wake":
        var credentials: SpeakerCredentials?
        if object["speakerProfile"] != nil || object["speakerModel"] != nil {
            guard let path = string(object, "speakerModel"),
                  let profile = object["speakerProfile"] as? [Double], profile.count == 256,
                  abs(profile.reduce(Double.zero) { $0 + $1 * $1 } - 1) < 0.001 else { return nil }
            credentials = SpeakerCredentials(model: path, profile: profile.map(Float.init))
        }
        return .wake(string(object, "language") ?? "en", string(object, "file"), credentials, string(object, "wakeName"))
    case "release_speaker": return .releaseSpeaker
    case "disarm": return .disarm
    case "follow": return .follow(object["conversation"] as? Bool == true)
    case "quiet": return .quiet
    case "status": return .status
    case "stop": return .stop
    case "cancel": return .cancel
    case "hush": return .hush
    case "meeting.stop": return .meetingStop
    case "meeting.start":
        return .meetingStart(MeetingRequest(
            language: string(object, "language") ?? "en",
            file: string(object, "file"),
            systemFile: string(object, "systemFile")
        ))
    case "load":
        guard let path = string(object, "path"), let sha = string(object, "sha256"),
              let vad = string(object, "vad") else { return nil }
        return .load(path: path, sha256: sha.lowercased(), vad: vad)
    case "listen":
        guard let raw = string(object, "purpose"), let purpose = Purpose(rawValue: raw) else { return nil }
        return .listen(ListenRequest(
            purpose: purpose,
            language: string(object, "language") ?? "en",
            hint: String((string(object, "hint") ?? "").prefix(600)),
            file: string(object, "file")
        ))
    case "speak":
        guard let text = string(object, "text"), !text.isEmpty else { return nil }
        return .speak(text: String(text.prefix(4_000)), voice: string(object, "voice"))
    case "keys":
        return .keys(
            fn: object["fn"] as? Bool ?? false, hold: object["hold"] as? Bool ?? false,
            take: object["take"] as? Bool ?? false)
    default:
        return nil
    }
}

public func encode(id: String?, _ message: Message) -> String {
    var object: [String: Any] = ["id": id ?? NSNull()]
    switch message {
    case .status(let status):
        object["event"] = "status"
        object["mic"] = status.mic
        object["inputMonitoring"] = status.inputMonitoring
        object["model"] = status.model
        object["fnSetting"] = status.fnSetting
        object["arch"] = status.arch
        object["systemAudio"] = status.systemAudio
        object["accessibility"] = status.accessibility
        object["fnWatching"] = status.fnWatching
    case .armed: object["event"] = "armed"
    case .waking: object["event"] = "waking"
    case .wakeStop: object["event"] = "wake_stop"
    case .voiceRejected: object["event"] = "voice_rejected"
    case .voiceSample(let vector):
        object["event"] = "voice_sample"
        object["embedding"] = vector
    case .wakeQuestion(let text, let conversation, let verifiedAddressed, let addressed, let afterWake, let suggestion):
        if !conversation && (addressed || afterWake) {
            object["suggestion"] = suggestion
        }
        if afterWake { object["afterWake"] = true }
        if addressed { object["addressed"] = true }
        if verifiedAddressed { object["verifiedAddressed"] = true }
        if conversation { object["conversation"] = true }
        object["event"] = "wake_question"
        object["text"] = text
    case .loaded: object["event"] = "loaded"
    case .level(let level):
        object["event"] = "level"
        object["level"] = Double((level * 100).rounded() / 100)
    case .speech: object["event"] = "speech"
    case .partial(let text):
        object["event"] = "partial"
        object["text"] = text
    case .final(let text, let reason, let suggestion):
        object["suggestion"] = suggestion
        object["event"] = "final"
        object["text"] = text
        object["reason"] = reason.rawValue
    case .cancelled: object["event"] = "cancelled"
    case .spoken: object["event"] = "spoken"
    case .interrupted: object["event"] = "interrupted"
    case .hushed: object["event"] = "hushed"
    case .keys(let taking):
        object["event"] = "keys"
        object["taking"] = taking
    case .key(let key): object["event"] = key.rawValue
    case .meetingStarted: object["event"] = "meeting_started"
    case .meetingSystem(let on):
        object["event"] = "meeting_system"
        object["on"] = on
    case .meetingLine(let source, let text, let startMs, let endMs):
        object["event"] = "meeting_line"
        object["source"] = source.rawValue
        object["text"] = text
        object["startMs"] = startMs
        object["endMs"] = endMs
    case .meetingPartial(let source, let text, let startMs):
        object["event"] = "meeting_partial"
        object["source"] = source.rawValue
        object["text"] = text
        object["startMs"] = startMs
    case .meetingEnded: object["event"] = "meeting_ended"
    case .error(let code, let detail):
        object["event"] = "error"
        object["error"] = code.rawValue
        object["detail"] = detail
    }
    let data = (try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])) ?? Data()
    return String(decoding: data, as: UTF8.self)
}
