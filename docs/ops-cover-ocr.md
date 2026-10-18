# 封面 OCR 工具（macOS Vision）—— 供 gen-exam-covers.ts 校验「烤在图上的中文标题」

生成脚本用 OCR 确认两件事：**标题真的画上去了**、**没有多余杂字**。
它调用的外部程序固定是 `/tmp/ocrtool/ocr`（`OCR_TOOL` 常量），输出格式必须与
`scripts/gen-exam-covers.ts` 的 `parseOcr` 逐字符对齐：

```
y=0.082..0.227 h=0.145 x=0.174..0.826 w=0.651 conf=0.500 雅思 口语专项
```

- `y` 是**从上边缘算起**的归一化坐标（Vision 原生原点在左下，必须翻转）；
- `h` 是行高（归一化），判定「是不是标题」用它（`h >= 0.06`，杂字判定 `h >= 0.10`）。

## 重建步骤

```bash
mkdir -p /tmp/ocrtool-build && cp /tmp/ocrtool-src/ocr.swift .   # 源码见下
CLANG_MODULE_CACHE_PATH=/tmp/ocrtool-build/mc SWIFT_MODULE_CACHE_PATH=/tmp/ocrtool-build/mc \
  swiftc -O -module-cache-path /tmp/ocrtool-build/mc /tmp/ocrtool-src/ocr.swift -o /tmp/ocrtool/ocr
```

⚠️ 不加 `-module-cache-path` 会报 `unable to open output file ... SwiftShims ... Operation not permitted`
（默认缓存在 /var/folders，被沙箱挡住）。

## 源码（Swift, ~40 行，只依赖 Vision/AppKit）

```swift
import Foundation
import Vision
import AppKit

let args = CommandLine.arguments
guard args.count >= 2 else {
  FileHandle.standardError.write("usage: ocr <image>".data(using: .utf8)!); exit(2)
}
let url = URL(fileURLWithPath: args[1])
guard let image = NSImage(contentsOf: url), let tiff = image.tiffRepresentation,
      let rep = NSBitmapImageRep(data: tiff), let cg = rep.cgImage else {
  FileHandle.standardError.write("cannot load image".data(using: .utf8)!); exit(3)
}
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["zh-Hans", "en-US"]
request.usesLanguageCorrection = false
let handler = VNImageRequestHandler(cgImage: cg, options: [:])
do { try handler.perform([request]) } catch { exit(4) }

struct Line { let y0: Double; let y1: Double; let h: Double; let x0: Double; let x1: Double; let conf: Double; let text: String }
var lines: [Line] = []
for o in request.results ?? [] {
  guard let c = o.topCandidates(1).first else { continue }
  let b = o.boundingBox
  lines.append(Line(y0: 1.0 - (b.origin.y + b.size.height), y1: 1.0 - b.origin.y, h: b.size.height,
                    x0: b.origin.x, x1: b.origin.x + b.size.width, conf: Double(c.confidence), text: c.string))
}
lines.sort { a, b in (abs(a.y0 - b.y0) > 0.02) ? a.y0 < b.y0 : a.x0 < b.x0 }
func f(_ v: Double) -> String { String(format: "%.3f", v) }
for l in lines {
  print("y=\(f(l.y0))..\(f(l.y1)) h=\(f(l.h)) x=\(f(l.x0))..\(f(l.x1)) w=\(f(l.x1 - l.x0)) conf=\(f(l.conf)) \(l.text)")
}
```

## 自检

```bash
# 合成一张带中文标题的图，确认能读出两行
/tmp/ocrtool/ocr /tmp/ocrtool-build/test.png
# 期望类似：y=0.082..0.227 h=0.145 ... 雅思 口语专项
```
