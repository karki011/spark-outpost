import Foundation
import Testing
@testable import VoiceCore

@Suite struct FnDropTests {
    @Test func dropsOnlyTheFnModifierChangeWhileTaking() {
        #expect(dropsKeyEvent(flagsChanged: true, keyCode: fnKeyCode, taking: true))
        #expect(!dropsKeyEvent(flagsChanged: true, keyCode: fnKeyCode, taking: false))
        #expect(!dropsKeyEvent(flagsChanged: true, keyCode: 56, taking: true))
        #expect(!dropsKeyEvent(flagsChanged: false, keyCode: 117, taking: true))
        #expect(!dropsKeyEvent(flagsChanged: false, keyCode: 123, taking: true))
    }
}

@Suite struct FnTwiceTests {
    @Test func twoPressesWithinTheWindowCount() {
        var keys = FnTwice(hold: false)
        #expect(keys.fn(down: true, at: 0) == nil)
        #expect(keys.fn(down: false, at: 0.1) == nil)
        #expect(keys.fn(down: true, at: 0.3) == .fnTwice)
        #expect(keys.fn(down: false, at: 0.35) == nil)
    }

    @Test func pressesTooFarApartDoNotCount() {
        var keys = FnTwice(hold: false)
        _ = keys.fn(down: true, at: 0)
        _ = keys.fn(down: false, at: 0.1)
        #expect(keys.fn(down: true, at: 0.6) == nil)
        _ = keys.fn(down: false, at: 0.7)
        #expect(keys.fn(down: true, at: 0.9) == .fnTwice)
    }

    @Test func fnWithAnotherKeyBetweenDoesNotCount() {
        var keys = FnTwice(hold: false)
        _ = keys.fn(down: true, at: 0)
        keys.otherKey()
        _ = keys.fn(down: false, at: 0.1)
        #expect(keys.fn(down: true, at: 0.2) == nil)
    }

    @Test func interruptedWatchClearsMissedReleasesAndEndsAHold() {
        var keys = FnTwice(hold: true)
        #expect(keys.fn(down: true, at: 0) == nil)
        #expect(keys.activateHold() == .keyDown)
        #expect(keys.reset() == .keyUp)
        #expect(keys.fn(down: false, at: 0.2) == nil)
        #expect(keys.fn(down: true, at: 0.3) == nil)
        #expect(keys.activateHold() == .keyDown)
        #expect(keys.reset() == .keyUp)
        #expect(keys.reset() == nil)
    }

    @Test func aThirdPressStartsAFreshPair() {
        var keys = FnTwice(hold: false)
        _ = keys.fn(down: true, at: 0)
        _ = keys.fn(down: false, at: 0.05)
        #expect(keys.fn(down: true, at: 0.1) == .fnTwice)
        _ = keys.fn(down: false, at: 0.15)
        #expect(keys.fn(down: true, at: 0.2) == nil)
    }

    @Test func commandFnTogglesWithoutStartingAHold() {
        for hold in [false, true] {
            var keys = FnTwice(hold: hold)
            #expect(keys.fn(down: true, at: 0, command: true) == nil)
            keys.otherKey(commandRelease: true)
            #expect(keys.fn(down: false, at: 0.1) == .fnTwice)
            #expect(keys.fn(down: true, at: 1, otherModifier: true) == nil)
            #expect(keys.fn(down: false, at: 1.1) == nil)
        }
    }

    @Test func quickTapAndInterruptedHoldNeverSendUnmatchedEvents() {
        var keys = FnTwice(hold: true)
        #expect(keys.fn(down: true, at: 0) == nil)
        #expect(keys.fn(down: false, at: 0.05) == nil)
        #expect(keys.activateHold() == nil)
        #expect(keys.fn(down: true, at: 1) == nil)
        #expect(keys.reset() == nil)
        #expect(keys.activateHold() == nil)
    }

    @Test func unrelatedChordsDoNotStartOrStopVoice() {
        for command in [true, false] {
            var keys = FnTwice(hold: true)
            #expect(keys.fn(down: true, at: 0, command: command) == nil)
            keys.otherKey()
            #expect(keys.activateHold() == nil)
            #expect(keys.fn(down: false, at: 0.3) == nil)
            #expect(keys.fn(down: true, at: 1, command: command, otherModifier: true) == nil)
            #expect(keys.activateHold() == nil)
            #expect(keys.fn(down: false, at: 1.3) == nil)
        }
    }

    @Test func holdReportsKeyDownThenKeyUp() {
        var keys = FnTwice(hold: true)
        _ = keys.fn(down: true, at: 0)
        _ = keys.fn(down: false, at: 0.1)
        #expect(keys.fn(down: true, at: 0.2) == nil)
        #expect(keys.activateHold() == .keyDown)
        #expect(keys.fn(down: true, at: 0.3) == nil)
        keys.otherKey()
        #expect(keys.fn(down: false, at: 2.0) == .keyUp)
    }
}

@Suite struct TextTests {
    @Test func whisperMarkersAreDropped() {
        #expect(cleanTranscript(" [BLANK_AUDIO] ") == "")
        #expect(cleanTranscript("Open the (upbeat music) dashboards  chat") == "Open the dashboards chat")
    }

    @Test func requestsAreValidated() {
        #expect(parseRequest(#"{"id":"1","op":"listen","purpose":"forever"}"#) == .failure(ParseFailure(id: "1")))
        #expect(parseRequest(#"{"op":"status"}"#) == .failure(ParseFailure(id: nil)))
        let long = String(repeating: "a", count: 2_000)
        guard case .success(let envelope) = parseRequest(#"{"id":"2","op":"listen","purpose":"command","hint":"\#(long)"}"#),
              case .listen(let listen) = envelope.request
        else { Issue.record("not a listen"); return }
        #expect(listen.hint.count == 600)
        #expect(listen.language == "en")
    }

    @Test func messagesAreOneLineOfJson() throws {
        let line = encode(id: "a", .final(text: "who needs me\n", reason: .paused))
        #expect(!line.contains("\n"))
        let object = try #require(try JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any])
        #expect(object["event"] as? String == "final")
        #expect(object["reason"] as? String == "paused")
    }
}
