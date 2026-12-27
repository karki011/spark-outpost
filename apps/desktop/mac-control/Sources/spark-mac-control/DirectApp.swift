import AppKit
import Security

private func verified(_ url: URL, _ id: String) -> Bool {
    guard id.range(of: #"^[a-zA-Z0-9_.-]+$"#, options: .regularExpression) != nil,
          Bundle(url: url)?.bundleIdentifier == id else { return false }
    let issuer: String
    switch id {
    case "com.tinyspeck.slackmacgap": issuer = #"anchor apple generic and certificate leaf[subject.OU] = "BQR82RBBHL""#
    case "com.google.Chrome": issuer = #"anchor apple generic and certificate leaf[subject.OU] = "EQHXZ8M8AV""#
    case "us.zoom.xos": issuer = #"anchor apple generic and certificate leaf[subject.OU] = "BJ4HAAB9B3""#
    default:
        guard id.hasPrefix("com.apple.") else { return false }
        issuer = "anchor apple"
    }
    var code: SecStaticCode?
    var requirement: SecRequirement?
    let rule = "identifier \"\(id)\" and \(issuer)"
    return SecStaticCodeCreateWithPath(url as CFURL, [], &code) == errSecSuccess &&
        SecRequirementCreateWithString(rule as CFString, [], &requirement) == errSecSuccess &&
        code.map { SecStaticCodeCheckValidity($0, [], requirement) == errSecSuccess } == true
}

func directApp(_ id: String) -> String? {
    guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: id),
          verified(url, id) else { return nil }
    writeLine("open:" + id)
    guard readLine() == "confirm", available() else { return nil }
    let config = NSWorkspace.OpenConfiguration()
    config.activates = true
    var failed = false
    NSWorkspace.shared.openApplication(at: url, configuration: config) { _, error in failed = error != nil }
    let deadline = Date().addingTimeInterval(8)
    repeat {
        if failed { return nil }
        if let app = NSWorkspace.shared.frontmostApplication, app.bundleIdentifier == id,
           app.bundleURL?.resolvingSymlinksInPath() == url.resolvingSymlinksInPath(),
           let name = app.localizedName {
            return "Opened \(name)."
        }
        RunLoop.current.run(until: Date().addingTimeInterval(0.05))
    } while Date() < deadline
    return "open:pending"
}

func terminalExport(_ assignment: String) -> String? {
    let pattern = #"^(DEMO|APP|PROJECT|TEST|EXAMPLE|MY)_[A-Z0-9_]{1,38}=[a-zA-Z0-9_-]{1,24}$"#
    guard assignment.range(of: pattern, options: .regularExpression) != nil,
          let terminal = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.apple.Terminal"),
          verified(terminal, "com.apple.Terminal") else { return nil }
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    let file = folder.appendingPathComponent("Spark.command")
    let script = """
    #!/bin/zsh -f
    export \(assignment) || exit 1
    [[ "$(/usr/bin/printenv \(assignment.prefix { $0 != "=" }))" == "\(assignment.split(separator: "=")[1])" ]] || exit 1
    /bin/rm -f -- "$0"
    /bin/rmdir -- "${0:h}"
    exec /bin/zsh -il
    """
    writeLine("export:" + assignment)
    guard readLine() == "confirm", available() else { return nil }
    do {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
        var dispatched = false
        defer { if !dispatched { try? FileManager.default.removeItem(at: folder) } }
        try script.write(to: file, atomically: true, encoding: .utf8)
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: file.path)
        guard available() else { return nil }
        var failed = false
        NSWorkspace.shared.open([file], withApplicationAt: terminal, configuration: .init()) { _, error in failed = error != nil }
        dispatched = true
        let end = Date().addingTimeInterval(10)
        repeat {
            if failed { dispatched = false; return nil }
            if !FileManager.default.fileExists(atPath: file.path) { return "Started a new Terminal session with \(assignment.prefix { $0 != "=" })." }
            RunLoop.current.run(until: Date().addingTimeInterval(0.05))
        } while Date() < end
        return "export:pending"
    } catch { return nil }
}
