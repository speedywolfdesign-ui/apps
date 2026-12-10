import AppKit
import CoreImage
import Foundation
import ImageIO
import UniformTypeIdentifiers
import Vision

// Usage: swift make_sprites.swift <source image> <output dir>
let args = CommandLine.arguments
guard args.count == 3 else { fatalError("usage: make_sprites <src> <outdir>") }
let srcURL = URL(fileURLWithPath: args[1])
let outDir = URL(fileURLWithPath: args[2])

guard let src = CGImageSourceCreateWithURL(srcURL as CFURL, nil),
      let full = CGImageSourceCreateImageAtIndex(src, 0, nil) else { fatalError("cannot read image") }

struct Frame {
  let name: String
  let rect: CGRect            // crop in source pixels (top-left origin)
  let keep: [CGPoint]         // points inside the crop whose subject instances are kept
  let erase: [CGRect]         // crop-space rects to clear after masking (baked-in text etc.)
}

let frames: [Frame] = [
  Frame(name: "ride", rect: CGRect(x: 920, y: 215, width: 230, height: 160),
        keep: [CGPoint(x: 130, y: 100), CGPoint(x: 110, y: 40)], erase: []),
  Frame(name: "jump", rect: CGRect(x: 320, y: 570, width: 225, height: 175),
        keep: [CGPoint(x: 140, y: 110), CGPoint(x: 120, y: 45)], erase: []),
  Frame(name: "stand", rect: CGRect(x: 0, y: 37, width: 435, height: 430),
        keep: [CGPoint(x: 100, y: 200), CGPoint(x: 320, y: 330), CGPoint(x: 150, y: 60)], erase: []),
  Frame(name: "cheer", rect: CGRect(x: 840, y: 511, width: 560, height: 430),
        keep: [CGPoint(x: 240, y: 250), CGPoint(x: 420, y: 340), CGPoint(x: 210, y: 40)],
        erase: [CGRect(x: 350, y: 0, width: 210, height: 200), CGRect(x: 478, y: 200, width: 82, height: 100)])
]

let ciContext = CIContext()

func rgbaContext(_ w: Int, _ h: Int) -> CGContext {
  CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
            space: CGColorSpace(name: CGColorSpace.sRGB)!,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
}

struct Cut { let name: String; let image: CGImage; let trim: CGRect }

var cuts: [Cut] = []
for frame in frames {
  guard let crop = full.cropping(to: frame.rect) else { fatalError("crop failed \(frame.name)") }
  let handler = VNImageRequestHandler(cgImage: crop, options: [:])
  let request = VNGenerateForegroundInstanceMaskRequest()
  try handler.perform([request])
  guard let obs = request.results?.first else { fatalError("no subject in \(frame.name)") }

  // Find which instances the keep points fall on.
  let labels = obs.instanceMask
  CVPixelBufferLockBaseAddress(labels, .readOnly)
  let lw = CVPixelBufferGetWidth(labels), lh = CVPixelBufferGetHeight(labels)
  let rowBytes = CVPixelBufferGetBytesPerRow(labels)
  let base = CVPixelBufferGetBaseAddress(labels)!.assumingMemoryBound(to: UInt8.self)
  var keep = IndexSet()
  for point in frame.keep {
    let lx = Int(point.x / frame.rect.width * CGFloat(lw))
    let ly = Int(point.y / frame.rect.height * CGFloat(lh))
    let label = Int(base[ly * rowBytes + lx])
    if label > 0 { keep.insert(label) }
  }
  CVPixelBufferUnlockBaseAddress(labels, .readOnly)
  if keep.isEmpty { keep = obs.allInstances }
  print(frame.name, "instances:", Array(obs.allInstances), "kept:", Array(keep))

  let masked = try obs.generateMaskedImage(ofInstances: keep, from: handler, croppedToInstancesExtent: false)
  let ci = CIImage(cvPixelBuffer: masked)
  guard let cut = ciContext.createCGImage(ci, from: ci.extent) else { fatalError("render failed") }

  // Draw into an RGBA context, clear erase rects, then find the alpha bounding box.
  let w = cut.width, h = cut.height
  let ctx = rgbaContext(w, h)
  ctx.draw(cut, in: CGRect(x: 0, y: 0, width: w, height: h))
  for rect in frame.erase {
    ctx.clear(CGRect(x: rect.minX, y: CGFloat(h) - rect.maxY, width: rect.width, height: rect.height))
  }
  let data = ctx.data!.assumingMemoryBound(to: UInt8.self)
  var minX = w, minY = h, maxX = -1, maxY = -1
  for row in 0..<h {
    for col in 0..<w where data[(row * w + col) * 4 + 3] > 12 {
      minX = min(minX, col); maxX = max(maxX, col); minY = min(minY, row); maxY = max(maxY, row)
    }
  }
  // CGContext memory is top-down, so rows are already top-left origin.
  let trim = CGRect(x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1)
  let image = ctx.makeImage()!.cropping(to: trim)!
  cuts.append(Cut(name: frame.name, image: image, trim: trim))
}

// Pack in one row.
let pad = 4
let sheetW = cuts.reduce(pad) { $0 + $1.image.width + pad }
let sheetH = (cuts.map { $0.image.height }.max() ?? 0) + pad * 2
let sheet = rgbaContext(sheetW, sheetH)
var json: [String: Any] = [:]
var x = pad
var framesJson: [String: Any] = [:]
for cut in cuts {
  let w = cut.image.width, h = cut.image.height
  sheet.draw(cut.image, in: CGRect(x: x, y: sheetH - pad - h, width: w, height: h))
  let frame = frames.first { $0.name == cut.name }!
  framesJson[cut.name] = [
    "x": x, "y": pad, "w": w, "h": h,
    // where the trimmed sprite sat in the reference image, for reference
    "source": ["x": Int(frame.rect.minX + cut.trim.minX), "y": Int(frame.rect.minY + cut.trim.minY)]
  ]
  x += w + pad
}
json["image"] = "sprites.png"
json["size"] = ["w": sheetW, "h": sheetH]
json["frames"] = framesJson

let pngURL = outDir.appendingPathComponent("sprites.png")
let dest = CGImageDestinationCreateWithURL(pngURL as CFURL, UTType.png.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(dest, sheet.makeImage()!, nil)
CGImageDestinationFinalize(dest)
let jsonData = try JSONSerialization.data(withJSONObject: json, options: [.prettyPrinted, .sortedKeys])
try jsonData.write(to: outDir.appendingPathComponent("sprites.json"))
print(String(data: jsonData, encoding: .utf8)!)
