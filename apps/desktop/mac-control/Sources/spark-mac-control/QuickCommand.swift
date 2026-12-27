import AppKit
import ApplicationServices
import AudioToolbox
import CoreAudio
import MacControlCore

func available() -> Bool {
    let status = sessionStatus()
    return status.trusted && !status.locked && !status.secureInput
}

private struct Target: Encodable {
    let pid: Int32
    let name: String
    let bundleId: String
    let signature: Signature
}

private func confirm(_ app: NSRunningApplication) -> Bool {
    guard let name = app.localizedName, let id = app.bundleIdentifier else { return false }
    let pid = app.processIdentifier
    let target = Target(pid: pid, name: name, bundleId: id, signature: codeSignature(pid: pid))
    guard let data = try? JSONEncoder().encode(target) else { return false }
    writeLine(String(decoding: data, as: UTF8.self))
    return readLine() == "confirm" && !app.isTerminated && available()
}

private func windowCommand(_ action: String) -> String? {
    let source = RealAXSource()
    guard let app = NSWorkspace.shared.frontmostApplication, app.activationPolicy == .regular else { return nil }
    let process = source.application(pid: app.processIdentifier)
    guard let window = source.element(.focusedWindow, of: process),
          source.text(.subrole, of: window) == kAXStandardWindowSubrole,
          let bounds = frame(window), noWindowSheet(window), confirm(app), app.isActive, noWindowSheet(window),
          source.element(.focusedWindow, of: process) == window, frame(window) == bounds else { return nil }
    if ["close", "hide", "fullscreen", "exit-fullscreen", "zoom"].contains(action) {
        return performWindowAction(action, app: app, window: window, bounds: bounds)
    }
    if action == "minimize" {
        guard AXUIElementSetAttributeValue(window.element, kAXMinimizedAttribute as CFString, kCFBooleanTrue) == .success,
              attribute(kAXMinimizedAttribute, of: window) as? Bool == true else { return nil }
        return "Minimized the window."
    }
    let screens = NSScreen.screens
    guard let top = screens.first?.frame.maxY else { return nil }
    let frames = screens.map { screen -> CGRect in
        var visible = screen.visibleFrame
        visible.origin.y = top - visible.maxY
        return visible
    }
    guard let current = frames.firstIndex(where: { $0.contains(CGPoint(x: bounds.midX, y: bounds.midY)) }) else { return nil }
    let visible = frames[action == "next" ? (current + 1) % frames.count : current]
    guard bounds.width <= visible.width, bounds.height <= visible.height else { return nil }
    var point = CGPoint(x: round(visible.midX - bounds.width / 2), y: round(visible.midY - bounds.height / 2))
    switch action {
    case "left": point.x = visible.minX
    case "right": point.x = visible.maxX - bounds.width
    case "top": point.y = visible.minY
    case "bottom": point.y = visible.maxY - bounds.height
    case "center": break
    case "next" where frames.count > 1: break
    default: return nil
    }
    guard let value = AXValueCreate(.cgPoint, &point), available(), app.isActive,
          source.element(.focusedWindow, of: process) == window,
          AXUIElementSetAttributeValue(window.element, kAXPositionAttribute as CFString, value) == .success,
          let actual = frame(window), abs(actual.minX - point.x) < 2, abs(actual.minY - point.y) < 2 else { return nil }
    return "Moved the window."
}

private func musicCommand(_ action: String) -> String? {
    let labels = ["pause": ["Pause"], "resume": ["Play"], "next": ["Next", "Next Song"],
                  "previous": ["Previous", "Previous Song"]]
    guard let names = labels[action],
          let app = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.Music").first,
          confirm(app) else { return nil }
    let source = RealAXSource()
    let process = source.application(pid: app.processIdentifier)
    guard let bar = source.element(.menuBar, of: process),
          let controls = source.elements(.children, of: bar).first(where: { source.text(.title, of: $0) == "Controls" }),
          let menu = source.elements(.children, of: controls).first else { return nil }
    let matches = source.elements(.children, of: menu).filter {
        names.contains(source.text(.title, of: $0) ?? "") && source.text(.role, of: $0) == kAXMenuItemRole
    }
    guard matches.count == 1, let item = matches.first, source.flag(.enabled, of: item) == true,
          available(), !app.isTerminated, names.contains(source.text(.title, of: item) ?? ""),
          (try? source.perform(kAXPressAction, on: item)) != nil else { return nil }
    return "Sent \(action) to Music."
}

private func outputDevice() -> AudioDeviceID? {
    var property = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultOutputDevice,
        mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var device: AudioDeviceID = 0
    var size = UInt32(MemoryLayout.size(ofValue: device))
    guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &property, 0, nil, &size, &device) == noErr,
          device != kAudioObjectUnknown else { return nil }
    return device
}

private func volumeCommand(_ action: String) -> String? {
    guard let device = outputDevice() else { return nil }
    writeLine("volume")
    guard readLine() == "confirm", available(), outputDevice() == device else { return nil }
    let mute = action == "mute" || action == "unmute"
    var property = AudioObjectPropertyAddress(mSelector: mute ? kAudioDevicePropertyMute : kAudioHardwareServiceDeviceProperty_VirtualMainVolume,
        mScope: kAudioDevicePropertyScopeOutput, mElement: kAudioObjectPropertyElementMain)
    var bits: UInt32 = 0
    var size = UInt32(MemoryLayout.size(ofValue: bits))
    guard AudioObjectGetPropertyData(device, &property, 0, nil, &size, &bits) == noErr else { return nil }
    if mute {
        var target: UInt32 = action == "mute" ? 1 : 0
        guard AudioObjectSetPropertyData(device, &property, 0, nil, size, &target) == noErr,
              AudioObjectGetPropertyData(device, &property, 0, nil, &size, &bits) == noErr, bits == target else { return nil }
        return target == 1 ? "Muted the output." : "Unmuted the output."
    }
    let volume = Float(bitPattern: bits)
    guard (0...1).contains(volume) else { return nil }
    var level: Float
    switch action {
    case "read": return "Output volume is \(Int((volume * 100).rounded()))%."
    case "up": level = min(1, volume + 0.05)
    case "down": level = max(0, volume - 0.05)
    default:
        guard let percent = Int(action), (0...100).contains(percent) else { return nil }
        level = Float(percent) / 100
    }
    guard AudioObjectSetPropertyData(device, &property, 0, nil, size, &level) == noErr else { return nil }
    var actual: Float = 0
    guard AudioObjectGetPropertyData(device, &property, 0, nil, &size, &actual) == noErr,
          abs(level - actual) < 0.02 else { return nil }
    return "Output volume is \(Int((actual * 100).rounded()))%."
}

func runQuickCommand() {
    guard available(), let line = readLine() else { return }
    let parts = line.components(separatedBy: ":")
    guard parts.count == 2 else { return }
    let message: String?
    switch parts[0] {
    case "export": message = terminalExport(parts[1])
    case "open": message = directApp(parts[1])
    case "volume": message = volumeCommand(parts[1])
    case "window": message = windowCommand(parts[1])
    case "music": message = musicCommand(parts[1])
    default: return
    }
    if let message { writeLine(message) }
}
