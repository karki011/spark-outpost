import AppKit
import ApplicationServices

struct TabBrowser {
    let name: String
    let safari: Bool
    let root: AXUIElement
    let pid: pid_t

    static func resolve(_ request: String, pinned: pid_t? = nil) -> TabBrowser? {
        let status = sessionStatus()
        guard status.trusted, !status.locked, !status.secureInput else { return nil }
        let workspace = NSWorkspace.shared
        let paths = Set(workspace.urlsForApplications(toOpen: URL(string: "https://example.com")!)
            .map { $0.resolvingSymlinksInPath().path })
        let foreground = pinned ?? workspace.frontmostApplication?.processIdentifier
        let candidates = workspace.runningApplications.filter { app in
            guard app.activationPolicy == .regular, !app.isTerminated,
                  let url = app.bundleURL, paths.contains(url.resolvingSymlinksInPath().path),
                  let name = app.localizedName else { return false }
            let key = request.lowercased()
            if key == "browser" { return app.processIdentifier == foreground }
            let names = [name, url.deletingPathExtension().lastPathComponent].map { $0.lowercased() }
            return names.contains(key) || names.contains(key + " browser")
                || names.contains("google " + key) || names.contains("microsoft " + key)
        }
        guard candidates.count == 1, let app = candidates.first, let name = app.localizedName,
              pinned == nil || pinned == app.processIdentifier else { return nil }
        let safari = app.bundleIdentifier == "com.apple.Safari"
        let chrome = app.bundleIdentifier == "com.google.Chrome"
        let pid = app.processIdentifier
        if safari || chrome {
            let label = safari ? "Safari" : "Chrome"
            guard let root = browserRoot(label) else { return nil }
            var actual: pid_t = 0
            guard AXUIElementGetPid(root, &actual) == .success, actual == pid else { return nil }
            return TabBrowser(name: label, safari: safari, root: root, pid: pid)
        }
        let signature = codeSignature(pid: pid)
        guard signature.valid, signature.apple || signature.teamId != nil else { return nil }
        let root = AXUIElementCreateApplication(pid)
        AXUIElementSetAttributeValue(root, "AXManualAccessibility" as CFString, kCFBooleanTrue)
        return TabBrowser(name: name, safari: false, root: root, pid: pid)
    }
}
