import AppKit
import ApplicationServices
import MacControlCore

struct RealSystemSource: SystemSource {
    static let openTimeout: DispatchTimeInterval = .seconds(10)

    func isTrusted() -> Bool {
        AXIsProcessTrusted()
    }

    func promptForTrust() -> Bool {
        promptForAccessibility()
    }

    func status() -> SessionStatus {
        sessionStatus()
    }

    func runningApps(matching lookup: AppLookup?) -> [RunningApp] {
        let frontmost = NSWorkspace.shared.frontmostApplication?.processIdentifier
        return NSWorkspace.shared.runningApplications
            .filter { $0.activationPolicy == .regular && !$0.isTerminated }
            .filter { app in
                lookup?.matches(pid: app.processIdentifier, name: app.localizedName, bundleId: app.bundleIdentifier) ?? true
            }
            .map { app in
                RunningApp(
                    pid: app.processIdentifier,
                    name: app.localizedName,
                    bundleId: app.bundleIdentifier,
                    path: app.bundleURL?.path,
                    frontmost: app.processIdentifier == frontmost,
                    signature: codeSignature(pid: app.processIdentifier)
                )
            }
    }

    func isRunning(pid: Int32) -> Bool {
        guard let app = NSRunningApplication(processIdentifier: pid) else { return false }
        return !app.isTerminated
    }

    func open(bundleId: String, activate: Bool) -> Int32? {
        guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundleId) else { return nil }
        let configuration = NSWorkspace.OpenConfiguration()
        if activate {
            guard verified(url, bundleId),
                  NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).allSatisfy({
                      verified(url, bundleId, running: $0)
                  }) else { return nil }
        }
        configuration.activates = activate
        let finished = DispatchSemaphore(value: 0)
        let launched = LaunchedPid()
        NSWorkspace.shared.openApplication(at: url, configuration: configuration) { app, _ in
            launched.set(app?.processIdentifier)
            finished.signal()
        }
        guard finished.wait(timeout: .now() + Self.openTimeout) == .success else { return nil }
        guard activate else { return launched.get() }
        guard let pid = launched.get() else { return nil }
        let deadline = ProcessInfo.processInfo.systemUptime + 2
        repeat {
            if let front = NSWorkspace.shared.frontmostApplication, front.processIdentifier == pid,
               verified(url, bundleId, running: front) { return pid }
            Thread.sleep(forTimeInterval: 0.04)
        } while ProcessInfo.processInfo.systemUptime < deadline
        return nil
    }

    func postKey(_ key: KeyCode, toPid pid: Int32) {
        for isDown in [true, false] {
            CGEvent(keyboardEventSource: nil, virtualKey: key.rawValue, keyDown: isDown)?.postToPid(pid)
        }
    }
}

private final class LaunchedPid {
    private let lock = NSLock()
    private var pid: Int32?

    func set(_ value: Int32?) {
        lock.lock()
        pid = value
        lock.unlock()
    }

    func get() -> Int32? {
        lock.lock()
        defer { lock.unlock() }
        return pid
    }
}
