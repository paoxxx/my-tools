import AppKit
import Combine

private final class HighlighterCanvasView: NSView {
    var fillColor: NSColor = NSColor(displayP3Red: 1.0, green: 0.96, blue: 0.0, alpha: 0.45) {
        didSet { needsDisplay = true }
    }
    var strokeColor: NSColor? = NSColor(displayP3Red: 1.0, green: 0.96, blue: 0.0, alpha: 0.80) {
        didSet { needsDisplay = true }
    }
    var glowColor: NSColor? = NSColor(displayP3Red: 1.0, green: 0.96, blue: 0.0, alpha: 0.45) {
        didSet { needsDisplay = true }
    }
    var cornerRadius: CGFloat = 7.0 {
        didSet { needsDisplay = true }
    }
    var blockSize: NSSize = NSSize(width: 140, height: 30) {
        didSet { needsDisplay = true }
    }

    override var isOpaque: Bool { false }

    override func draw(_ dirtyRect: NSRect) {
        NSColor.clear.set()
        dirtyRect.fill()

        guard let ctx = NSGraphicsContext.current?.cgContext else { return }
        ctx.setAllowsAntialiasing(true)
        ctx.setShouldAntialias(true)

        let drawRect = NSRect(
            x: (bounds.width - blockSize.width) / 2.0,
            y: (bounds.height - blockSize.height) / 2.0,
            width: blockSize.width,
            height: blockSize.height
        )

        let clampedRadius = min(cornerRadius, min(drawRect.width, drawRect.height) / 2.0)
        let cgPath = CGPath(
            roundedRect: drawRect,
            cornerWidth: clampedRadius,
            cornerHeight: clampedRadius,
            transform: nil
        )

        // Luminous fill (with subtle fluorescent outer glow when border is enabled)
        ctx.saveGState()
        if let glowColor {
            ctx.setShadow(offset: .zero, blur: 5.5, color: glowColor.cgColor)
        }
        ctx.addPath(cgPath)
        ctx.setFillColor(fillColor.cgColor)
        ctx.fillPath()
        ctx.restoreGState()

        // Crisp bright fluorescent edge
        if let strokeColor {
            let strokeRect = drawRect.insetBy(dx: 0.8, dy: 0.8)
            let strokeRadius = max(0, clampedRadius - 0.5)
            let strokePath = CGPath(
                roundedRect: strokeRect,
                cornerWidth: strokeRadius,
                cornerHeight: strokeRadius,
                transform: nil
            )
            ctx.addPath(strokePath)
            ctx.setStrokeColor(strokeColor.cgColor)
            ctx.setLineWidth(1.5)
            ctx.strokePath()
        }
    }
}

@MainActor
final class OverlayController {
    private let settings: HighlighterSettings
    private let overlayPanel: NSPanel
    private let canvasView: HighlighterCanvasView
    private let padding: CGFloat = 10.0

    private var globalMonitor: Any?
    private var localMonitor: Any?
    private var trackingTimer: Timer?
    private var lastMouseLocation: NSPoint = .zero
    private var cancellables: Set<AnyCancellable> = []

    init(settings: HighlighterSettings) {
        self.settings = settings
        self.canvasView = HighlighterCanvasView(frame: NSRect(x: 0, y: 0, width: 160, height: 50))

        let panel = NSPanel(
            contentRect: NSRect(x: 0, y: 0, width: 160, height: 50),
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.screenSaverWindow)))
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.ignoresMouseEvents = true
        panel.hidesOnDeactivate = false
        panel.isReleasedWhenClosed = false
        panel.contentView = canvasView
        self.overlayPanel = panel

        bindSettings()
        refreshAppearance()
        applyEnabledState(settings.isEnabled)
    }

    private func bindSettings() {
        // Subscribe to didSet-backed publishers so settings values are always current
        settings.enabledDidChange
            .removeDuplicates()
            .sink { [weak self] enabled in
                self?.applyEnabledState(enabled)
            }
            .store(in: &cancellables)

        settings.didChange
            .sink { [weak self] in
                self?.refreshAppearance()
            }
            .store(in: &cancellables)
    }

    private func applyEnabledState(_ enabled: Bool) {
        if enabled {
            startTracking()
            refreshAppearance()
            updatePosition(force: true)
            overlayPanel.orderFrontRegardless()
        } else {
            stopTracking()
            overlayPanel.orderOut(nil)
        }
    }

    private func refreshAppearance() {
        let blockSize = NSSize(width: settings.width, height: settings.height)
        let panelSize = NSSize(
            width: blockSize.width + padding * 2,
            height: blockSize.height + padding * 2
        )

        canvasView.blockSize = blockSize
        canvasView.fillColor = settings.fillHighlightNSColor
        canvasView.strokeColor = settings.showBorder ? settings.borderHighlightNSColor : nil
        canvasView.glowColor = settings.showBorder
            ? settings.solidHighlightNSColor.withAlphaComponent(min(0.60, settings.opacity * 0.9))
            : nil
        canvasView.cornerRadius = settings.cornerStyle.radius(for: settings.height)
        canvasView.frame = NSRect(origin: .zero, size: panelSize)

        let origin = computedOrigin(for: NSEvent.mouseLocation, panelSize: panelSize)
        overlayPanel.setFrame(NSRect(origin: origin, size: panelSize), display: true)
        canvasView.needsDisplay = true
    }

    private func startTracking() {
        stopTracking()

        let mask: NSEvent.EventTypeMask = [
            .mouseMoved,
            .leftMouseDragged,
            .rightMouseDragged,
            .otherMouseDragged,
            .scrollWheel
        ]

        globalMonitor = NSEvent.addGlobalMonitorForEvents(matching: mask) { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.updatePosition(force: false)
            }
        }

        localMonitor = NSEvent.addLocalMonitorForEvents(matching: mask) { [weak self] event in
            self?.updatePosition(force: false)
            return event
        }

        let timer = Timer(timeInterval: 1.0 / 60.0, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.updatePosition(force: false)
            }
        }
        RunLoop.main.add(timer, forMode: .common)
        trackingTimer = timer
    }

    private func stopTracking() {
        if let globalMonitor {
            NSEvent.removeMonitor(globalMonitor)
            self.globalMonitor = nil
        }
        if let localMonitor {
            NSEvent.removeMonitor(localMonitor)
            self.localMonitor = nil
        }
        trackingTimer?.invalidate()
        trackingTimer = nil
    }

    private func updatePosition(force: Bool) {
        guard settings.isEnabled else { return }
        let current = NSEvent.mouseLocation
        if !force && abs(current.x - lastMouseLocation.x) < 0.25 && abs(current.y - lastMouseLocation.y) < 0.25 {
            return
        }
        lastMouseLocation = current

        let panelSize = overlayPanel.frame.size
        let origin = computedOrigin(for: current, panelSize: panelSize)
        overlayPanel.setFrameOrigin(origin)
        if !overlayPanel.isVisible {
            overlayPanel.orderFrontRegardless()
        }
    }

    private func computedOrigin(for mouse: NSPoint, panelSize: NSSize) -> NSPoint {
        let x: CGFloat
        switch settings.anchorMode {
        case .center:
            x = mouse.x - panelSize.width / 2.0
        case .rightOfCursor:
            let leadIn = min(14.0, settings.width * 0.25)
            x = mouse.x - leadIn - padding
        }
        let y = mouse.y - panelSize.height / 2.0
        return NSPoint(x: round(x), y: round(y))
    }

    func shutdown() {
        stopTracking()
        overlayPanel.orderOut(nil)
    }
}
