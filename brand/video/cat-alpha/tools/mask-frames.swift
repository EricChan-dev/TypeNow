// 逐帧抠主体：macOS Vision 的 VNGenerateForegroundInstanceMaskRequest
// 用法: swift mask-frames.swift <输入帧目录> <输出帧目录>
// 输出 PNG 保留原 RGB，alpha 来自 Vision 生成的前景蒙版。
import Foundation
import Vision
import CoreImage
import ImageIO
import UniformTypeIdentifiers

let args = CommandLine.arguments
guard args.count == 3 else {
  FileHandle.standardError.write("usage: mask-frames.swift <inDir> <outDir>\n".data(using: .utf8)!)
  exit(1)
}
let inDir = URL(fileURLWithPath: args[1])
let outDir = URL(fileURLWithPath: args[2])
try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
let files = ((try? FileManager.default.contentsOfDirectory(at: inDir, includingPropertiesForKeys: nil)) ?? [])
  .filter { $0.pathExtension.lowercased() == "png" }
  .sorted { $0.lastPathComponent < $1.lastPathComponent }
let ctx = CIContext(options: [.useSoftwareRenderer: false])
var ok = 0, fail = 0
for f in files {
  guard let src = CGImageSourceCreateWithURL(f as CFURL, nil),
        let cg = CGImageSourceCreateImageAtIndex(src, 0, nil) else { fail += 1; continue }
  let handler = VNImageRequestHandler(cgImage: cg, options: [:])
  let req = VNGenerateForegroundInstanceMaskRequest()
  do { try handler.perform([req]) } catch { fail += 1; continue }
  guard let obs = req.results?.first,
        let maskBuf = try? obs.generateScaledMaskForImage(forInstances: obs.allInstances, from: handler) else { fail += 1; continue }
  let extent = CGRect(x: 0, y: 0, width: cg.width, height: cg.height)
  guard let blend = CIFilter(name: "CIBlendWithMask") else { fail += 1; continue }
  blend.setValue(CIImage(cgImage: cg), forKey: kCIInputImageKey)
  blend.setValue(CIImage(color: .clear).cropped(to: extent), forKey: kCIInputBackgroundImageKey)
  blend.setValue(CIImage(cvPixelBuffer: maskBuf), forKey: kCIInputMaskImageKey)
  guard let out = blend.outputImage, let outCG = ctx.createCGImage(out, from: extent) else { fail += 1; continue }
  let dest = outDir.appendingPathComponent(f.lastPathComponent)
  guard let d = CGImageDestinationCreateWithURL(dest as CFURL, UTType.png.identifier as CFString, 1, nil) else { fail += 1; continue }
  CGImageDestinationAddImage(d, outCG, nil)
  if CGImageDestinationFinalize(d) { ok += 1 } else { fail += 1 }
}
print("ok=\(ok) fail=\(fail)")
