import ApplicationServices
import CoreGraphics
import Foundation
import VoiceCore

final class KeyMonitor {
    private var tap: CFMachPort?
    private var source: CFRunLoopSource?
    private var detector = FnTwice(hold: false)
    private var onKey: ((KeyEvent) -> Void)?
    private var taking = false

    static func allowed() -> Bool {
        CGPreflightListenEventAccess()
    }

    func watch(hold: Bool, take: Bool, onKey: @escaping (KeyEvent) -> Void) -> KeyWatch? {
        stop()
        detector = FnTwice(hold: hold)
        self.onKey = onKey
        if take && AXIsProcessTrusted(), let tap = makeTap(taking: true) {
            start(tap, taking: true)
            return .taking
        }
        guard Self.allowed() else {
            _ = CGRequestListenEventAccess()
            self.onKey = nil
            return nil
        }
        guard let tap = makeTap(taking: false) else {
            self.onKey = nil
            return nil
        }
        start(tap, taking: false)
        return .listening
    }

    func stop() {
        if let source { CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes) }
        if let tap { CGEvent.tapEnable(tap: tap, enable: false) }
        tap = nil
        source = nil
        onKey = nil
        taking = false
    }

    private func makeTap(taking: Bool) -> CFMachPort? {
        let mask = (1 << CGEventType.flagsChanged.rawValue) | (1 << CGEventType.keyDown.rawValue)
        let pointer = Unmanaged.passUnretained(self).toOpaque()
        return CGEvent.tapCreate(
            tap: taking ? .cghidEventTap : .cgSessionEventTap,
            place: .headInsertEventTap,
            options: taking ? .defaultTap : .listenOnly,
            eventsOfInterest: CGEventMask(mask),
            callback: { _, type, event, info in
                guard let info else { return Unmanaged.passUnretained(event) }
                let monitor = Unmanaged<KeyMonitor>.fromOpaque(info).takeUnretainedValue()
                return monitor.handle(type, event) ? nil : Unmanaged.passUnretained(event)
            },
            userInfo: pointer)
    }

    private func start(_ tap: CFMachPort, taking: Bool) {
        let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: tap, enable: true)
        self.tap = tap
        self.source = source
        self.taking = taking
    }

    private func handle(_ type: CGEventType, _ event: CGEvent) -> Bool {
        observe(type, event)
        return dropsKeyEvent(
            flagsChanged: type == .flagsChanged,
            keyCode: event.getIntegerValueField(.keyboardEventKeycode),
            taking: taking)
    }

    private func observe(_ type: CGEventType, _ event: CGEvent) {
        let now = ProcessInfo.processInfo.systemUptime
        switch type {
        case .tapDisabledByTimeout, .tapDisabledByUserInput:
            if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
        case .keyDown:
            detector.otherKey()
        case .flagsChanged:
            guard event.getIntegerValueField(.keyboardEventKeycode) == fnKeyCode else {
                detector.otherKey()
                return
            }
            let down = event.flags.contains(.maskSecondaryFn)
            if let key = detector.fn(down: down, at: now) { onKey?(key) }
        default:
            break
        }
    }
}
