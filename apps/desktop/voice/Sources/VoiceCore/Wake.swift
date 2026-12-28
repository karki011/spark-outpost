import Foundation

struct WakePhrase {
    static func unrelated(_ draft: String) -> Bool {
        let words = draft.lowercased().split { !$0.isLetter }
        guard words.count >= 2, let first = words.first, first.count >= 2 else { return false }
        return !words.prefix(2).contains { word in
            word.hasPrefix("he") || word.hasPrefix("sp") || word.contains("ark")
        }
    }

    static func remainder(_ text: String, name: String? = nil) -> String? {
        if let name, !name.isEmpty {
            let words = name.precomposedStringWithCanonicalMapping.split(separator: " ").map {
                NSRegularExpression.escapedPattern(for: String($0))
            }.joined(separator: #"\s+"#)
            let line = text.precomposedStringWithCanonicalMapping
            if !words.isEmpty, let range = line.range(
                of: #"(?i)^\s*hey[\s,]+\#(words)(?:[\s,.:!?—-]+|$)"#, options: .regularExpression) {
                return String(line[range.upperBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
            }
        }
        guard let range = text.range(
            of: #"(?i)^\s*(?:hey[\s,]+)?spark(?:[\s,.:!?—-]+|$)"#, options: .regularExpression)
        else { return nil }
        return String(text[range.upperBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

protocol SpeakerEmbedding: AnyObject {
    func embed(_ audio: [Float], enrollment: Bool, reply: DispatchQueue, token: DecodeToken?, done: @escaping ([Float]?) -> Void)
}

extension WeSpeaker: SpeakerEmbedding {}

final class Wake {
    private let router: SpokenIntent?
    private let makeSpeaker: (String) -> SpeakerEmbedding?
    private let reply: DispatchQueue
    private let platform: Platform
    private let clock: () -> Double
    private let emit: Engine.Emit
    private var cached: (path: String, model: SpeakerEmbedding)?
    func releaseSpeaker() { cached = nil }
    func speakerModel(_ path: String) -> SpeakerEmbedding? {
        if let cached, cached.path == path { return cached.model }
        cached = nil
        guard let model = makeSpeaker(path) else { return nil }
        cached = (path, model)
        return model
    }

    private var current: Capture?
    private var followUntil: Double = 0
    private var mutedUntil: Double = 0
    private var playing = false

    private final class Capture {
        let id: String
        let model: SpeechModel
        let language: String
        let stream: MeetingStream
        let name: String?
        var speaker: SpeakerEmbedding?
        var profile = [Float]()
        var pending = 0
        var addressedNext = false
        var tail = [Float]()
        var token = DecodeToken()
        var unrelated = false
        var checked = false
        var pauseIndex = 0
        var launchChecks = 0
        var checkedPause = -1
        var launch = false
        var detected = false
        var follow = false
        var interrupt = false
        var index = 0
        var revision = 0
        var discarded = false

        init(_ id: String, _ model: SpeechModel, _ language: String, name: String?) {
            self.id = id
            self.model = model
            self.language = language
            self.name = name
            var limits = ListenRules()
            limits.interimMinimum = name == nil ? 0.96 : 1.2
            limits.dictationPause = 0.75
            limits.meetingSoftLimit = 19
            limits.meetingSegmentLimit = 20
            stream = MeetingStream(rules: limits)
        }
    }

    init(_ platform: Platform, _ clock: @escaping () -> Double, _ emit: @escaping Engine.Emit, reply: DispatchQueue = .main, router: SpokenIntent? = nil, makeSpeaker: @escaping (String) -> SpeakerEmbedding? = { WeSpeaker($0) }) {
        self.router = router
        self.makeSpeaker = makeSpeaker
        self.reply = reply
        self.platform = platform
        self.clock = clock
        self.emit = emit
    }

    func stop() {
        if current != nil { platform.stopInput() }
        current?.token.cancel()
        current = nil
        followUntil = 0
    }

    private var conversation = false
    func follow(conversation: Bool = false) {
        current?.addressedNext = false
        self.conversation = conversation
        followUntil = clock() + (conversation ? 20 : 8)
    }
    func quiet() {
        followUntil = 0
        guard let c = current else { return }
        c.addressedNext = false
        c.token.cancel()
        c.token = DecodeToken()
        c.pending = 0
        c.revision += 1
        c.index += 1
        c.discarded = c.stream.openStartMs != nil
    }

    func playback(_ on: Bool) {
        playing = on
        if on { quiet() } else { mutedUntil = clock() + 0.4 }
    }

    func arm(id: String, model: SpeechModel, language: String, file: String?, credentials: SpeakerCredentials? = nil, name: String? = nil) {
        stop()
        let c = Capture(id, model, language, name: name)
        if let credentials {
            guard let speaker = speakerModel(credentials.model) else {
                emit(id, .error(.badModel, "Voice ID model did not verify"))
                return
            }
            c.speaker = speaker
            c.profile = credentials.profile
        }
        current = c
        model.resetDetector()
        let error = platform.startInput(
            file: file,
            onFrames: { [weak self, weak c] samples in
                guard let self, let c, self.current === c else { return }
                self.take(samples, c)
            },
            onEnd: { [weak self, weak c] in
                guard let self, let c, self.current === c, let end = c.stream.flush() else { return }
                self.finish(end, c)
            })
        if let error {
            current = nil
            emit(id, .error(error, "Cannot start wake detection"))
        } else {
            emit(id, .armed)
        }
    }

    private func take(_ samples: [Float], _ c: Capture) {
        let size = ListenRules.frameSamples
        let buffer = c.tail + samples
        var offset = 0
        while offset + size <= buffer.count {
            let frame = Array(buffer[offset..<(offset + size)])
            offset += size
            let starting = c.stream.openStartMs == nil
            let segment = c.stream.feed(frame: frame, probability: c.model.probability(frame))
            if starting && c.stream.openStartMs != nil {
                c.follow = clock() < followUntil && clock() >= mutedUntil
                c.interrupt = playing || clock() < mutedUntil
            }
            if playing { c.interrupt = true }
            if segment == nil { checkLaunch(c) }
            if let segment {
                finish(segment, c)
            } else if !c.discarded, !c.checked, c.pending == 0, !c.interrupt, !c.follow, let draft = c.stream.draft() {
                c.checked = true
                let index = c.index
                c.model.transcribe(draft, language: c.language, hint: "", draft: true, token: c.token) { [weak self, weak c] text in
                    guard let self, let c, self.current === c, c.index == index, !c.interrupt else { return }
                    guard WakePhrase.remainder(text, name: c.name) != nil else {
                        c.unrelated = c.name == nil && c.language == "en" && WakePhrase.unrelated(text)
                        return
                    }
                    c.detected = true
                    self.emit(c.id, .waking)
                }
            }
        }
        c.tail = Array(buffer.dropFirst(offset))
    }

    private func checkLaunch(_ c: Capture) {
        if c.stream.silence == 0 {
            c.pauseIndex += 1
            c.launch = false
            return
        }
        guard !c.discarded, !c.interrupt, !playing, c.pending == 0,
              (c.checked && !c.unrelated) || (c.addressedNext && c.follow) else { return }
        if c.launch, c.stream.silence >= 0.32, let segment = c.stream.flush() {
            finish(segment, c)
            return
        }
        guard c.checkedPause != c.pauseIndex, c.launchChecks < 2,
              c.launchChecks == 0 || c.detected,
              c.stream.silence >= 0.16, let audio = c.stream.pausedAudio() else { return }
        c.launchChecks += 1
        c.checkedPause = c.pauseIndex
        let index = c.index
        let pause = c.pauseIndex
        c.model.transcribe(audio, language: c.language, hint: "", draft: true, token: c.token) { [weak self, weak c] text in
            guard let self, let c, self.current === c, c.index == index, c.pauseIndex == pause,
                  !c.interrupt, !self.playing else { return }
            let line = cleanTranscript(text)
            let addressed = WakePhrase.remainder(line, name: c.name)
            if addressed != nil && !c.detected {
                c.detected = true
                self.emit(c.id, .waking)
            }
            guard let task = addressed ?? (c.addressedNext && c.follow ? line : nil) else { return }
            let suggestion = c.language.hasPrefix("en") ? self.router?.predict(task) : nil
            guard suggestion == "browser" || suggestion == "slack" || task.range(of: #"(?i)^(?:(?:can|could|would) you )?(?:please,? )?(?:open|launch|activate|switch to|pull up|bring up) (?:(?:the|my|a) )?(?:(?:default )?(?:web )?browser|safari|(?:google )?chrome|slack|zoom|calculator|calendar|finder|notes|mail|messages|text ?edit|preview|music|maps|system settings)(?:,? (?:for me|please))?[.?!]?$"#, options: .regularExpression) != nil
            else { return }
            c.launch = true
        }
    }

    private func finish(_ segment: MeetingSegment, _ c: Capture) {
        let interrupt = c.interrupt
        let follow = c.follow && followUntil > 0
        let detected = c.detected
        let revision = c.revision
        let ambient = c.unrelated && !interrupt && !follow && !c.addressedNext
            && segment.samples.count >= 5 * ListenRules.sampleRate
        let skip = ambient || c.discarded || c.pending >= 3
        c.unrelated = false
        c.index += 1
        c.discarded = false
        c.checked = false
        c.launchChecks = 0
        c.checkedPause = -1
        c.launch = false
        c.detected = false
        c.follow = false
        c.interrupt = false
        guard !skip else { return }
        c.pending += 1
        let accept: (String) -> Void = { [weak self, weak c] text in
            guard let self, let c, self.current === c else { return }
            guard c.revision == revision else { return }
            c.pending -= 1
            let afterWake = c.addressedNext && (follow || self.clock() < self.followUntil)
            let addressed = follow || afterWake
            c.addressedNext = false
            let heard = cleanTranscript(text)
            let command = WakePhrase.remainder(heard, name: c.name)
            if interrupt || self.playing {
                if self.playing && ["stop", "wait", "cancel"].contains(
                    (command ?? heard).lowercased().trimmingCharacters(in: .punctuationCharacters)) {
                    self.emit(c.id, .wakeStop)
                }
                return
            }
            guard let question = command ?? (addressed && self.followUntil > 0 ? heard : nil) else {
                if detected { self.emit(c.id, .armed) }
                return
            }
            if question.isEmpty {
                self.follow()
                c.addressedNext = true
                self.emit(c.id, .waking)
            } else {
                self.followUntil = 0
                let conversation = command == nil && self.conversation
                func release(_ owner: Wake, _ capture: Capture) {
                    let text = String(question.prefix(2000))
                    let classify = capture.language.hasPrefix("en") && (command != nil || afterWake)
                    owner.emit(capture.id, .wakeQuestion(text,
                        conversation: conversation,
                        verifiedAddressed: command != nil && capture.speaker != nil, addressed: command != nil,
                        afterWake: command == nil && afterWake,
                        suggestion: classify ? owner.router?.predict(text) : nil))
                }
                guard let speaker = c.speaker else { return release(self, c) }
                c.pending += 1
                speaker.embed(segment.samples, enrollment: false, reply: self.reply, token: c.token) { [weak self, weak c] vector in
                    guard let self, let c, self.current === c else { return }
                    guard c.revision == revision else { return }
                    c.pending -= 1
                    guard !self.playing else { return }
                    guard let vector, !vector.isEmpty, vector.count == c.profile.count, zip(vector, c.profile).reduce(Float.zero, { $0 + $1.0 * $1.1 }) >= 0.55 else {
                        return self.emit(c.id, .voiceRejected)
                    }
                    release(self, c)
                }
            }
        }
        c.model.transcribe(segment.samples, language: c.language, hint: "", draft: false, token: c.token) { [weak self, weak c] text in
            guard let self, let c, self.current === c, c.revision == revision else { return }
            guard !interrupt, !follow, !self.playing, !c.addressedNext, c.pending == 1,
                  WakePhrase.remainder(cleanTranscript(text), name: c.name) == nil,
                  let reduced = WakeNoise.reduce(segment.samples)
            else { return accept(text) }
            c.model.transcribe(reduced, language: c.language, hint: "", draft: false, token: c.token, done: accept)
        }
    }
}
