import Foundation
import NaturalLanguage

public final class SpokenIntent {
    private let lock = NSLock()
    private var started = false
    private var model: SpokenIntentModel?

    public init() {}

    public func prepare() {
        lock.lock()
        defer { lock.unlock() }
        guard !started else { return }
        started = true
        DispatchQueue.global(qos: .utility).async { [weak self] in
            let ready = SpokenIntentModel()
            self?.install(ready)
        }
    }

    private func install(_ ready: SpokenIntentModel?) {
        lock.lock()
        defer { lock.unlock() }
        model = ready
    }

    public func predict(_ text: String) -> String? {
        lock.lock()
        defer { lock.unlock() }
        return model?.predict(text)
    }
}

struct SpokenIntentModel {
    private let encoder: NLEmbedding
    private let examples: [(String, [[Double]])]

    init?() {
        guard let embedding = NLEmbedding.sentenceEmbedding(for: .english) else { return nil }
        encoder = embedding
        let training: [(String, [String])] = [
            ("browser", ["get me online", "take me to the internet", "open my default browser",
                         "let me browse the web", "i need to get on the internet", "get my browser ready",
                         "bring up my web browser", "i need a browser", "let's surf the web"]),
            ("slack", ["bring up my work messages", "get me into slack", "show my slack inbox",
                       "i need to check slack", "bring slack to the front"]),
            ("pilot", ["open the app on my mac", "launch a desktop application", "switch to my calendar",
                       "bring that app to the front", "show my email inbox", "pull up my calendar",
                       "read the contents of this window", "check what is on my screen",
                       "look up a contact in my address book", "find a message and draft a response",
                       "find kevin in slack and draft a reply", "look for someone in slack",
                       "search the web in chrome", "find a file in finder", "put these two windows side by side",
                       "move my app to the other display", "hide my current window", "get rid of this window",
                       "switch my sound output", "turn the sound down", "change my mac settings"]),
            ("ask", ["what is the weather", "tell me a joke", "what is my calendar", "how can i get online",
                     "explain how to launch an app", "how do i open a browser", "tell me about safari",
                     "are you online", "is my browser open", "what does a browser do", "my browser is not working",
                     "do not open my browser", "i don't want you to open anything", "why is slack slow",
                     "summarize my chats", "open my project chat", "reply in this chat", "what time is it",
                     "can you help me", "tell me more", "stop", "cancel"])
        ]
        examples = training.map { label, texts in (label, texts.compactMap { embedding.vector(for: $0) }) }
    }

    func predict(_ text: String) -> String? {
        guard text.count <= 180 else { return nil }
        let input = text.lowercased().trimmingCharacters(in: .whitespacesAndNewlines.union(.punctuationCharacters))
        guard input.range(of: #"^(?:(?:can|could|would) you )?(?:please )?(?:open|launch|switch|bring|pull|get|show|start|take|let|move|change|hide|read|find|search|put|turn|i need)\b"#, options: .regularExpression) != nil,
              input.range(of: #"\b(?:app|application|window|windows|screen|display|browser|internet|online|web|chrome|safari|slack|mac|inbox|messages|settings|sound|volume)\b"#, options: .regularExpression) != nil,
              input.range(of: #"\b(?:no|nobody|nothing|never|not|won['’]?t|can['’]?t|cannot|don['’]?t|cancel|stop|instead|actually|avoid|without)\b"#,
                          options: .regularExpression) == nil,
              let vector = encoder.vector(for: input) else { return nil }
        func norm(_ v: [Double]) -> Double { sqrt(v.reduce(0) { $0 + $1 * $1 }) }
        let length = norm(vector)
        guard length > 0 else { return nil }
        var scores: [(String,Double)] = []
        for (label, vectors) in examples {
            var best = 0.0
            for v in vectors where v.count == vector.count {
                var dot = 0.0
                for i in vector.indices { dot += vector[i] * v[i] }
                best = max(best, dot / (length * norm(v)))
            }
            scores.append((label,best))
        }
        scores.sort { $0.1 > $1.1 }
        let (label, score) = scores[0]
        guard label != "ask", score >= 0.18, score - scores[1].1 >= 0.04 else { return nil }
        if label != "pilot" && (score < 0.27 || input.split(separator: " ").count > 8 ||
            input.range(of: #"\b(?:then|and|or|send|write|reply|find|search|read|close|delete)\b"#, options: .regularExpression) != nil) {
            return "pilot"
        }
        if label == "slack" && !input.contains("slack") && !input.contains("work messages") { return nil }
        if label == "browser" && input.range(of: #"\b(?:online|browser|internet|web)\b"#, options: .regularExpression) == nil { return nil }
        return label
    }
}
