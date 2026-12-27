import Testing
@testable import VoiceCore

@Suite struct WakeNoiseTests {
    private func playNoisySpeech(_ scene: Scene) {
        scene.play(frames(seconds: 0.45, speech: false).map { _ in 0.02 })
        scene.play(frames(seconds: 0.7, speech: true))
        scene.play(frames(seconds: 0.9, speech: false))
    }

    @Test func onlyRetriesMissedAddressesOnce() {
        let scene = Scene().loaded()
        scene.send(#"{"id":"w","op":"wake"}"#)
        scene.platform.model.lines = ["Spark, read", "park", "Spark, wait", "park", "park again"]
        for _ in 0..<3 { playNoisySpeech(scene) }
        #expect(scene.events == [.armed, .wakeQuestion("read", addressed: true), .wakeQuestion("wait", addressed: true)])
        #expect(scene.platform.model.transcribed.count == 5)
    }

    @Test func cancellationDiscardsRetry() {
        let scene = Scene().loaded()
        scene.send(#"{"id":"w","op":"wake"}"#)
        let model = scene.platform.model
        model.lines = ["park", "Spark, read"]
        model.holdTranscripts = true
        playNoisySpeech(scene)
        for callback in model.deferred { callback() }
        #expect(model.transcribed.count == 2)
        scene.send(#"{"id":"off","op":"disarm"}"#)
        model.deferred.last?()
        #expect(!scene.events.contains(.wakeQuestion("read", addressed: true)))
    }

    @Test func filtersSteadyNoiseOnlyOnShortSegments() throws {
        var samples = frames(seconds: 1, speech: false)
        samples[5000] = 0.5
        #expect(WakeNoise.reduce(samples) == nil)
        for index in samples.indices where index != 5000 { samples[index] = 0.02 }
        let filtered = try #require(WakeNoise.reduce(samples))
        #expect(filtered.count == samples.count)
        #expect(filtered.allSatisfy { $0.isFinite })
        #expect(abs(filtered[1000]) < 0.01)
        #expect(filtered[5000] > 0.4)
        #expect(WakeNoise.reduce(samples + frames(seconds: 5, speech: false)) == nil)
        for i in 512..<768 { samples[i] = 0.001 }
        #expect(WakeNoise.reduce(samples) != nil)
        samples[0] = 0.9
        #expect(WakeNoise.reduce(samples) == nil)
    }
}
