/**
 * 把从教材 PDF 抽取出来的册子写成一门「教材同步」课程。
 *
 * 输入是 draft JSON（由 PDF 抽取 + DeepSeek 翻译生成），结构：
 *   { source: "<pdf 路径>", chapters: [{ page, last?, unit, unitTitle, name, sentences: [{ en, zh }] }] }
 *
 * 设计约束（2026-11-21 与产品确认）：
 * - 新版与旧版**并存**，标题带「2026版」；旧版之后由运营手动下线，不从这里删。
 * - 课时不拆：一章 = 一课时，句数按教材页自然分布（中位 ~19 句）。
 * - 封面用教材封面，裁 3:4 后传 OSS，按 courses/<id>.webp 命名（与存量封面同构）。
 * - 先写草稿（is_published=0），加 --publish 才对外。
 *
 * 用法：
 *   tsx scripts/import-textbook-course.mts --draft=/tmp/draft-bj6a-merged.json \
 *     --cover=/tmp/cover-crop.png --title="【北京版】六年级上册【2026版课本同步】" \
 *     --version=beijing --grade=grade_6 [--publish] [--apply]
 */
import { createHmac, randomUUID } from "node:crypto"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { config } from "dotenv"
import mysql from "mysql2/promise"

const __dirname = dirname(fileURLToPath(import.meta.url))
config({ path: join(__dirname, "..", ".env.local") })

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, ...rest] = a.replace(/^--/, "").split("=")
    return [k, rest.join("=") || "true"]
  }),
)

const DRAFT = args.get("draft") ?? ""
const COVER = args.get("cover") ?? ""
const TITLE = args.get("title") ?? ""
const VERSION_KEY = args.get("version") ?? ""
const DESC_ARG = args.get("desc") ?? ""
const GRADE = args.get("grade") ?? ""
const PUBLISH = args.has("publish")
const APPLY = args.has("apply")

const BUCKET = process.env.OSS_BUCKET || "typenow-covers"
const OSS_ENDPOINT = `${BUCKET}.oss-cn-hangzhou.aliyuncs.com`
const CDN_BASE = process.env.OSS_COVER_BASE || "https://cdn.typenow.cn"

interface DraftSentence {
  en: string
  zh: string
  low?: boolean
}
interface DraftChapter {
  page: number
  last?: number
  unit?: string
  unitTitle?: string
  name?: string
  sentences: DraftSentence[]
}

function fail(msg: string): never {
  console.error("✗", msg)
  process.exit(1)
}

for (const [k, v] of [
  ["draft", DRAFT],
  ["title", TITLE],
  ["version", VERSION_KEY],
  ["grade", GRADE],
] as const) {
  if (!v) fail(`缺少 --${k}`)
}
if (!existsSync(DRAFT)) fail(`draft 不存在：${DRAFT}`)

const draft = JSON.parse(readFileSync(DRAFT, "utf8")) as {
  source: string
  chapters: DraftChapter[]
}

// 只保留能入练习的句子：有英文、有中文、非低置信
const chapters = draft.chapters
  .map((c, i) => ({
    ...c,
    name: c.name || `Chapter ${i + 1}`,
    sentences: c.sentences.filter((s) => s.en?.trim() && s.zh?.trim() && !s.low),
  }))
  .filter((c) => c.sentences.length > 0)

const sentenceTotal = chapters.reduce((n, c) => n + c.sentences.length, 0)
if (!chapters.length) fail("draft 里没有可用课时")

console.log(`课程：${TITLE}`)
console.log(`课时：${chapters.length}　句子：${sentenceTotal}　版本：${VERSION_KEY}　年级：${GRADE}`)
console.log(`封面：${COVER || "（无）"}　发布：${PUBLISH ? "是" : "否（草稿）"}`)
if (!APPLY) {
  console.log("\n[dry-run] 加 --apply 才会写库")
  for (const [i, c] of chapters.slice(0, 5).entries()) {
    console.log(`  ${i + 1}. ${c.name}　${c.sentences.length} 句`)
  }
  process.exit(0)
}

