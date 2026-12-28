import MacControlCore
import AppKit
import Security

func verified(_ url: URL, _ id: String, defaultBrowser: Bool = false, running: NSRunningApplication? = nil) -> Bool {
    guard id.range(of: #"^[a-zA-Z0-9_.-]+$"#, options: .regularExpression) != nil,
          Bundle(url: url)?.bundleIdentifier == id else { return false }
    let issuer: String
    switch id {
    case "com.tinyspeck.slackmacgap": issuer = #"anchor apple generic and certificate leaf[subject.OU] = "BQR82RBBHL""#
    case "com.google.Chrome": issuer = #"anchor apple generic and certificate leaf[subject.OU] = "EQHXZ8M8AV""#
    case "us.zoom.xos": issuer = #"anchor apple generic and certificate leaf[subject.OU] = "BJ4HAAB9B3""#
    default:
        if id.hasPrefix("com.apple.") { issuer = "anchor apple" }
        else if defaultBrowser { issuer = "anchor apple generic and certificate leaf[subject.OU] exists and (certificate leaf[field.1.2.840.113635.100.6.1.13] exists or certificate leaf[field.1.2.840.113635.100.6.1.9] exists)" }
        else { return false }
    }
    var code: SecStaticCode?
    var requirement: SecRequirement?
    let rule = "identifier \"\(id)\" and \(issuer)"
    guard SecRequirementCreateWithString(rule as CFString, [], &requirement) == errSecSuccess,
          let requirement else { return false }
    if let running {
        guard !running.isTerminated, running.bundleIdentifier == id,
              running.bundleURL?.resolvingSymlinksInPath() == url.resolvingSymlinksInPath(),
              let guest = guestCode(pid: running.processIdentifier) else { return false }
        return SecCodeCheckValidity(guest, [], requirement) == errSecSuccess
    }
    return SecStaticCodeCreateWithPath(url as CFURL, [], &code) == errSecSuccess &&
        code.map { SecStaticCodeCheckValidity($0, [], requirement) == errSecSuccess } == true
}

private func visibleInstance(_ id: String) -> NSRunningApplication? {
    let apps = NSRunningApplication.runningApplications(withBundleIdentifier: id)
    guard apps.count == 1, let app = apps.first, !app.isHidden,
          let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
            as? [[String: Any]],
          windows.contains(where: { $0[kCGWindowOwnerPID as String] as? Int32 == app.processIdentifier &&
              $0[kCGWindowLayer as String] as? Int == 0 }) else { return nil }
    return app
}

func directApp(_ target: String) -> String? {
    let workspace = NSWorkspace.shared
    let browser = target == "default-browser"
    func resolve() -> URL? {
        if browser { return workspace.urlForApplication(toOpen: URL(string: "https://example.com")!) }
        return workspace.urlForApplication(withBundleIdentifier: target)
    }
    guard let url = resolve(), let id = Bundle(url: url)?.bundleIdentifier,
          browser || id == target else { return nil }
    let running = visibleInstance(id)
    guard verified(url, id, defaultBrowser: browser, running: running) else { return nil }
    writeLine("open:" + target)
    guard readLine() == "confirm", available(), resolve() == url else { return nil }
    var failed = false
    guard verified(url, id, defaultBrowser: browser, running: running) else { return nil }
    if running?.isActive != true {
        let config = NSWorkspace.OpenConfiguration()
        config.activates = true
        workspace.openApplication(at: url, configuration: config) { _, error in failed = error != nil }
    }
    let deadline = Date().addingTimeInterval(8)
    repeat {
        if failed { return nil }
        if let app = NSWorkspace.shared.frontmostApplication, app.bundleIdentifier == id,
           running == nil || running == app,
           app.bundleURL?.resolvingSymlinksInPath() == url.resolvingSymlinksInPath(),
           verified(url, id, defaultBrowser: browser, running: app),
           let name = app.localizedName {
            return "Opened \(name)."
        }
        RunLoop.current.run(until: Date().addingTimeInterval(0.05))
    } while Date() < deadline
    return "open:pending"
}

func terminalExport(_ assignment: String) -> String? {
    guard let terminal = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.apple.Terminal"),
          verified(terminal, "com.apple.Terminal") else { return nil }
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    let file = folder.appendingPathComponent("Spark.command")
    guard let launch = TerminalLaunch(assignment) else { return nil }
    writeLine("export:" + assignment)
    guard readLine() == "confirm", available() else { return nil }
    do {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
        var dispatched = false
        defer { if !dispatched { try? FileManager.default.removeItem(at: folder) } }
        try launch.write(in: folder)
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: file.path)
        guard available() else { return nil }
        var failed = false
        NSWorkspace.shared.open([file], withApplicationAt: terminal, configuration: .init()) { _, error in failed = error != nil }
        dispatched = true
        let end = Date().addingTimeInterval(30)
        repeat {
            if failed { dispatched = false; return nil }
            if !FileManager.default.fileExists(atPath: file.path) { return "Started a new Terminal session with \(assignment.prefix { $0 != "=" })." }
            RunLoop.current.run(until: Date().addingTimeInterval(0.05))
        } while Date() < end
        return "export:pending"
    } catch { return nil }
}
