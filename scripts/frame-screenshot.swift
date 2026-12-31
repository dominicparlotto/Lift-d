// Frames a raw simulator screenshot for the App Store: a headline + one-line subtitle on the
// app's dark background, with the screenshot (rounded corners) underneath. Output is an opaque
// 1320 × 2868 PNG (the 6.9" iPhone size; no alpha, which App Store Connect requires).
// Usage: swift scripts/frame-screenshot.swift in.png out.png "Headline" "Subtitle"
import AppKit

let a = CommandLine.arguments
guard a.count == 5, let shot = NSImage(contentsOf: URL(fileURLWithPath: a[1])) else {
  FileHandle.standardError.write("usage: frame-screenshot in.png out.png headline subtitle\n".data(using: .utf8)!); exit(1)
}
let W = 1320, H = 2868
let cs = CGColorSpace(name: CGColorSpace.sRGB)!
let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: 0, space: cs,
                    bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
func rgb(_ hex: Int, _ alpha: CGFloat = 1) -> NSColor {
  NSColor(srgbRed: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: alpha)
}

// Background: the app's --bg with soft blue / violet glows (like the app's own backdrop).
rgb(0x080C18).setFill(); NSRect(x: 0, y: 0, width: W, height: H).fill()
func glow(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat, _ color: NSColor) {
  let g = CGGradient(colorsSpace: cs, colors: [color.cgColor, color.withAlphaComponent(0).cgColor] as CFArray, locations: [0, 1])!
  ctx.drawRadialGradient(g, startCenter: CGPoint(x: x, y: y), startRadius: 0, endCenter: CGPoint(x: x, y: y), endRadius: r, options: [])
}
glow(260, CGFloat(H) - 180, 900, rgb(0x4F8EF7, 0.30))
glow(1150, CGFloat(H) - 520, 800, rgb(0x6C63FF, 0.26))
glow(660, 300, 1100, rgb(0x6C63FF, 0.14))

// Text block at the top.
let center = NSMutableParagraphStyle(); center.alignment = .center; center.lineBreakMode = .byWordWrapping
let headline = NSAttributedString(string: a[3], attributes: [
  .font: NSFont.systemFont(ofSize: 112, weight: .heavy), .foregroundColor: rgb(0xEEF2FF),
  .paragraphStyle: center, .kern: -1.5])
let sub = NSAttributedString(string: a[4], attributes: [
  .font: NSFont.systemFont(ofSize: 52, weight: .medium), .foregroundColor: rgb(0xEEF2FF, 0.72), .paragraphStyle: center])
let textW: CGFloat = 1140, textX = (CGFloat(W) - textW) / 2
let hSize = headline.boundingRect(with: NSSize(width: textW, height: 400), options: [.usesLineFragmentOrigin])
let sSize = sub.boundingRect(with: NSSize(width: textW, height: 300), options: [.usesLineFragmentOrigin])
let top = CGFloat(H) - 190
headline.draw(with: NSRect(x: textX, y: top - hSize.height, width: textW, height: hSize.height), options: [.usesLineFragmentOrigin])
sub.draw(with: NSRect(x: textX, y: top - hSize.height - 34 - sSize.height, width: textW, height: sSize.height), options: [.usesLineFragmentOrigin])

// The screenshot, scaled down with rounded corners, a thin edge and a soft shadow.
let shotTop = top - hSize.height - 34 - sSize.height - 90
let scale: CGFloat = 0.80
let sw = CGFloat(W) * scale, sh = CGFloat(H) * scale
let rect = NSRect(x: (CGFloat(W) - sw) / 2, y: shotTop - sh, width: sw, height: sh)
let radius: CGFloat = 84
let path = NSBezierPath(roundedRect: rect, xRadius: radius, yRadius: radius)
NSGraphicsContext.saveGraphicsState()
let shadow = NSShadow(); shadow.shadowColor = NSColor.black.withAlphaComponent(0.55); shadow.shadowBlurRadius = 70; shadow.shadowOffset = NSSize(width: 0, height: -20)
shadow.set(); rgb(0x080C18).setFill(); path.fill()
NSGraphicsContext.restoreGraphicsState()
NSGraphicsContext.saveGraphicsState()
path.addClip()
shot.draw(in: rect, from: .zero, operation: .copy, fraction: 1)
NSGraphicsContext.restoreGraphicsState()
rgb(0xFFFFFF, 0.16).setStroke(); path.lineWidth = 4; path.stroke()

let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: a[2]) as CFURL, "public.png" as CFString, 1, nil)!
CGImageDestinationAddImage(dest, ctx.makeImage()!, nil)
CGImageDestinationFinalize(dest)