const akId = process.env.ALIYUN_ACCESS_KEY_ID?.trim()
const akSecret = process.env.ALIYUN_ACCESS_KEY_SECRET?.trim()

function ossAuth(verb: string, key: string, contentType: string, date: Date): string {
  const resource = `/${BUCKET}/${key}`
  const sts = `${verb}\n\n${contentType}\n${date.toUTCString()}\n${resource}`
  return `OSS ${akId}:${createHmac("sha1", akSecret!).update(sts).digest("base64")}`
}

async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  const date = new Date()
  const res = await fetch(`https://${OSS_ENDPOINT}/${key}`, {
    method: "PUT",
    headers: {
      Date: date.toUTCString(),
      Authorization: ossAuth("PUT", key, contentType, date),
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
    body,
  })
  if (res.status !== 200) throw new Error(`PUT ${key} → ${res.status} ${(await res.text()).slice(0, 160)}`)
}

const courseId = randomUUID()

// 封面：PNG → WebP（cwebp），按存量约定 courses/<id>.webp
async function uploadCover(): Promise<string | null> {
  if (!COVER) return null
  if (!existsSync(COVER)) fail(`封面不存在：${COVER}`)
  if (!akId || !akSecret) fail("缺少 ALIYUN_ACCESS_KEY_ID / ALIYUN_ACCESS_KEY_SECRET")
  const webpPath = `/tmp/${courseId}.webp`
  execFileSync("cwebp", ["-quiet", "-q", "86", COVER, "-o", webpPath])
  const key = `courses/${courseId}.webp`
  await putObject(key, readFileSync(webpPath), "image/webp")
  return `${CDN_BASE}/${key}`
}

const db = await mysql.createConnection(process.env.DATABASE_URL!)
const coverUrl = await uploadCover()
if (coverUrl) console.log("封面已上传：", coverUrl)

const wordsOf = (s: string) => s.trim().split(/\s+/).filter(Boolean).length

try {
  await db.beginTransaction()
  await db.query(
    `INSERT INTO courses
       (id, title, description, cover_url, source, source_name, category_key, sub_category_key,
        textbook_version, content_type, is_published, learner_count, usage_count)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      courseId,
      TITLE,
      DESC_ARG || `《${TITLE.replace(/【[^】]*】/g, "").trim()}》由 ${draft.source.split("/").pop()} 抽取，共 ${sentenceTotal} 句（${chapters.length} 课时）`,
      coverUrl,
      "official",
      "官方",
      "school_sync",
      GRADE,
      VERSION_KEY,
      "text",
      PUBLISH ? 1 : 0,
      0,
      0,
    ],
  )

  for (const [i, ch] of chapters.entries()) {
    const lessonId = randomUUID()
    await db.query(`INSERT INTO lessons (id, course_id, title, summary, sort_order) VALUES (?,?,?,?,?)`, [
      lessonId,
      courseId,
      ch.name,
      "",
      i + 1,
    ])
    const rows = ch.sentences.map((s, j) => [
      randomUUID(),
      lessonId,
      s.en.trim(),
      s.zh.trim(),
      j + 1,
      wordsOf(s.en),
    ])
    if (!rows.length) continue
    await db.query(
      `INSERT INTO sentences (id, lesson_id, english, chinese, sort_order, words_count) VALUES ?`,
      [rows],
    )
  }

  await db.commit()
  console.log(`✓ 已写入 course=${courseId}（${chapters.length} 课时 / ${sentenceTotal} 句）`)
  writeFileSync(
    "/tmp/last-textbook-import.json",
    JSON.stringify({ courseId, title: TITLE, chapters: chapters.length, sentences: sentenceTotal }, null, 2),
  )
} catch (err) {
  await db.rollback()
  throw err
} finally {
  await db.end()
}
