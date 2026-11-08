import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8")

describe("课程孵化间：PDF worker 与版权默认值", () => {
  it("PDF 解析显式指向 node_modules 里的 worker，不依赖 Next 改写后的 chunk 路径", () => {
    const src = read("src/lib/file-parser.ts")
    expect(src).toContain("PDFParse.setWorker")
    expect(src).toContain("pdf.worker.mjs")
    expect(src).toContain("pathToFileURL")
  })

  it("版权依据默认已获授权，声明复选框默认勾选", () => {
    const src = read("src/components/home/studio/StudioClient.tsx")
    expect(src).toContain('useState<StudioRightsBasis | "">("licensed")')
    expect(src).toContain("useState(true)")
  })
})
