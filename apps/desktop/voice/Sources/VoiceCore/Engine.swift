import Foundation

public final class Engine {
    public typealias Emit = (String?, Message) -> Void

    private let router: SpokenIntent?
    private let platform: Platform
    private let emit: Emit
    private let rules: ListenRules
    private let clock: () -> Double
    private var model: SpeechModel?
    private var listening: Listening?
    private var speaking: String?
    private var generation = 0
    private let reply: DispatchQueue
    private lazy var wake = Wake(platform, clock, emit, reply: reply, router: router)
    private lazy var recorder = MeetingRecorder(
        platform: platform, rules: rules, clock: clock, emit: emit)

    private final class Listening {
        let id: String
        let request: ListenRequest
        let session: ListenSession
        let generation: Int
        var speaker: SpeakerEmbedding?
        var pending = 0
        var closed = 0
        var drafting = false
        var nextDraftTime: Double = 0
        var shown = ""
        var texts: [String] = []
        var reason: EndReason?
        var leftover: [Float] = []

        init(id: String, request: ListenRequest, session: ListenSession, generation: Int) {
            self.id = id
            self.request = request
            self.session = session
            self.generation = generation
        }

        var text: String { cleanTranscript(texts.joined(separator: " ")) }

        func text(with draft: String) -> String { cleanTranscript((texts + [draft]).joined(separator: " ")) }
    }

    public init(
        platform: Platform, reply: DispatchQueue = .main, rules: ListenRules = ListenRules(),
        clock: @escaping () -> Double = { ProcessInfo.processInfo.systemUptime },
        router: SpokenIntent? = nil, emit: @escaping Emit
    ) {
        self.router = router
        self.reply = reply
        self.platform = platform
        self.rules = rules
        self.clock = clock
        self.emit = emit
    }

    public var isListening: Bool { listening != nil }

    public var isRecordingMeeting: Bool { recorder.isRecording }

    public func handle(line: String) {
        switch parseRequest(line) {
        case .failure(let failure):
            emit(failure.id, .error(.invalid, "not a request this helper knows"))
        case .success(let envelope):
            handle(envelope)
        }
    }

    public func handle(_ envelope: Envelope) {
        let id = envelope.id
        switch envelope.request {
        case .voiceSampleCancel:
            if let current = listening, current.speaker != nil { cancel(id: current.id) }
        case .voiceSample(let path, let file):
            wake.stop()
            guard file != nil ? platform.fileInputAllowed : platform.sessionUnlocked else {
                emit(id, .error(.busy, "Cannot enroll a voice now"))
                return
            }
            guard let speaker = wake.speakerModel(path) else {
                emit(id, .error(.badModel, "Voice ID model did not verify"))
                return
            }
            listen(id: id, request: ListenRequest(purpose: .command, language: "", hint: "", file: file), speaker: speaker)
        case .wake(let language, let file, let credentials, let name):
            guard let model, listening == nil, !recorder.isRecording, file != nil ? platform.fileInputAllowed : platform.sessionUnlocked else {
                emit(id, .error(.busy, "Cannot arm wake detection"))
                return
            }
            if language.hasPrefix("en") { router?.prepare() }
            wake.arm(id: id, model: model, language: language, file: file, credentials: credentials, name: name)
        case .releaseSpeaker: wake.releaseSpeaker()
        case .disarm: wake.stop()
        case .quiet: wake.quiet()
        case .follow(let conversation): wake.follow(conversation: conversation)
        case .meetingStart(let request):
            wake.stop()
            startMeeting(id: id, request: request)
        case .meetingStop:
            recorder.stop(id: id)
        case .status:
            var status = platform.status()
            status.model = model != nil
            emit(id, .status(status))
        case .load(let path, let sha, let vad):
            load(id: id, path: path, sha: sha, vad: vad)
        case .listen(let request):
            if request.purpose == .command && request.language.hasPrefix("en") { router?.prepare() }
            wake.stop()
            listen(id: id, request: request)
        case .stop:
            guard let current = listening, current.id == id else { return }
            apply(current.session.stop(tail: current.leftover), to: current)
        case .cancel:
            cancel(id: id)
        case .speak(let text, let voice):
            speak(id: id, text: text, voice: voice)
        case .hush:
            hush()
            emit(id, .hushed)
        case .keys(let fn, let hold, let take):
            let watch = platform.watchKeys(fn: fn, hold: hold, take: take) { [weak self] key in
                self?.emit(id, .key(key))
            }
            if let watch {
                emit(id, .keys(taking: watch == .taking))
            } else {
                emit(id, .error(.failed, "Input Monitoring is not allowed"))
            }
        }
    }

    private func load(id: String, path: String, sha: String, vad: String) {
        guard sha256(ofFile: path) == sha else {
            emit(id, .error(.badModel, "the model file does not match its sha256"))
            return
        }
        guard let loaded = platform.loadModel(path: path, vad: vad) else {
            emit(id, .error(.badModel, "the model could not be loaded"))
            return
        }
        model = loaded
        emit(id, .loaded)
    }

    private func startMeeting(id: String, request: MeetingRequest) {
        guard listening == nil else {
            emit(id, .error(.busy, "listening"))
            return
        }
        guard let model else {
            emit(id, .error(.modelMissing, "load a model first"))
            return
        }
        hush()
        recorder.start(id: id, request: request, model: model)
    }

