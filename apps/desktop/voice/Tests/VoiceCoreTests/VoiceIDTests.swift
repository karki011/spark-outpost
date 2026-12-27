import Foundation
import Testing
@testable import VoiceCore

@Suite struct VoiceIDTests {
    @Test func lockedSessionCannotArmOrEnroll() {
        let scene = Scene().loaded()
        scene.platform.sessionUnlocked = false
        scene.send(#"{"id":"w","op":"wake"}"#)
        scene.send(#"{"id":"e","op":"voice_sample","speakerModel":"bad"}"#)
        #expect(scene.events == [.error(.busy, "Cannot arm wake detection"), .error(.busy, "Cannot enroll a voice now")])
        #expect(scene.platform.onFrames == nil)
        scene.platform.fileInputAllowed = true
        scene.send(#"{"id":"test","op":"wake","file":"example.wav"}"#)
        #expect(scene.events.last == .armed)
    }

    @Test func invalidProfileCannotFallBackToUnverifiedWake() throws {
        let scene = Scene().loaded()
        scene.send(#"{"id":"a","op":"wake","speakerModel":"x"}"#)
        scene.send(#"{"id":"b","op":"wake","speakerProfile":[1,2,3]}"#)
        let values = [Double](repeating: 0.0625, count: 256)
        let vector = String(decoding: try JSONEncoder().encode(values), as: UTF8.self)
        scene.send(#"{"id":"c","op":"wake","speakerModel":"\#(scene.modelPath)","speakerProfile":\#(vector)}"#)
        #expect(scene.events.count == 3)
        #expect(scene.events.last == .error(.badModel, "Voice ID model did not verify"))
        #expect(scene.platform.onFrames == nil)
    }
}

private final class TestSpeaker: SpeakerEmbedding {
    var result: [Float]?
    func embed(_ audio: [Float], enrollment: Bool, reply: DispatchQueue, token: DecodeToken?, done: @escaping ([Float]?) -> Void) {
        done(result)
    }
}

extension VoiceIDTests {
    @Test func pausedWakeChecksTheCommandSpeakerOnce() {
        for match in [false, true] {
            let scene = Scene().loaded()
            let speaker = TestSpeaker()
            speaker.result = match ? [1, 0] : [0, 1]
            let wake = Wake(scene.platform, { scene.now }, { scene.sent.append(($0, $1)) }, makeSpeaker: { _ in speaker })
            wake.arm(id: "w", model: scene.platform.model, language: "en", file: nil,
                     credentials: SpeakerCredentials(model: "fixture", profile: [1, 0]))
            WakeTests().burst(scene, "Hey Spark.")
            scene.now = 3
            WakeTests().burst(scene, "Can you open a Zoom app?")
            let expected: Message = match ? .wakeQuestion("Can you open a Zoom app?", afterWake: true) : .voiceRejected
            #expect(scene.events == [.armed, .waking, expected])
            WakeTests().burst(scene, "Open Zoom.")
            #expect(scene.events.count == 3)
        }
    }

    @Test func wakeAndFollowUpRequireMatchingAudio() {
        for follow in [false, true] {
            for vector: [Float]? in [nil, [1], [0, 1], [0.54, 0.84], [1, 0]] {
                let scene = Scene().loaded()
                let speaker = TestSpeaker()
                speaker.result = vector
                let wake = Wake(scene.platform, { 1 }, { scene.sent.append(($0, $1)) }, makeSpeaker: { _ in speaker })
                wake.arm(id: "w", model: scene.platform.model, language: "en", file: nil,
                         credentials: SpeakerCredentials(model: "fixture", profile: [1, 0]))
                if follow { wake.follow() }
                WakeTests().burst(scene, follow ? "Which chat?" : "Hey Spark, Which chat?")
                let expected: Message = vector == [1, 0] ? .wakeQuestion("Which chat?", verifiedAddressed: !follow, addressed: !follow) : .voiceRejected
                #expect(scene.events == [.armed, expected])
            }
        }
    }
}
