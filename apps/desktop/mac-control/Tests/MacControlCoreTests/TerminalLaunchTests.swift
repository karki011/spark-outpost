import Foundation
import Testing
@testable import MacControlCore

@Suite struct TerminalLaunchTests {
    @Test func rejectsInvalidAssignments() {
        for value in ["PATH=bad", "DEMO_COLOR=blue\n", "MY_X=foo;bar", "TEST_NAME=$(date)"] {
            #expect(TerminalLaunch(value) == nil)
        }
    }

    @Test func overridesStartupOnce() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let folder = root.appendingPathComponent("launch")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let launch = try #require(TerminalLaunch("DEMO_COLOR=blue"))
        try launch.write(in: folder)
        try "export DEMO_COLOR=red\nexport TEST_STARTUP=loaded".write(
            to: root.appendingPathComponent(".zshrc"), atomically: true, encoding: .utf8)
        let child = Process()
        child.executableURL = URL(fileURLWithPath: "/bin/zsh")
        child.arguments = ["-f", folder.appendingPathComponent("Spark.command").path]
        child.environment = ["HOME": root.path, "ZDOTDIR": root.path, "TERM": "dumb", "PATH": "/usr/bin:/bin"]
        let input = Pipe()
        let output = Pipe()
        child.standardInput = input
        child.standardOutput = output
        child.standardError = FileHandle.nullDevice
        try child.run()
        input.fileHandleForWriting.write(Data("""
        print -r -- "$TEST_STARTUP:$DEMO_COLOR"
        export DEMO_COLOR=green
        print -r -- "$TEST_STARTUP:$DEMO_COLOR"
        exit 0

        """.utf8))
        input.fileHandleForWriting.closeFile()
        let result = String(decoding: output.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
        child.waitUntilExit()
        #expect(result.contains("loaded:blue"))
        #expect(result.contains("loaded:green"))
        #expect(!FileManager.default.fileExists(atPath: folder.path))
    }
}
