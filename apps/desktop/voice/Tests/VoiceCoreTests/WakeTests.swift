import Testing
@testable import VoiceCore

@Suite struct WakeTests {
    func burst(_ scene: Scene, _ text: String) {
        scene.platform.model.lines = [text]
        scene.play(frames(seconds: 0.55, speech: true))
        scene.play(frames(seconds: 0.9, speech: false))
    }

    @Test func onlyAddressedSpeechLeavesTheHelper() {
        let scene = Scene().loaded()
        scene.send(#"{"id":"w","op":"wake"}"#)
        scene.play(frames(seconds: 10, speech: false))
        #expect(scene.platform.model.transcribed.isEmpty)
        burst(scene, "Sparking a conversation")
        burst(scene, "I use Spark daily.")
        #expect(scene.events == [.armed])
        burst(scene, "Hey, Spark! Who needs me?")
        #expect(scene.events.last == .wakeQuestion("Who needs me?"))
        burst(scene, "Spark.")
        #expect(scene.events.last == .waking)
        scene.now = 7
        burst(scene, "Which chat?")
        #expect(scene.events.last == .wakeQuestion("Which chat?"))
        scene.send(#"{"id":"f","op":"follow"}"#)
        scene.now = 16
        burst(scene, "An unrelated conversation.")
        #expect(scene.events.count == 4)
    }

    @Test func lateDecodeAndPlaybackNeverIssueCommands() {
        let scene = Scene().loaded()
        scene.send(#"{"id":"w","op":"wake"}"#)
        scene.send(#"{"id":"t","op":"speak","text":"Some text"}"#)
        burst(scene, "Spark, open chat")
        burst(scene, "Stop.")
        #expect(scene.events == [.armed, .wakeStop])
        scene.send(#"{"id":"h","op":"hush"}"#)
        scene.now = 1
        scene.platform.model.holdTranscripts = true
        burst(scene, "Spark, what time?")
        scene.send(#"{"id":"off","op":"disarm"}"#)
        scene.platform.model.deferred.forEach { $0() }
        #expect(!scene.events.contains(.wakeQuestion("what time?")))
        #expect(scene.platform.inputStops == 1)
    }
}
