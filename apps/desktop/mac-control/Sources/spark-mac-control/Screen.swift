import AppKit
import ApplicationServices
import MacControlCore

private struct ScreenReply: Encodable {
    var ok = true
    var pid: Int32
    var bundleId: String
    var name: String
    var signature: Signature
    var token: String
    var guideKey: String?
    var window: String?
    var text: String?
    var image: String?
    var bounds: ScreenBounds?
}

func attribute(_ name: String, of handle: AXHandle) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(handle.element, name as CFString, &value) == .success else {
        return nil
    }
    return value
}

func frame(_ handle: AXHandle) -> CGRect? {
    var origin = CGPoint.zero
    var size = CGSize.zero
    guard let point = attribute(kAXPositionAttribute, of: handle),
          let dimensions = attribute(kAXSizeAttribute, of: handle),
          CFGetTypeID(point) == AXValueGetTypeID(), CFGetTypeID(dimensions) == AXValueGetTypeID(),
          AXValueGetValue(point as! AXValue, .cgPoint, &origin),
          AXValueGetValue(dimensions as! AXValue, .cgSize, &size),
          size.width > 0, size.height > 0 else { return nil }
    let rect = CGRect(origin: origin, size: size)
    return rect.isInfinite || rect.isNull ? nil : rect
}

