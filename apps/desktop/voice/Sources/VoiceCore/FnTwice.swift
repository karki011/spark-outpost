import Foundation

public enum KeyEvent: String, Sendable {
    case fnTwice = "fn_twice"
    case keyDown = "key_down"
    case keyUp = "key_up"
}

public enum KeyWatch: Sendable {
    case off
    case listening
    case taking
}

public let fnKeyCode: Int64 = 63

public func dropsKeyEvent(flagsChanged: Bool, keyCode: Int64, taking: Bool) -> Bool {
    taking && flagsChanged && keyCode == fnKeyCode
}

public struct FnTwice {
    public static let window: Double = 0.4

    private enum State { case idle, ignored, arming, holding, command }
    private let hold: Bool
    private var state: State = .idle
    private var lastPress: Double?

    public init(hold: Bool) {
        self.hold = hold
    }

    public var arming: Bool { state == .arming }

    public mutating func fn(down: Bool, at time: Double, command: Bool = false, otherModifier: Bool = false) -> KeyEvent? {
        if !down {
            defer { state = .idle }
            if state == .holding { return .keyUp }
            if state == .command && !otherModifier { return .fnTwice }
            return nil
        }
        guard state == .idle else { return nil }
        state = .ignored
        if otherModifier || command {
            lastPress = nil
            if command && !otherModifier { state = .command }
            return nil
        }
        if hold {
            state = .arming
            return nil
        }
        if let last = lastPress, time - last <= Self.window {
            lastPress = nil
            return .fnTwice
        }
        lastPress = time
        return nil
    }

    public mutating func activateHold() -> KeyEvent? {
        guard arming else { return nil }
        state = .holding
        return .keyDown
    }

    public mutating func reset() -> KeyEvent? {
        let release = state == .holding
        self = FnTwice(hold: hold)
        return release ? .keyUp : nil
    }

    public mutating func otherKey(commandRelease: Bool = false) {
        lastPress = nil
        if state == .arming || (state == .command && !commandRelease) { state = .ignored }
    }
}
