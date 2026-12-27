import AppKit
import ApplicationServices
import MacControlCore

func noWindowSheet(_ window: AXHandle) -> Bool {
    guard let children = attribute(kAXChildrenAttribute, of: window) as? [AXUIElement] else { return false }
    return !children.contains { attribute(kAXRoleAttribute, of: AXHandle(element: $0)) as? String == kAXSheetRole }
}

private func waitForWindow(_ check: () -> Bool) -> Bool {
    let end = ProcessInfo.processInfo.systemUptime + 1.5
    repeat {
        if check() { return true }
        RunLoop.current.run(until: Date().addingTimeInterval(0.05))
    } while ProcessInfo.processInfo.systemUptime < end
    return false
}

func performWindowAction(_ action: String, app: NSRunningApplication, window: AXHandle, bounds: CGRect) -> String? {
    let source = RealAXSource()
    let process = source.application(pid: app.processIdentifier)
    func ready() -> Bool {
        available() && app.isActive && !app.isTerminated && noWindowSheet(window)
            && frame(window) == bounds && source.element(.focusedWindow, of: process) == window
    }
    switch action {
    case "close":
        guard let raw = attribute(kAXCloseButtonAttribute, of: window),
              CFGetTypeID(raw) == AXUIElementGetTypeID() else { return nil }
        let button = AXHandle(element: raw as! AXUIElement)
        guard source.text(.subrole, of: button) == kAXCloseButtonSubrole,
              source.flag(.enabled, of: button) == true, ready(),
              let owner = attribute(kAXWindowAttribute, of: button), CFEqual(owner, window.element),
              (try? source.perform(AXName.press, on: button)) != nil else { return nil }
        let closed = waitForWindow {
            if app.isTerminated { return true }
            guard let windows = attribute(kAXWindowsAttribute, of: process) as? [AXUIElement] else { return false }
            return !windows.contains { CFEqual($0, window.element) }
        }
        return closed ? "Closed the window." : "window:unconfirmed"
    case "hide":
        guard ready(), app.hide(), waitForWindow({ app.isHidden }) else { return nil }
        return "Hid the app."
    case "fullscreen", "exit-fullscreen":
        let enter = action == "fullscreen"
        guard let current = attribute("AXFullScreen", of: window) as? Bool else { return nil }
        if current != enter {
            guard ready(), AXUIElementSetAttributeValue(window.element, "AXFullScreen" as CFString,
                  enter ? kCFBooleanTrue : kCFBooleanFalse) == .success,
                  waitForWindow({ attribute("AXFullScreen", of: window) as? Bool == enter }) else { return nil }
        }
        return enter ? "Entered full screen." : "Exited full screen."
    case "zoom":
        guard let raw = attribute(kAXZoomButtonAttribute, of: window),
              CFGetTypeID(raw) == AXUIElementGetTypeID() else { return nil }
        let button = AXHandle(element: raw as! AXUIElement)
        let zoom = source.actionNames(of: button).contains("AXZoomWindow") ? "AXZoomWindow" : AXName.press
        guard zoom != AXName.press || source.text(.subrole, of: button) == kAXZoomButtonSubrole,
              source.flag(.enabled, of: button) == true, ready(),
              (try? source.perform(zoom, on: button)) != nil,
              waitForWindow({ frame(window).map { $0 != bounds } ?? false }) else { return nil }
        return "Resized the window."
    default: return nil
    }
}
