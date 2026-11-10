import { existsSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { pathToFileURL } from "node:url"

/**
 * Next 把 `pdf-parse` 打进 `.next/server/chunks` 后，pdfjs 默认的
 * `new URL("pdf.worker.mjs", import.meta.url)` 会被改写成
 * `.next/server/chunks/pdf.worker.mjs`，但构建产物里并没有这个文件，
 * 线上就报 `Setting up fake worker failed: Cannot find module ...`。
 *
 * 这里显式把 worker 指回 node_modules 里的真实文件。服务端是 `pnpm start`
 * 自托管，node_modules 一定在；先按 cwd 拼，取不到再用 require.resolve
 * 从包入口反推，避免 pnpm 的软链布局差异。
 */
function resolvePdfWorker(): string {
  const direct = path.join(
    process.cwd(),
    "node_modules/pdf-parse/dist/pdf-parse/esm/pdf.worker.mjs",
  )
  if (existsSync(direct)) return direct

  const require = createRequire(import.meta.url)
  const entry = require.resolve("pdf-parse")
  const fromEntry = path.join(path.dirname(entry), "../esm/pdf.worker.mjs")
  if (existsSync(fromEntry)) return fromEntry

  throw new Error("PDF 解析器缺少 worker 文件，请重新安装依赖")
}

export async function extractTextFromFile(file: File): Promise<string> {
  const name = file.name.toLowerCase()

  if (name.endsWith(".txt")) {
    return file.text()
  }

  if (name.endsWith(".pdf")) {
    const { PDFParse } = (await import("pdf-parse")) as unknown as {
      PDFParse: {
        new (opts: { data: Buffer }): {
          getText(): Promise<{ text: string }>
          destroy?(): Promise<void>
        }
        setWorker(workerSrc?: string): string
      }
    }

    PDFParse.setWorker(pathToFileURL(resolvePdfWorker()).href)

    const buffer = Buffer.from(await file.arrayBuffer())
    const parser = new PDFParse({ data: buffer })
    try {
      const result = await parser.getText()
      return result.text
    } finally {
      await parser.destroy?.()
    }
  }

  if (name.endsWith(".docx") || name.endsWith(".doc")) {
    const mammoth = await import("mammoth")
    const buffer = Buffer.from(await file.arrayBuffer())
    const result = await mammoth.extractRawText({ buffer })
    return result.value
  }

  // 视频是最常见的误会：孵化间的产物是句子课，视频课不走这条路。
  // 前端 `accept` 只能过滤文件选择框，拖拽或改扩展名照样能送上来，所以这里
  // 要把「视频课不支持、请联系客服」说清楚，别只丢一句「格式不支持」。
  if (/\.(mp4|mov|m4v|avi|mkv|webm|flv|wmv)$/.test(name)) {
    throw new Error("课程孵化间暂不支持视频课上传，如有需要请联系客服")
  }

  throw new Error("不支持的文件格式，请上传 PDF、Word 或 TXT 文件")
}
