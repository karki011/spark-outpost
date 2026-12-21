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

    var active: Bool {
        guard let tap, CFMachPortIsValid(tap) else { return false }
        return CGEvent.tapIsEnabled(tap: tap)
    }

    static func allowed() -> Bool {
        CGPreflightListenEventAccess()
    }

    func watch(hold: Bool, take: Bool, onKey: @escaping (KeyEvent) -> Void) -> KeyWatch? {
        stop()
        detector = FnTwice(hold: hold)
        self.onKey = onKey
        if take {
            guard AXIsProcessTrusted(), let tap = makeTap(taking: true) else {
                stop()
                return nil
            }
            return start(tap, taking: true) ? .taking : nil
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
        return start(tap, taking: false) ? .listening : nil
    }

    func stop() {
        if let source { CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes) }
        if let tap { CFMachPortInvalidate(tap) }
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

    private func start(_ tap: CFMachPort, taking: Bool) -> Bool {
        guard let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0) else {
            CFMachPortInvalidate(tap)
            stop()
            return false
        }
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: tap, enable: true)
        self.tap = tap
        self.source = source
        self.taking = taking
        guard active else {
            stop()
            return false
        }
        return true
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
            if detector.reset() == .keyUp { onKey?(.keyUp) }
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
