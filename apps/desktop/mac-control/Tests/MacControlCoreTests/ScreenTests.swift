import CoreGraphics
import Foundation
import Testing
@testable import MacControlCore

@Suite struct ScreenTests {
    @Test func inkOnlyAcceptsBoundedPointsOnGuides() throws {
        func check(_ op: String, _ x: Double) throws {
            let json = #"{"op":"\#(op)","pid":1,"bundleId":"app","target":"Bold","token":"w","style":"pencil","strokes":[[[\#(x),0.5]]]}"#
            let request = try JSONDecoder().decode(ScreenRequest.self, from: Data(json.utf8))
            try request.validate(pid: 1, bundleId: "app", windowToken: "w")
        }
        try check("guide", 0.5)
        #expect(throws: ScreenError.invalid) { try check("guide", 1.01) }
        #expect(throws: ScreenError.invalid) { try check("read", 0.5) }
    }

    private func read(_ scene: Scene, _ target: String? = nil) throws -> ScreenRead<FakeNode> {
        try readScreen(scene.ax, window: scene.window, target: target, visibleText: { node, _ in
            scene.ax.valueText(of: node)
        })
    }

    @Test func guideFindsWithoutReadingValuesOrGrantingAPress() throws {
        let scene = Scene()
        let button = scene.button("Send")
        func find() throws -> FakeNode? {
            try readScreen(scene.ax, window: scene.window, target: "Send", guideOnly: true,
                           visibleText: { _, _ in Issue.record("Unexpected value read"); return nil }).button
        }
        #expect(try find() == button)
        #expect(try read(scene, "Send").button == nil)
        scene.button("Send")
        #expect(try find() == nil)
        #expect(scene.ax.performed.isEmpty)
    }

    @Test func visualLabelsRequireOneUnnamedNavigationButtonAndOneLabel() throws {
        let scene = Scene()
        let button = scene.button("")
        let box = CGRect(x: 20, y: 10, width: 36, height: 12)
        let label = ScreenLabel(text: "Back", rect: box)
        func find(_ target: String, _ labels: [ScreenLabel]) throws -> FakeNode? {
            try readScreen(scene.ax, window: scene.window, target: target, labels: labels,
                           frame: { _ in box.insetBy(dx: -4, dy: -4) }, visibleText: { _, _ in nil }).button
        }
        #expect(try find("Back", [label]) == button)
        let weak = ScreenLabel(text: "Back", rect: box, confidence: 0.5)
        #expect(try find("Back", [weak]) == nil)
        #expect(try find("Back", [weak, label]) == nil)
        #expect(try find("Back", [label, label]) == nil)
        #expect(try find("Send", [ScreenLabel(text: "Send", rect: box)]) == nil)
        #expect(try find("Back", [ScreenLabel(text: "Back", rect: box.offsetBy(dx: 60, dy: 0))]) == nil)
        button.description = "Delete"
        #expect(try find("Back", [label]) == nil)
    }

    @Test func secureWindowsFailBeforeReadingSensitiveValues() {
        for field in [FakeNode("AXSecureTextField"), FakeNode("AXTextField", subrole: "AXSecureTextField")] {
            let scene = Scene()
            scene.window.add(field).value = "never expose"
            #expect(throws: ScreenError.secure) { try read(scene) }
            #expect(!scene.ax.valueRequests.contains(field))
        }
    }

    @Test func modalOrIncompleteWindowCannotAuthorizeButton() throws {
        let scene = Scene()
        scene.button("Back")
        scene.window.add(FakeNode("AXSheet"))
        #expect(throws: ScreenError.secure) { try read(scene, "Back") }
        scene.window.children.removeLast()
        var parent = scene.window
        for _ in 0...Limits.readDepth { parent = parent.add(FakeNode("AXGroup")) }
        let snapshot = try read(scene, "Back")
        #expect(snapshot.truncated)
        #expect(snapshot.button == nil)
    }

    @Test func requiresExactPageAndCalendarButtons() throws {
        for name in ["Next Month", "Previous Week", "Go to Next Page", "Show Thumbnails"] {
            let scene = Scene()
            scene.button(name + " and delete")
            #expect(try read(scene, name).button == nil)
            let button = scene.button(name)
            #expect(try read(scene, name).button == button)
            scene.button(name)
            #expect(try read(scene, name).button == nil)
        }
    }

    @Test func exactUniqueEnabledNavigationalButtonsOnly() throws {
        let scene = Scene()
        let button = scene.button("Zoom In")
        scene.button("Send")
        scene.button("Buy")
        scene.button("Next")
        scene.button("Go back and delete")
        scene.window.add(FakeNode("AXStaticText", title: "Back", actions: ["AXPress"]))
        for name in ["Send", "Buy", "Next", "Go back", "Back", "Zoom"] {
            #expect(try read(scene, name).button == nil)
        }
        #expect(try read(scene, "zoom in").button == button)
        button.description = "Buy"
        #expect(try read(scene, "Zoom In").button == nil)
        button.title = ""
        button.description = "Zoom In"
        #expect(try read(scene, "Zoom In").button == button)
        button.enabled = false
        #expect(try read(scene, "Zoom In").button == nil)
        button.enabled = true
        scene.button("Zoom In")
        #expect(try read(scene, "Zoom In").button == nil)
        #expect(scene.ax.performed.isEmpty)
    }

    @Test func voiceCannotSkipWindowBindingOrLocalApproval() throws {
        let data = Data(#"{"op":"read","bundleId":"A","pid":11,"token":"first"}"#.utf8)
        let request = try JSONDecoder().decode(ScreenRequest.self, from: data)
        try request.validate(pid: 11, bundleId: "A", windowToken: "first")
        #expect(throws: ScreenError.changed) {
            try request.validate(pid: 12, bundleId: "A", windowToken: "first")
        }
        #expect(throws: ScreenError.changed) {
            try request.validate(pid: 11, bundleId: "B", windowToken: "first")
        }
        #expect(throws: ScreenError.changed) {
            try request.validate(pid: 11, bundleId: "A", windowToken: "second")
        }
        let press = Data(#"{"op":"press","bundleId":"A","pid":11,"token":"first","target":"Back"}"#.utf8)
        let action = try JSONDecoder().decode(ScreenRequest.self, from: press)
        #expect(throws: ScreenError.approval) {
            try action.validate(pid: 11, bundleId: "A", windowToken: "first")
        }
    }

    @Test func cropMustStayInsideTheWindow() throws {
        let window = CGRect(x: -150, y: 100, width: 500, height: 300)
        let valid = CGRect(x: 10, y: 20, width: 490, height: 260)
        #expect(try ScreenBounds(valid).region(in: window) == valid)
        #expect(throws: ScreenError.invalid) {
            try ScreenBounds(valid.offsetBy(dx: 1, dy: 0)).region(in: window)
        }
        #expect(throws: ScreenError.invalid) {
            try ScreenBounds(valid.offsetBy(dx: -11, dy: 0)).region(in: window)
        }
    }
}
