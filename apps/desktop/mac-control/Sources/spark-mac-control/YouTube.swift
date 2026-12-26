import AppKit
import ApplicationServices
import Foundation
import MacControlCore

private struct Selection: Decodable {
    let browser: String
    let query: String
    let position: Int
}

private func attribute(_ node: AXUIElement, _ key: String) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(node, key as CFString, &value) == .success else { return nil }
    return value
}

private func children(_ node: AXUIElement) -> [AXUIElement] {
    attribute(node, "AXChildren") as? [AXUIElement] ?? []
}

private func matches(_ page: AXUIElement, _ query: String) -> Bool {
    guard let url = attribute(page, "AXURL") as? URL else { return false }
    return YouTubeResults.matches(url, query: query)
}

private func result(_ page: AXUIElement, _ position: Int) -> String? {
    var pending = [page]
    var results = YouTubeResults()
    for _ in 0..<3000 {
        guard let node = pending.popLast() else { break }
        let role = attribute(node, "AXRole") as? String
        if role == "AXWebArea" && !CFEqual(page, node) { continue }
        if role == "AXLink" {
            let identifier = attribute(node, "AXDOMIdentifier") as? String
            if identifier == "video-title", let url = attribute(node, "AXURL") as? URL,
               let id = results.consider(url, identifier: identifier, position: position) { return id }
            continue
        }
        if role != "AXStaticText" && role != "AXButton" && role != "AXImage" {
            pending.append(contentsOf: children(node).reversed())
        }
    }
    return nil
}

func browserRoot(_ browser: String) -> AXUIElement? {
    let status = sessionStatus()
    let safari = browser == "Safari"
    let bundle = safari ? "com.apple.Safari" : "com.google.Chrome"
    let path = safari ? "/Applications/Safari.app" : "/Applications/Google Chrome.app"
    guard safari || browser == "Chrome",
          status.trusted, !status.locked, !status.secureInput,
          let app = NSRunningApplication.runningApplications(withBundleIdentifier: bundle).first,
          app.bundleURL?.resolvingSymlinksInPath().path == URL(fileURLWithPath: path).resolvingSymlinksInPath().path else { return nil }
    let signature = codeSignature(pid: app.processIdentifier)
    guard signature.valid, safari ? signature.apple : signature.teamId == "EQHXZ8M8AV" else { return nil }
    let root = AXUIElementCreateApplication(app.processIdentifier)
    if !safari { AXUIElementSetAttributeValue(root, "AXManualAccessibility" as CFString, kCFBooleanTrue) }
    return root
}

private func selectedVideo(_ request: Selection) -> String? {
    guard (1...5).contains(request.position), let root = browserRoot(request.browser) else { return nil }
    guard let focused = attribute(root, "AXFocusedWindow"), CFGetTypeID(focused) == AXUIElementGetTypeID() else { return nil }
    let window = focused as! AXUIElement
    var pending = [window]
    for _ in 0..<600 {
        guard let node = pending.popLast() else { break }
        if attribute(node, "AXRole") as? String == "AXWebArea" {
            guard matches(node, request.query) else { continue }
            let id = result(node, request.position)
            let end = sessionStatus()
            guard !end.locked, !end.secureInput, end.trusted, matches(node, request.query),
                  let active = attribute(root, "AXFocusedWindow"), CFEqual(active, window) else { return nil }
            return id
        }
        pending.append(contentsOf: children(node).reversed())
    }
    return nil
}

func runYouTube() {
    guard let line = readLine(), let request = try? JSONDecoder().decode(Selection.self, from: Data(line.utf8)),
          let id = selectedVideo(request) else { return }
    print(id)
}