private func windowNumber(_ pid: Int32, bounds: CGRect) throws -> CGWindowID {
    guard let windows = CGWindowListCopyWindowInfo(
        [.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID
    ) as? [[String: Any]] else { throw ScreenError.unavailable }
    let ids = windows.compactMap { window -> CGWindowID? in
        guard window[kCGWindowOwnerPID as String] as? Int32 == pid,
              window[kCGWindowLayer as String] as? Int == 0,
              let box = window[kCGWindowBounds as String] as? [String: Any],
              let rect = CGRect(dictionaryRepresentation: box as CFDictionary),
              rect.integral == bounds.integral else { return nil }
        return window[kCGWindowNumber as String] as? CGWindowID
    }
    guard ids.count == 1, let id = ids.first else { throw ScreenError.unavailable }
    return id
}

private struct ScreenContext {
    let source = RealAXSource()
    let pid: Int32
    let bundleId: String
    let window: AXHandle
    let number: CGWindowID
    let bounds: CGRect
    let title: String
    let initial: ScreenReply

    init() throws {
        let status = sessionStatus()
        guard !status.locked else { throw ScreenError.locked }
        guard !status.secureInput else { throw ScreenError.secure }
        guard status.trusted else { throw ScreenError.accessibility }
        guard let pid = status.frontmostPid, let app = NSRunningApplication(processIdentifier: pid),
              app.activationPolicy == .regular, let bundleId = app.bundleIdentifier,
              let name = app.localizedName else { throw ScreenError.unavailable }
        let signature = codeSignature(pid: pid)
        guard signature.valid, !bundleId.lowercased().hasPrefix("com.apple.") || signature.apple else {
            throw ScreenError.unavailable
        }
        let application = source.application(pid: pid)
        guard let window = source.element(.focusedWindow, of: application),
              let bounds = frame(window) else { throw ScreenError.unavailable }
        let number = try windowNumber(pid, bounds: bounds)
        let title = source.text(.title, of: window) ?? ""
        let token = try screenToken([
            String(pid), bundleId, name, signature.teamId ?? "", String(signature.apple),
            String(app.launchDate?.timeIntervalSince1970 ?? 0), String(number),
            NSStringFromRect(bounds), title, source.text(.identifier, of: window) ?? "",
        ])
        self.pid = pid
        self.bundleId = bundleId
        self.window = window
        self.number = number
        self.bounds = bounds
        self.title = title
        initial = ScreenReply(
            pid: pid, bundleId: bundleId, name: name, signature: signature, token: token
        )
    }

    func revalidate() throws {
        let latest = try ScreenContext()
        guard latest.window == window, latest.initial.token == initial.token else { throw ScreenError.changed }
    }

    func visibleText(_ element: AXHandle, _ identity: Identity) -> String? {
        guard let rect = frame(element), rect.intersects(bounds) else { return nil }
        let name = identity.title ?? identity.description
        var content: String?
        if identity.role == "AXTextArea" {
            if let selected = attribute(kAXSelectedTextAttribute, of: element) as? String, !selected.isEmpty {
                content = selected
            } else if let range = attribute(kAXVisibleCharacterRangeAttribute, of: element) {
                var value: CFTypeRef?
                if AXUIElementCopyParameterizedAttributeValue(
                    element.element, kAXStringForRangeParameterizedAttribute as CFString, range, &value
                ) == .success { content = value as? String }
            }
        } else if ["AXStaticText", "AXTextField", "AXCheckBox", "AXRadioButton", "AXPopUpButton"].contains(identity.role) {
            content = source.valueText(of: element)
        }
        let selected = source.isSelected(element, identity: identity, value: content) ? "[selected]" : nil
        let pieces = [selected, name, content == name ? nil : content].compactMap { $0 }.filter { !$0.isEmpty }
        return pieces.isEmpty ? nil : identity.role + " " + pieces.joined(separator: " ")
    }

    func perform(_ request: ScreenRequest) throws -> ScreenReply {
        try request.validate(pid: pid, bundleId: bundleId, windowToken: initial.token)
        var response = initial
        if request.op == .front { return response }
        if request.op == .guide || request.op == .guidePress {
            let match = try readScreen(source, window: window, target: request.target,
                                       guideOnly: true, visibleText: { _, _ in nil })
            guard let button = match.button, let identity = match.identity, let target = request.target,
                  let rect = frame(button), bounds.contains(rect) else {
                throw ScreenError.unavailable
            }
            try revalidate()
            func active() -> Bool {
                let status = sessionStatus()
                return status.trusted && !status.secureInput && !status.locked && status.frontmostPid == pid
            }
            func matches() -> Bool {
                guard active(),
                      source.element(.focusedWindow, of: source.application(pid: pid)) == window,
                      source.identity(of: button) == identity, frame(button) == rect, frame(window) == bounds,
                      source.flag(.enabled, of: button) == true else { return false }
                var hit: AXUIElement?
                return AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(),
                    Float(rect.midX), Float(rect.midY), &hit) == .success &&
                    hit.map { CFEqual($0, button.element) } == true
            }
            guard matches() else { throw ScreenError.changed }
            response.bounds = ScreenBounds(rect)
            if identity.role == "AXButton", isNavigationLabel(target),
               source.actionNames(of: button).contains(AXName.press) {
                response.guideKey = try screenToken([
                    initial.token, target, identity.role, identity.subrole ?? "", identity.title ?? "",
                    identity.description ?? "", identity.identifier ?? "", NSStringFromRect(rect),
                ] + match.context)
            }
            if request.op == .guidePress {
                guard let key = response.guideKey, request.token == key, matches() else { throw ScreenError.changed }
                do { try source.perform(AXName.press, on: button) }
                catch { throw ScreenError.pressFailed }
                return response
            }
            let line = String(decoding: try JSONEncoder().encode(response), as: UTF8.self)
            try showGuide(around: rect, style: request.style ?? "ring", caption: request.caption,
                          strokes: request.strokes ?? [], valid: matches, active: active, clicked: { writeLine("clicked") }) { writeLine(line) }
            exit(0)
        }
        var snapshot = try readScreen(source, window: window, target: request.target, visibleText: visibleText)
        try revalidate()
        response.window = clip(title, Limits.title)
        response.text = clip(snapshot.text, 12000)
        if request.visual == true {
            guard #available(macOS 14, *) else { throw ScreenError.unsupported }
            guard !snapshot.truncated else { throw ScreenError.unavailable }
            let image = try screenImage(pid: pid, number: number, bounds: bounds, crop: request.crop)
            try revalidate()
            let check = try readScreen(
                source, window: window, target: request.target, labels: image.labels,
                frame: frame, visibleText: visibleText
            )
            guard !check.truncated, check.text == snapshot.text else { throw ScreenError.changed }
            snapshot = check
            if request.op == .read {
                response.image = image.jpeg
                response.text = clip(request.crop == nil ? image.text + "\n" + snapshot.text : image.text, 12000)
            }
            try revalidate()
        }
        guard let button = snapshot.button, let identity = snapshot.identity, let rect = frame(button),
              bounds.contains(rect), let target = request.target else {
            if request.op == .press { throw ScreenError.changed }
            return response
        }
        response.bounds = ScreenBounds(rect)
        response.token = try screenToken([
            initial.token, request.visual == true ? "visual" : "text", target, identity.role, identity.subrole ?? "", identity.title ?? "",
            identity.description ?? "", identity.identifier ?? "", NSStringFromRect(rect), snapshot.text,
        ] + snapshot.context)
        if request.op == .press {
            guard request.token == response.token else { throw ScreenError.changed }
            try revalidate()
            var hit: AXUIElement?
            guard AXUIElementCopyElementAtPosition(
                AXUIElementCreateSystemWide(), Float(rect.midX), Float(rect.midY), &hit
            ) == .success, let hit, CFEqual(hit, button.element),
                  source.flag(.enabled, of: button) == true else { throw ScreenError.changed }
            do { try source.perform(AXName.press, on: button) }
            catch { throw ScreenError.pressFailed }
            response.text = nil
        }
        return response
    }
}

func runScreen() {
    do {
        guard let line = readLine(), line.utf8.count <= 32768,
              let request = try? JSONDecoder().decode(ScreenRequest.self, from: Data(line.utf8)) else {
            throw ScreenError.invalid
        }
        let reply = try ScreenContext().perform(request)
        writeLine(String(decoding: try JSONEncoder().encode(reply), as: UTF8.self))
    } catch {
        let reason = (error as? ScreenError) ?? .unavailable
        writeLine(#"{"ok":false,"error":"\#(reason.rawValue)"}"#)
    }
}
