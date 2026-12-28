import Testing
@testable import VoiceCore

@Suite struct WakeTests {
    func burst(_ scene: Scene, _ text: String) {
        scene.platform.model.lines = [text]
        scene.play(frames(seconds: 0.55, speech: true))
        scene.play(frames(seconds: 0.9, speech: false))
    }

    @Test func assistantNameRequiresHeyAndOptIn() {
        let scene = Scene().loaded()
        scene.send(#"{"id":"w","op":"wake","wakeName":"Nova"}"#)
        burst(scene, "Nova, open mail")
        burst(scene, "Hey Novalee, open mail")
        burst(scene, "They said hey Nova")
        #expect(scene.events == [.armed])
        burst(scene, "Hey, NOVA! Who needs me?")
        burst(scene, "Spark, recap")
        #expect(scene.events == [.armed, .wakeQuestion("Who needs me?", addressed: true), .wakeQuestion("recap", addressed: true)])
        #expect(WakePhrase.remainder("Hey Nova, recap") == nil)
        #expect(WakePhrase.remainder("Hey Jo  Lee.", name: "Jo Lee") == "")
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
        #expect(scene.events.last == .wakeQuestion("Who needs me?", addressed: true))
        burst(scene, "Spark.")
        #expect(scene.events.last == .waking)
        scene.now = 7
        burst(scene, "Which chat?")
        #expect(scene.events.last == .wakeQuestion("Which chat?", afterWake: true))
        scene.send(#"{"id":"f","op":"follow"}"#)
        scene.now = 16
        burst(scene, "An unrelated conversation.")
        #expect(scene.events.count == 4)
    }

    @Test func longerConversationIsOptInAndOnlyTagsUnaddressedQuestions() {
        let scene = Scene().loaded()
        scene.send(#"{"id":"w","op":"wake"}"#)
        scene.send(#"{"id":"f","op":"follow","conversation":true}"#)
        scene.now = 14
        burst(scene, "Actually, what about tomorrow?")
        #expect(scene.events.last == .wakeQuestion("Actually, what about tomorrow?", conversation: true))
        burst(scene, "Ignore me")
        scene.send(#"{"id":"g","op":"follow","conversation":true}"#)
        scene.now = 35
        burst(scene, "Too late")
        #expect(scene.events.count == 2)
        burst(scene, "Hey Spark, who needs me?")
        #expect(scene.events.last == .wakeQuestion("who needs me?", addressed: true))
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
        #expect(!scene.events.contains(.wakeQuestion("what time?", addressed: true)))
        #expect(scene.platform.inputStops == 1)
    }

    @Test func earlyGlowStillRequiresFinalAddress() {
        let scene = Scene().loaded()
        scene.send(#"{"id":"w","op":"wake"}"#)
        scene.platform.model.draftText = "Hey Spark"
        scene.platform.model.lines = ["Hey Mark"]
        scene.play(frames(seconds: 1.0, speech: true))
        #expect(scene.events == [.armed, .waking])
        scene.play(frames(seconds: 0.9, speech: false))
        #expect(scene.events == [.armed, .waking, .armed])
    }

    @Test func ordinaryQuestionsAreNotAppSuggestions() {
        let model = SpokenIntentModel()
        for text in ["is the build green", "pause spark", "get me offline", "who won the game last night",
                     "summarize the last pull request", "join my next meeting", "no open Slack", "I can't open my browser"] {
            #expect(model?.predict(text) == nil)
        }
    }

    @Test func shortLaunchWaitsForFinalRecognition() {
        for final in ["Hey Spark, open browser", "Hey Mark, open browser"] {
            let scene = Scene().loaded()
            scene.send(#"{"id":"w","op":"wake"}"#)
            let model = scene.platform.model
            model.draftText = "Hey Spark, open browser"
            model.lines = [final]
            scene.play(frames(seconds: 1.5, speech: true))
            scene.play(frames(seconds: 0.2, speech: false))
            #expect(scene.events == [.armed, .waking])
            scene.play(frames(seconds: 0.3, speech: false))
            #expect(model.transcribed.isEmpty)
            scene.play(frames(seconds: 0.4, speech: false))
            #expect(model.transcribed.count == 1)
            let expected: Message = final.contains("Spark") ? .wakeQuestion("open browser", addressed: true) : .armed
            #expect(scene.events.last == expected)
            scene.play(frames(seconds: 1, speech: false))
            #expect(model.transcribed.count == 1)
        }
    }

    @Test func continuingSpeechInvalidatesShortLaunch() {
        let scene = Scene().loaded()
        scene.send(#"{"id":"w","op":"wake"}"#)
        let model = scene.platform.model
        model.draftText = "Hey Spark, open Slack"
        model.lines = ["Hey Spark, open Slack, actually Notes"]
        scene.play(frames(seconds: 1.5, speech: true))
        scene.play(frames(seconds: 0.52, speech: false))
        model.draftText = model.lines[0]
        scene.play(frames(seconds: 0.6, speech: true))
        scene.play(frames(seconds: 0.4, speech: false))
        #expect(model.transcribed.isEmpty)
        scene.play(frames(seconds: 0.4, speech: false))
        #expect(scene.events == [.armed, .waking, .wakeQuestion("open Slack, actually Notes", addressed: true)])
    }

    @Test func customNameKeepsItsLongerFirstCheck() {
        let scene = Scene().loaded()
        scene.send(#"{"id":"w","op":"wake","wakeName":"Juniper"}"#)
        scene.platform.model.draftText = "Hey Juniper"
        scene.play(frames(seconds: 1, speech: true))
        #expect(scene.platform.model.drafted.isEmpty)
        scene.play(frames(seconds: 0.4, speech: true))
        #expect(scene.events == [.armed, .waking])
        #expect(scene.platform.model.drafted.count == 1)
    }

    @Test func queuedWakeAndQuestionSurviveSlowRecognition() {
        let scene = Scene().loaded()
        scene.send(#"{"id":"w","op":"wake"}"#)
        scene.platform.model.holdTranscripts = true
        burst(scene, "An unrelated conversation.")
        burst(scene, "Spark.")
        burst(scene, "Which chat?")
        scene.platform.model.deferred.forEach { $0() }
        #expect(scene.events == [.armed, .waking, .wakeQuestion("Which chat?", afterWake: true)])
    }

    @Test func queuedSpeechCannotReuseFollowOrSurviveQuiet() {
        let scene = Scene().loaded()
        scene.send(#"{"id":"w","op":"wake"}"#)
        scene.send(#"{"id":"f","op":"follow"}"#)
        scene.platform.model.holdTranscripts = true
        burst(scene, "Which chat?")
        burst(scene, "Another conversation")
        burst(scene, "Spark, who needs me?")
        for done in scene.platform.model.deferred { done() }
        #expect(scene.events == [.armed, .wakeQuestion("Which chat?"), .wakeQuestion("who needs me?", addressed: true)])
        scene.platform.model.deferred.removeAll()
        burst(scene, "Spark, cancel this")
        scene.send(#"{"id":"q","op":"quiet"}"#)
        scene.platform.model.deferred.forEach { $0() }
        #expect(!scene.events.contains(.wakeQuestion("cancel this", addressed: true)))
    }

    @Test func customWakeChecksLongSpeechEvenAfterAnUnrelatedDraft() {
        let scene = Scene().loaded()
        scene.send(#"{"id":"w","op":"wake","wakeName":"Nova"}"#)
        scene.platform.model.draftText = "They know"
        scene.platform.model.lines = ["Hey Nova, check the tests"]
        scene.play(frames(seconds: 6, speech: true))
        scene.play(frames(seconds: 0.9, speech: false))
        #expect(scene.events.last == .wakeQuestion("check the tests", addressed: true))
    }

    @Test func longAmbientSpeechSkipsFinalButUncertainSpeechAndFollowUpsDoNot() {
        let scene = Scene().loaded()
        scene.send(#"{"id":"w","op":"wake"}"#)
        let model = scene.platform.model
        func longSpeech(_ prefix: String) {
            model.draftText = prefix
            scene.play(frames(seconds: 6, speech: true))
            scene.play(frames(seconds: 0.9, speech: false))
        }
        longSpeech("We should check")
        #expect(model.transcribed.isEmpty)
        model.lines = ["Spark, check the tests", "Show me the log"]
        longSpeech("Hey Mark")
        #expect(scene.events.last == .wakeQuestion("check the tests", addressed: true))
        scene.send(#"{"id":"f","op":"follow"}"#)
        longSpeech("Show me the log")
        #expect(scene.events.last == .wakeQuestion("Show me the log"))
    }

    @Test func quietInvalidatesQueuedWorkWithoutBlockingFreshSpeech() {
        let scene = Scene().loaded()
        scene.send(#"{"id":"w","op":"wake"}"#)
        let model = scene.platform.model
        model.holdTranscripts = true
        for _ in 0..<3 { burst(scene, "Spark, stale") }
        scene.send(#"{"id":"q","op":"quiet"}"#)
        #expect(model.tokens.count == 3)
        #expect(model.tokens.allSatisfy { $0.isCancelled })
        model.holdTranscripts = false
        burst(scene, "Spark, new")
        model.deferred.forEach { $0() }
        #expect(scene.events == [.armed, .wakeQuestion("new", addressed: true)])
        scene.send(#"{"id":"d","op":"disarm"}"#)
        #expect(model.tokens.last?.isCancelled == true)
    }
}
