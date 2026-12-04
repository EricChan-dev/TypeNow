import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { findBannedWords } from "../../src/lib/promotion-materials"

const ROOT = process.cwd()
const PACK_ROOT = path.join(ROOT, "partner-pack-2026-12")
const BUNDLE_DIR = path.join(PACK_ROOT, "喵学未来-合伙人宣传素材包-2026-12")
const ZIP_PATH = path.join(PACK_ROOT, "miaoxue-partner-pack-2026-12.zip")

const EXPECTED_FILES = [
  "00-新手必读-7天启动与防封号SOP/00-合伙人7天快速启动与防封号一图懂.jpg",
  "00-新手必读-7天启动与防封号SOP/合伙人实操SOP与常见客户答疑QA.pdf",
  "01-微信私域配图-实机实拍（配个人链接发圈发群）/01-2026新课标同步课本实拍.jpg",
  "01-微信私域配图-实机实拍（配个人链接发圈发群）/02-3D场景句图听写闯关.jpg",
  "01-微信私域配图-实机实拍（配个人链接发圈发群）/03-词块拼图进阶训练.jpg",
  "01-微信私域配图-实机实拍（配个人链接发圈发群）/04-逐词音标与语法结构精讲.jpg",
  "01-微信私域配图-实机实拍（配个人链接发圈发群）/05-AI口语跟读实时评分.jpg",
  "01-微信私域配图-实机实拍（配个人链接发圈发群）/06-48国际音标零基础跟学.jpg",
  "01-微信私域配图-实机实拍（配个人链接发圈发群）/07-1100门全年龄段课程矩阵.jpg",
  "01-微信私域配图-实机实拍（配个人链接发圈发群）/08-高颜值糖果键盘闯关体验.jpg",
  "02-小红书种草套图-3比4无码无水印/小红书5套爆款标题与正文改写模板.pdf",
  "02-小红书种草套图-3比4无码无水印/组1-K12家长-新课标同步不费妈/01-封面.jpg",
  "02-小红书种草套图-3比4无码无水印/组1-K12家长-新课标同步不费妈/04-免费体验总结.jpg",
  "02-小红书种草套图-3比4无码无水印/组2-考级考研-治好英语看得懂写不出/01-封面.jpg",
  "02-小红书种草套图-3比4无码无水印/组3-成人口语-48音标与整句输出/01-封面.jpg",
  "02-小红书种草套图-3比4无码无水印/组4-通用方法-每天免费30分钟打字闯关/01-封面.jpg",
  "03-短视频竖屏无码切片-9比16抖音视频号/短视频30秒口播逐字稿4套.pdf",
  "03-短视频竖屏无码切片-9比16抖音视频号/01-3D句图沉浸敲句连击闯关-竖屏无码.mp4",
  "03-短视频竖屏无码切片-9比16抖音视频号/02-糖果键盘打字解压实录-竖屏无码.mp4",
  "03-短视频竖屏无码切片-9比16抖音视频号/03-2026课本同步与千门课程速览-竖屏无码.mp4",
  "03-短视频竖屏无码切片-9比16抖音视频号/04-全站核心功能与四种练法速览-竖屏无码.mp4",
  "04-私聊追单与合规背书图（60%最新口径）/01-会员价格与免费体验一图懂.jpg",
  "04-私聊追单与合规背书图（60%最新口径）/02-全站科学学习闭环长图.jpg",
  "04-私聊追单与合规背书图（60%最新口径）/03-合伙人权益与60%分佣说明图.jpg",
  "04-私聊追单与合规背书图（60%最新口径）/04-终身学习与合伙人全案长图.jpg",
  "04-私聊追单与合规背书图（60%最新口径）/05-北京喵学科技企业资质与备案背书卡.jpg",
]

function walkFiles(dir: string): string[] {
  const out: string[] = []
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) out.push(...walkFiles(full))
    else out.push(full)
  }
  return out
}

function main() {
  if (!fs.existsSync(BUNDLE_DIR)) {
    throw new Error(`未找到素材包目录: ${BUNDLE_DIR}`)
  }

  // 1. 核验关键产物全部非空存在
  for (const rel of EXPECTED_FILES) {
    const full = path.join(BUNDLE_DIR, rel)
    if (!fs.existsSync(full)) throw new Error(`缺失产物: ${rel}`)
    const size = fs.statSync(full).size
    if (size < 1024) throw new Error(`产物文件过小 (${size}B): ${rel}`)
  }

  const allFiles = walkFiles(BUNDLE_DIR)
  const leftoverMds = allFiles.filter((f) => f.endsWith(".md"))
  if (leftoverMds.length > 0) {
    throw new Error(`素材包内仍残留普通用户不便打开的 .md 文件: ${leftoverMds.join(", ")}`)
  }
  const pdfFiles = allFiles.filter((f) => f.endsWith(".pdf"))
  if (pdfFiles.length !== 3) {
    throw new Error(`预期包含 3 份 PDF 文档，实际找到 ${pdfFiles.length} 份`)
  }
  for (const pdf of pdfFiles) {
    const head = fs.readFileSync(pdf).subarray(0, 5).toString("ascii")
    if (head !== "%PDF-") throw new Error(`非法 PDF 文件头: ${pdf}`)
  }
  console.log(`✓ 目录文件总数核验通过: 共 ${allFiles.length} 个文件（含 3 份标准 PDF，0 份 .md 残留）`)

  // 2. 扫描离线包全部 Markdown、构建脚本及 promo-pack README，零禁用词且零 349.5 旧口径
  const textTargets = [
    ...allFiles.filter((f) => f.endsWith(".md")),
    path.join(ROOT, "scripts/partner-pack/build-partner-pack.mjs"),
    path.join(ROOT, "scripts/partner-pack/render-theme-bases.mjs"),
    path.join(ROOT, "promo-pack-2026-12/README.md"),
  ]

  for (const file of textTargets) {
    const txt = fs.readFileSync(file, "utf8")
    const hits = findBannedWords(txt)
    if (hits.length > 0) {
      throw new Error(`发现违规禁用词 [${hits.join(", ")}] 于文件: ${path.relative(ROOT, file)}`)
    }
    if (txt.includes("349.5")) {
      throw new Error(`发现旧版 50% (¥349.5) 过期分佣口径于文件: ${path.relative(ROOT, file)}`)
    }
  }
  console.log("✓ 合规禁用词与 60% 最新分佣口径扫描通过（0 违规词、0 过期口径）")

  // 3. 核验 ZIP 文件体积与 UTF-8 条目列表
  if (!fs.existsSync(ZIP_PATH)) throw new Error(`未找到打包 ZIP: ${ZIP_PATH}`)
  const zipBytes = fs.statSync(ZIP_PATH).size
  if (zipBytes < 5 * 1024 * 1024 || zipBytes > 120 * 1024 * 1024) {
    throw new Error(`ZIP 大小异常: ${(zipBytes / 1024 / 1024).toFixed(2)} MB`)
  }
  const zipList = execFileSync("python3", ["-m", "zipfile", "-l", ZIP_PATH], {
    encoding: "utf8",
  })
  if (!zipList.includes("00-新手必读") || zipList.includes(".DS_Store") || zipList.includes(".md")) {
    throw new Error("ZIP 内中文目录名编码异常、混入 .DS_Store 或仍含 .md 文件")
  }
  console.log(`✓ ZIP 压缩包核验通过: ${(zipBytes / 1024 / 1024).toFixed(2)} MB，UTF-8 中文路径正常`)
  console.log("\n✅ 离线素材包完整性与合规审计全部通过")
}

main()
