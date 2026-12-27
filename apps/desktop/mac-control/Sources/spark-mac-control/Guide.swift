import AppKit

// Accessibility uses a top-left origin. AppKit uses the bottom of the primary display.
func showGuide(around target: CGRect, valid: () -> Bool, ready: () -> Void) {
    let app = NSApplication.shared
    app.setActivationPolicy(.prohibited)
    guard let main = NSScreen.screens.first, valid() else { return }
    let rect = CGRect(x: target.minX, y: main.frame.maxY - target.maxY,
                      width: target.width, height: target.height).insetBy(dx: -6, dy: -6)
    let panel = NSPanel(contentRect: rect, styleMask: [.borderless, .nonactivatingPanel],
                        backing: .buffered, defer: false)
    panel.level = .floating
    panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
    panel.hidesOnDeactivate = false
    panel.ignoresMouseEvents = true
    panel.backgroundColor = .clear
    panel.isOpaque = false
    panel.hasShadow = false
    let ring = NSView(frame: CGRect(origin: .zero, size: rect.size))
    ring.wantsLayer = true
    ring.layer?.cornerRadius = min(14, rect.height / 2)
    ring.layer?.borderColor = NSColor(srgbRed: 0, green: 0.68, blue: 0.56, alpha: 1).cgColor
    ring.layer?.borderWidth = 3
    panel.contentView = ring
    panel.orderFrontRegardless()
    ready()
    defer { panel.orderOut(nil) }
    let until = ProcessInfo.processInfo.systemUptime + 6
    while ProcessInfo.processInfo.systemUptime < until {
        RunLoop.current.run(until: Date().addingTimeInterval(0.15))
        if !valid() { break }
    }
}