    private func listen(id: String, request: ListenRequest, speaker: SpeakerEmbedding? = nil) {
        guard !recorder.isRecording else {
            emit(id, .error(.busy, "recording a meeting"))
            return
        }
        guard listening == nil else {
            emit(id, .error(.busy, "already listening"))
            return
        }
        guard let model else {
            emit(id, .error(.modelMissing, "load a model first"))
            return
        }
        if request.file != nil && !platform.fileInputAllowed {
            emit(id, .error(.fileInputOff, "file input is for tests"))
            return
        }
        hush()
        generation += 1
        model.resetDetector()
        var rules = self.rules
        if speaker != nil {
            rules.commandNoSpeechLimit = 10
            rules.segmentLimit = 10
        }
        let current = Listening(
            id: id, request: request,
            session: ListenSession(purpose: request.purpose, rules: rules),
            generation: generation)
        current.speaker = speaker
        listening = current
        let failure = platform.startInput(
            file: request.file,
            onFrames: { [weak self, weak current] samples in
                guard let self, let current else { return }
                self.take(samples, for: current)
            },
            onEnd: { [weak self, weak current] in
                guard let self, let current else { return }
                self.apply(current.session.stop(tail: current.leftover), to: current)
            })
        if let failure {
            listening = nil
            emit(id, .error(failure, "the microphone could not start"))
        }
    }

    private func take(_ samples: [Float], for current: Listening) {
        guard listening === current, let model else { return }
        var buffer = current.leftover + samples
        let size = ListenRules.frameSamples
        var start = 0
        while buffer.count - start >= size, listening === current {
            let frame = Array(buffer[start..<(start + size)])
            start += size
            let canDraft = current.speaker == nil && !current.drafting && current.pending == 0 && clock() >= current.nextDraftTime
            let actions = current.session.feed(
                frame: frame, probability: model.probability(frame), canDraft: canDraft)
            apply(actions, to: current)
        }
        buffer.removeFirst(min(start, buffer.count))
        current.leftover = buffer
    }

    private func apply(_ actions: [SessionAction], to current: Listening) {
        for action in actions {
            switch action {
            case .level(let level): emit(current.id, .level(level))
            case .speech: emit(current.id, .speech)
            case .segment(let samples):
                current.closed += 1
                if let speaker = current.speaker {
                    current.session.cancel()
                    platform.stopInput()
                    current.pending += 1
                    speaker.embed(samples, enrollment: true, reply: reply, token: nil) { [weak self, weak current] vector in
                        guard let self, let current, self.listening === current else { return }
                        self.listening = nil
                        self.emit(current.id, vector.map(Message.voiceSample) ?? .voiceRejected)
                    }
                } else {
                    transcribe(samples, for: current)
                }
            case .interim(let samples): draft(samples, for: current)
            case .end(let reason):
                current.reason = reason
                platform.stopInput()
                finishIfDone(current)
            }
        }
    }

    private func transcribe(_ samples: [Float], for current: Listening) {
        guard let model else { return }
        current.pending += 1
        let request = current.request
        model.transcribe(samples, language: request.language, hint: request.hint, draft: false, token: nil) {
            [weak self] text in
            guard let self, current.generation == self.generation else { return }
            current.pending -= 1
            let cleaned = cleanTranscript(text)
            if !cleaned.isEmpty {
                current.texts.append(cleaned)
                self.showPartial(current.text, for: current)
            }
            self.finishIfDone(current)
        }
    }

    private func draft(_ samples: [Float], for current: Listening) {
        guard let model, current.reason == nil, !current.drafting else { return }
        let started = clock()
        current.drafting = true
        let segment = current.closed
        let request = current.request
        model.transcribe(samples, language: request.language, hint: request.hint, draft: true, token: nil) {
            [weak self] text in
            guard let self, current.generation == self.generation else { return }
            current.drafting = false
            let finished = self.clock()
            current.nextDraftTime = finished + min(0.5, finished - started)
            let tentative = cleanTranscript(text)
            guard current.closed == segment, !tentative.isEmpty else { return }
            self.showPartial(current.text(with: tentative), for: current)
        }
    }

    private func showPartial(_ text: String, for current: Listening) {
        guard current.reason == nil, listening === current, text != current.shown else { return }
        current.shown = text
        emit(current.id, .partial(text))
    }

    private func finishIfDone(_ current: Listening) {
        guard let reason = current.reason, current.pending == 0, listening === current else { return }
        listening = nil
        if current.speaker != nil { return emit(current.id, .voiceRejected) }
        let command = current.request.purpose == .command && current.request.language.hasPrefix("en")
        let text = current.text
        emit(current.id, .final(text: text, reason: reason, suggestion: command ? router?.predict(text) : nil))
    }

    private func cancel(id: String) {
        guard let current = listening, current.id == id else { return }
        current.session.cancel()
        listening = nil
        generation += 1
        platform.stopInput()
        emit(id, .cancelled)
    }

    private func speak(id: String, text: String, voice: String?) {
        guard listening == nil, !recorder.isRecording else {
            emit(id, .error(.busy, "listening"))
            return
        }
        hush()
        wake.playback(true)
        speaking = id
        platform.speak(text: text, voice: voice) { [weak self] interrupted in
            guard let self else { return }
            if self.speaking == id {
                self.speaking = nil
                self.wake.playback(false)
            }
            self.emit(id, interrupted ? .interrupted : .spoken)
        }
    }

    private func hush() {
        guard speaking != nil else { return }
        speaking = nil
        wake.playback(false)
        platform.hush()
    }
}
