import AppKit
import QuartzCore

final class GuideInk {
    let frame: CGRect
    let view: NSView
    private let style: String
    private let rect: CGRect
    private let bubble: CGRect
    private let accent = NSColor(srgbRed: 0.13, green: 0.84, blue: 0.71, alpha: 1)
    private let ink = NSColor(srgbRed: 0.035, green: 0.11, blue: 0.12, alpha: 1)
    private let animated = !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
    private let contrast = NSWorkspace.shared.accessibilityDisplayShouldIncreaseContrast

    init(target: CGRect, screen: NSScreen, style: String, caption: String?) {
        self.style = style
        let label = caption?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let visible = screen.visibleFrame.insetBy(dx: 12, dy: 12)
        let parts = label.split(separator: ".", maxSplits: 1)
        let numbered = parts.count == 2 && Int(parts[0]).map { (1...99).contains($0) } == true
        let instruction = numbered ? String(parts[1]).trimmingCharacters(in: .whitespaces) : label
        let text = NSTextField(wrappingLabelWithString: String(instruction.prefix(120)))
        text.font = .systemFont(ofSize: 14, weight: .medium)
        text.textColor = .white
        text.preferredMaxLayoutWidth = min(264, max(80, visible.width - 60))
        text.maximumNumberOfLines = 4
        let size = text.fittingSize
        let width = ceil(size.width) + 60
        let height = max(42, ceil(size.height) + 20)
        let gap: CGFloat = style == "arrow" ? 56 : 22
        let below = target.minY - height - gap
        let above = target.maxY + gap
        let left = min(visible.maxX - width, max(visible.minX, target.midX - width / 2))
        var card = CGRect(x: left, y: below >= visible.minY ? below : above, width: width, height: height)
        if card.maxY > visible.maxY {
            card.origin.y = max(visible.minY, visible.maxY - height)
            card.origin.x = target.midX > visible.midX ? visible.minX : visible.maxX - width
        }
        let showCaption = !instruction.isEmpty && !card.intersects(target)
        let drawArrow = style == "arrow"
        if drawArrow && !showCaption {
            let start = target.minY - gap > screen.frame.minY ? target.minY - gap : target.maxY + gap
            card = CGRect(x: target.midX, y: start, width: 1, height: 1)
        }
        var area = target.insetBy(dx: -18, dy: -18)
        if showCaption || drawArrow { area = area.union(card.insetBy(dx: -14, dy: -16)) }
        if style == "spotlight" { area = screen.frame }
        frame = area.intersection(screen.frame).integral
        rect = target.offsetBy(dx: -frame.minX, dy: -frame.minY)
        bubble = showCaption || drawArrow ? card.offsetBy(dx: -frame.minX, dy: -frame.minY) : .zero
        view = NSView(frame: CGRect(origin: .zero, size: frame.size))
        view.wantsLayer = true
        if showCaption { addCaption(text, step: numbered ? String(parts[0]) : "1") }
    }

    private func addCaption(_ text: NSTextField, step: String) {
        let card = NSView(frame: bubble)
        card.wantsLayer = true
        card.layer?.backgroundColor = ink.cgColor
        card.layer?.cornerRadius = 13
        card.layer?.shadowOpacity = 0.25
        card.layer?.shadowRadius = 7
        card.layer?.shadowOffset = CGSize(width: 0, height: -3)
        let badge = NSTextField(labelWithString: step)
        badge.font = .monospacedDigitSystemFont(ofSize: 12, weight: .bold)
        badge.textColor = ink
        badge.alignment = .center
        let dot = NSView(frame: CGRect(x: 10, y: card.bounds.midY - 11, width: 22, height: 22))
        dot.wantsLayer = true
        dot.layer?.backgroundColor = accent.cgColor
        dot.layer?.cornerRadius = 11
        badge.frame = CGRect(x: 0, y: 11 - badge.fittingSize.height / 2, width: 22, height: badge.fittingSize.height)
        dot.addSubview(badge)
        card.addSubview(dot)
        text.frame = CGRect(x: 42, y: card.bounds.midY - text.fittingSize.height / 2,
                            width: card.bounds.width - 56, height: text.fittingSize.height)
        card.addSubview(text)
        view.addSubview(card)
    }

    func draw(strokes: [[[Double]]]) {
        let shape = rect.insetBy(dx: -6, dy: -6)
        let radius = min(14, shape.height / 2)
        let ring = CGPath(roundedRect: shape, cornerWidth: radius, cornerHeight: radius, transform: nil)
        if style == "spotlight" && !NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency {
            let path = CGMutablePath()
            path.addRect(view.bounds)
            path.addPath(ring)
            let shade = CAShapeLayer()
            shade.frame = view.bounds
            shade.path = path
            shade.fillRule = .evenOdd
            shade.fillColor = ink.withAlphaComponent(0.38).cgColor
            view.layer?.insertSublayer(shade, at: 0)
        }
        switch style {
        case "circle":
            let loop = CGMutablePath()
            for i in 0...108 {
                let t = CGFloat(i) * .pi / 50 + 1.2
                let point = CGPoint(x: shape.midX + cos(t) * shape.width / 2 + 1.6 * sin(3 * t),
                                    y: shape.midY + sin(t) * shape.height / 2 + cos(2 * t) + CGFloat(i) / 54)
                if i == 0 { loop.move(to: point) } else { loop.addLine(to: point) }
            }
            stroke(loop)
        case "pencil" where !strokes.isEmpty:
            let path = CGMutablePath()
            for line in strokes {
                for (i, pair) in line.enumerated() {
                    let point = CGPoint(x: rect.minX + pair[0] * rect.width, y: rect.maxY - pair[1] * rect.height)
                    if i == 0 { path.move(to: point) }
                    if i > 0 || line.count == 1 { path.addLine(to: point) }
                }
            }
            stroke(path)
        case "arrow":
            let direction: CGFloat = bubble.midY < rect.midY ? 1 : -1
            let y = direction == 1 ? rect.minY - 4 : rect.maxY + 4
            let point = CGPoint(x: rect.midX, y: y)
            let path = CGMutablePath()
            path.move(to: CGPoint(x: bubble.midX, y: direction == 1 ? bubble.maxY + 5 : bubble.minY - 5))
            path.addQuadCurve(to: point, control: CGPoint(x: point.x - 12, y: y - direction * 22))
            path.move(to: CGPoint(x: point.x - 13, y: y - direction * 7))
            path.addLine(to: point)
            path.addLine(to: CGPoint(x: point.x + 3, y: y - direction * 14))
            stroke(path)
        default:
            stroke(ring)
        }
    }

    private func stroke(_ path: CGPath) {
        for outline in [true, false] {
            let mark = CAShapeLayer()
            mark.frame = view.bounds
            mark.path = path
            mark.lineWidth = (outline ? 5 : 3) + (contrast ? 1 : 0)
            mark.strokeColor = outline ? ink.withAlphaComponent(contrast ? 1 : 0.7).cgColor : accent.cgColor
            mark.lineCap = .round
            mark.lineJoin = .round
            mark.fillColor = nil
            view.layer?.addSublayer(mark)
            if animated && style != "ring" {
                let trace = CABasicAnimation(keyPath: "strokeEnd")
                trace.fromValue = 0
                trace.toValue = 1
                trace.duration = style == "pencil" ? 0.6 : 0.32
                trace.timingFunction = CAMediaTimingFunction(name: .easeOut)
                mark.add(trace, forKey: "ink")
            }
        }
    }
}
