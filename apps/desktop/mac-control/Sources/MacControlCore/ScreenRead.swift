import CoreGraphics
import CryptoKit
import Foundation

public enum ScreenError: String, Error {
    case invalid = "invalid_request"
    case changed
    case locked
    case secure = "secure_input"
    case accessibility = "accessibility_required"
    case unavailable
    case recording = "screen_recording_required"
    case unsupported
    case approval = "approval_required"
    case pressFailed = "press_failed"
}

public struct ScreenBounds: Codable {
    public let x: Double
    public let y: Double
    public let width: Double
    public let height: Double

    public init(_ rect: CGRect) {
        x = rect.minX
        y = rect.minY
        width = rect.width
        height = rect.height
    }

    public func region(in window: CGRect) throws -> CGRect {
        let rect = CGRect(x: x, y: y, width: width, height: height)
        guard width >= 1, height >= 1, CGRect(origin: .zero, size: window.size).contains(rect) else {
            throw ScreenError.invalid
        }
        return rect
    }
}

public struct ScreenRequest: Decodable {
    public enum Operation: String, Decodable {
        case front, read, press, guide, guidePress
    }

    public let op: Operation
    public let pid: Int32?
    public let bundleId: String?
    public let visual: Bool?
    public let crop: ScreenBounds?
    public let target: String?
    public let token: String?
    public let approved: Bool?
    public let style: String?
    public let caption: String?
    public let strokes: [[[Double]]]?

    private func validateInk() throws {
        guard style != nil || strokes != nil || caption != nil else { return }
        guard op == .guide, let style, ["circle", "arrow", "spotlight", "pencil"].contains(style),
              (caption?.utf8.count ?? 0) <= 480, (strokes?.count ?? 0) <= 8 else { throw ScreenError.invalid }
        for path in strokes ?? [] {
            guard (1...64).contains(path.count) else { throw ScreenError.invalid }
            for point in path {
                guard point.count == 2, point.allSatisfy({ (0...1).contains($0) }) else { throw ScreenError.invalid }
            }
        }
    }

    public func validate(pid: Int32, bundleId: String, windowToken: String) throws {
        try validateInk()
        guard op != .front else { return }
        guard self.pid == pid, self.bundleId == bundleId else { throw ScreenError.changed }
        if crop != nil && (visual != true || op != .read || target != nil) { throw ScreenError.invalid }
        if op == .guide {
            guard visual != true, let target, !target.isEmpty, target.utf8.count <= 128,
                  approved != true, token == windowToken else { throw ScreenError.invalid }
        } else if op == .read {
            guard token == windowToken else { throw ScreenError.changed }
        } else {
            guard approved == true else { throw ScreenError.approval }
            guard target != nil, token != nil else { throw ScreenError.invalid }
        }
    }
}

public func screenToken(_ parts: [String]) throws -> String {
    let data = try JSONEncoder().encode(parts)
    return Data(SHA256.hash(data: data)).base64EncodedString()
}

public struct ScreenRead<Element> {
    public let text: String
    public let button: Element?
    public let identity: Identity?
    public let context: [String]
    public let truncated: Bool
}

private let navigation = [
    "back", "forward", "go back", "go forward", "show sidebar", "hide sidebar",
    "zoom in", "zoom out", "actual size", "previous page", "next page", "show all tabs",
    "show thumbnails", "hide thumbnails", "go to previous page", "go to next page",
    "previous day", "next day", "previous week", "next week", "previous month", "next month",
]

public func isNavigationLabel(_ label: String) -> Bool { navigation.contains(normalize(label)) }

private func normalize(_ label: String?) -> String {
    label?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
}

public struct ScreenLabel {
    public let text: String
    public let rect: CGRect

    public let confidence: Float

    public init(text: String, rect: CGRect, confidence: Float = 1) {
        self.confidence = confidence
        self.text = text
        self.rect = rect
    }
}

public func readScreen<Source: AXSource>(
    _ source: Source, window: Source.Element, target: String?,
    guideOnly: Bool = false, labels: [ScreenLabel] = [], frame: (Source.Element) -> CGRect? = { _ in nil },
    visibleText: (Source.Element, Identity) -> String?
) throws -> ScreenRead<Source.Element> {
    var text = ""
    var blocked: ScreenError?
    var matches = [Visit<Source.Element>]()
    let name = normalize(target)
    let candidates = labels.filter { normalize($0.text) == name }
    let walker = Walker(source: source)
    let truncated = walker.walk(from: window, lineage: .top) { visit in
        let identity = visit.identity
        if identity.isSecure || identity.role == AXName.sheet ||
            identity.subrole == AXName.dialog || identity.subrole == AXName.systemDialog {
            blocked = .secure
            return false
        }
        if identity.role == AXName.unknownRole, source.text(.role, of: visit.element) == nil {
            blocked = .unavailable
            return false
        }
        if guideOnly, !name.isEmpty, ["AXButton", "AXCheckBox", "AXRadioButton", "AXPopUpButton", "AXMenuButton"].contains(identity.role) {
            if [identity.title, identity.description].map(normalize).contains(name) { matches.append(visit) }
        } else if identity.role == "AXButton", navigation.contains(name) {
            let names = [identity.title, identity.description].map(normalize)
            if names.contains(name) {
                matches.append(visit)
            } else if names.allSatisfy({ $0.isEmpty }), candidates.count == 1, candidates[0].confidence >= 0.9,
                      let rect = frame(visit.element), rect.contains(candidates[0].rect),
                      labels.filter({ rect.intersects($0.rect) }).count == 1 {
                matches.append(visit)
            }
        }
        if !guideOnly, text.utf16.count < 12000, let line = visibleText(visit.element, identity) {
            text += clip(line, 12000 - text.utf16.count) + "\n"
        }
        return true
    }
    if let blocked { throw blocked }
    guard !truncated, matches.count == 1, let match = matches.first,
          [match.identity.title, match.identity.description].map(normalize).allSatisfy({ $0.isEmpty || $0 == name }),
          source.flag(.enabled, of: match.element) == true,
          guideOnly || source.actionNames(of: match.element).contains(AXName.press) else {
        return ScreenRead(text: text, button: nil, identity: nil, context: [], truncated: truncated)
    }
    return ScreenRead(
        text: text, button: match.element, identity: match.identity,
        context: match.placement.ancestors, truncated: false
    )
}
