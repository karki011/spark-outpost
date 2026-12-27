import AppKit
import MacControlCore

func showGuide(around target: CGRect, style: String = "ring", caption: String? = nil,
               strokes: [[[Double]]] = [], valid: () -> Bool, active: () -> Bool, clicked: () -> Void,
               ready: () -> Void) throws {
    let app = NSApplication.shared
    app.setActivationPolicy(.prohibited)
    guard let main = NSScreen.screens.first, valid() else { throw ScreenError.changed }
    let rect = CGRect(x: target.minX, y: main.frame.maxY - target.maxY, width: target.width, height: target.height)
    let centre = CGPoint(x: rect.midX, y: rect.midY)
    guard let screen = NSScreen.screens.first(where: { $0.frame.contains(centre) }) else { throw ScreenError.changed }
    let ink = GuideInk(target: rect, screen: screen, style: style, caption: caption)
    let panel = NSPanel(contentRect: ink.frame, styleMask: [.borderless, .nonactivatingPanel],
                        backing: .buffered, defer: false)
    panel.level = .floating
    panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
    panel.hidesOnDeactivate = false
    panel.ignoresMouseEvents = true
    panel.backgroundColor = .clear
    panel.isOpaque = false
    panel.hasShadow = false
    panel.contentView = ink.view
    ink.draw(strokes: strokes)
    guard valid() else { throw ScreenError.changed }
    let guided = style != "ring" || caption != nil || !strokes.isEmpty
    var pressed = false
    var completed = false
    let start = ProcessInfo.processInfo.systemUptime
    var monitor: Any?
    if guided {
        monitor = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .leftMouseUp]) { event in
            guard event.timestamp >= start else { return }
            let inside = rect.contains(event.locationInWindow)
            if event.type == .leftMouseDown {
                pressed = inside
            } else {
                completed = pressed && inside
                pressed = false
            }
        }
    }
    defer {
        if let monitor { NSEvent.removeMonitor(monitor) }
        panel.orderOut(nil)
    }
    panel.orderFrontRegardless()
    ready()
    let until = start + (guided ? 30 : 6)
    while ProcessInfo.processInfo.systemUptime < until {
        let next = Date().addingTimeInterval(0.18)
        while !completed, Date() < next,
              let event = app.nextEvent(matching: .any, until: next, inMode: .default, dequeue: true) {
            app.sendEvent(event)
        }
        if completed {
            if active() { clicked() }
            return
        }
        if !(pressed ? active() : valid()) { return }
    }
}
