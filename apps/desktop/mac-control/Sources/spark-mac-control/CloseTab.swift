import AppKit
import ApplicationServices

private func value(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var result: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &result) == .success else { return nil }
    return result
}

private func children(_ element: AXUIElement) -> [AXUIElement] {
    value(element, "AXChildren") as? [AXUIElement] ?? []
}

private func selectedWindow(_ root: AXUIElement) -> AXUIElement? {
    guard let window = value(root, "AXFocusedWindow"), CFGetTypeID(window) == AXUIElementGetTypeID() else { return nil }
    return (window as! AXUIElement)
}

private func tabs(_ window: AXUIElement, safari: Bool) -> [AXUIElement]? {
    var stack = [window]
    var found: [AXUIElement]?
    for _ in 0..<700 {
        guard let node = stack.popLast() else { return found }
        guard let role = value(node, "AXRole") as? String else { continue }
        if role == "AXSheet" || role == "AXDialog" { return nil }
        if role == "AXWebArea" || role == "AXRadioButton" { continue }
        let items = children(node)
        if safari ? role == "AXOpaqueProviderGroup" : (role == "AXTabGroup" || role == "AXList") {
            let group = items.filter {
                value($0, "AXSubrole") as? String == "AXTabButton"
                    && value($0, "AXRole") as? String == "AXRadioButton"
            }
            if !group.isEmpty {
                guard found == nil else { return nil }
                found = group
                continue
            }
        }
        stack.append(contentsOf: items)
    }
    return nil
}

private func selected(_ tabs: [AXUIElement]) -> AXUIElement? {
    let active = tabs.filter { value($0, "AXValue") as? Int == 1 }
    return active.count == 1 ? active.first : nil
}

private func closeAction(_ tab: AXUIElement, safari: Bool) -> (AXUIElement, String)? {
    if safari {
        var actions: CFArray?
        guard AXUIElementCopyActionNames(tab, &actions) == .success,
              let name = (actions as? [String])?.first(where: {
                  $0.hasPrefix("Name:close tab\n") && $0.hasSuffix("\nSelector:_closeButtonClicked:")
              }) else { return nil }
        return (tab, name)
    }
    var actions: CFArray?
    let close = "Name:Close\nTarget:0x0\nSelector:(null)"
    if AXUIElementCopyActionNames(tab, &actions) == .success,
       (actions as? [String])?.contains(close) == true {
        return (tab, close)
    }
    let buttons = children(tab).filter {
        value($0, "AXRole") as? String == "AXButton" && ["Close", "Close tab", "Close Tab"].contains(value($0, "AXTitle") as? String ?? "")
    }
    guard buttons.count == 1 else { return nil }
    return (buttons[0], "AXPress")
}

private func revealTabs(_ app: TabBrowser, window: AXUIElement) -> (() -> Void)? {
    guard let active = NSWorkspace.shared.frontmostApplication, active.processIdentifier == app.pid,
          active.bundleIdentifier == "company.thebrowser.dia",
          let origin = CGEvent(source: nil)?.location,
          !CGEventSource.buttonState(.combinedSessionState, button: .left),
          !CGEventSource.buttonState(.combinedSessionState, button: .right),
          let raw = value(window, "AXFrame"), CFGetTypeID(raw) == AXValueGetTypeID() else { return nil }
    var frame = CGRect.zero
    guard AXValueGetValue(raw as! AXValue, .cgRect, &frame), frame.height > 150 else { return nil }
    let point = CGPoint(x: frame.minX + 3, y: frame.minY + min(210, frame.height / 2))
    var hit: AXUIElement?
    guard AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(), Float(point.x), Float(point.y), &hit) == .success,
          let hit, CFEqual(hit, window) || value(hit, "AXWindow").map({ CFEqual($0, window) }) == true else { return nil }
    func hover(_ location: CGPoint) {
        CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: location,
                mouseButton: .left)?.post(tap: .cghidEventTap)
    }
    hover(point)
    return {
        if CGEvent(source: nil)?.location == point { hover(origin) }
    }
}

func runCloseTab() {
    guard let browser = readLine(), let app = TabBrowser.resolve(browser) else { return }
    let root = app.root
    guard let window = selectedWindow(root), let title = value(window, "AXTitle") as? String,
          !title.isEmpty, title.count <= 300 else { return }
    let safari = app.safari
    var list = tabs(window, safari: safari)
    let restore = list == nil ? revealTabs(app, window: window) : nil
    defer { restore?() }
    if restore != nil {
        for _ in 0..<12 {
            Thread.sleep(forTimeInterval: 0.05)
            list = tabs(window, safari: safari)
            if list != nil { break }
        }
    }
    guard let before = list, before.count > 1,
          let tab = selected(before), closeAction(tab, safari: safari) != nil,
          let preview = try? JSONEncoder().encode(["name": app.name]) else { return }
    FileHandle.standardOutput.write(preview + Data([10]))
    guard readLine() == "confirm",
          (restore == nil && browser.lowercased() != "browser") || NSWorkspace.shared.frontmostApplication?.processIdentifier == app.pid, let checked = TabBrowser.resolve(browser, pinned: app.pid),
          CFEqual(root, checked.root), checked.name == app.name,
          let live = tabs(window, safari: safari), live == before, selected(live) == tab,
          let (button, action) = closeAction(tab, safari: safari),
          selectedWindow(root) == window, value(window, "AXTitle") as? String == title else { return }
    let status = sessionStatus()
    guard !status.locked, status.trusted, !status.secureInput else { return }
    let remaining = before.filter { $0 != tab }
    let survivor = safari && remaining.count == 1 ? value(remaining[0], "AXTitle") as? String : nil
    let outcome = AXUIElementPerformAction(button, action as CFString)
    for _ in 0..<15 {
        Thread.sleep(forTimeInterval: 0.1)
        guard selectedWindow(root) == window else { break }
        if outcome == .success, let survivor, !survivor.isEmpty, survivor != title,
           value(window, "AXTitle") as? String == survivor,
           value(tab, "AXRole") == nil {
            let roles = children(window).compactMap { value($0, "AXRole") as? String }
            if roles.contains("AXSplitGroup"), !roles.contains("AXOpaqueProviderGroup"),
               !roles.contains("AXSheet"), !roles.contains("AXDialog") {
                print("closed")
                return
            }
        }
        if let after = tabs(window, safari: safari), after == remaining,
           selected(after) != nil {
            print("closed")
            return
        }
    }
    print(outcome == .success ? "unverified" : "failed")
}
