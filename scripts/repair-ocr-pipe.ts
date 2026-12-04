#!/usr/bin/env npx tsx
/**
 * 清洗数据库中 OCR 把大写字母 `I` 错录为竖线 `|` 的句子（主要来自教材同步课程）。
 *
 * 默认为 --dry-run 只读预览；显式传入 --apply 才会更新数据库。
 * 用法：
 *   npx tsx scripts/repair-ocr-pipe.ts           # 只读预览 + 抽样
 *   npx tsx scripts/repair-ocr-pipe.ts --apply   # 执行更新（同步修正 english、words JSON 及中文译文里的孤立 |）
 */
import fs from "node:fs"
import mysql from "mysql2/promise"

const APPLY = process.argv.includes("--apply")

function loadDatabaseUrl(): string {
  if (fs.existsSync(".env.local")) {
    const text = fs.readFileSync(".env.local", "utf8")
    const m = text.match(/^DATABASE_URL=(.+)$/m)
    if (m) return m[1].trim().replace(/^["']|["']$/g, "")
  }
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL
  throw new Error("未找到 DATABASE_URL")
}

/**
 * 高置信度识别英文句子中 OCR 把主语代词 `I` 错录为竖线 `|` 的场景：
 *   - `|` 前为句首或空白/常见标点；
 *   - `|` 后为 `I` 的常见缩写（`'m/'ve/'ll/'d`）或英文小写实词/助动词/副词（排除后面紧跟大写词或句尾的分栏竖线，如 `| They're`、`six | This`、`have |`）。
 */
const OCR_PIPE_AS_I =
  /(^|[\s,.:;!?("“‘'（\[])\|(?=['’](?:m|ve|ll|d)\b|\s+(?:am|was|were|will|won['’]t|would|wouldn['’]t|have|haven['’]t|had|hadn['’]t|can|can['’]t|cannot|could|couldn['’]t|do|don['’]t|did|didn['’]t|must|mustn['’]t|should|shouldn['’]t|shall|may|might|need|want|wanted|like|liked|love|loved|hope|hoped|think|thought|know|knew|feel|felt|see|saw|go|went|get|got|take|took|make|made|come|came|give|gave|find|found|tell|told|ask|asked|try|tried|use|used|buy|bought|bring|brought|win|won|play|played|eat|ate|drink|drank|read|write|wrote|live|lived|work|worked|study|studied|swim|swam|help|helped|visit|visited|walk|walked|talk|talked|watch|watched|listen|listened|look|looked|start|started|finish|finished|stay|stayed|wait|waited|keep|kept|put|let|run|ran|sit|sat|stand|stood|sleep|slept|wake|woke|wear|wore|lose|lost|meet|met|leave|left|send|sent|spend|spent|hear|heard|say|said|speak|spoke|learn|learned|learnt|teach|taught|catch|caught|build|built|pick|picked|choose|chose|draw|drew|sing|sang|dance|danced|jump|jumped|climb|climbed|ride|rode|fly|flew|drive|drove|clean|cleaned|cook|cooked|wash|washed|open|opened|close|closed|stop|stopped|call|called|plan|planned|join|joined|share|shared|enjoy|enjoyed|prefer|hate|wish|believe|guess|mean|meant|agree|agreed|promise|wonder|remember|forget|forgot|understand|understood|just|also|really|never|always|often|sometimes|usually|only|still|even|already|almost|too|first|then|now|usually|seldom|hardly|surely|definitely|probably|actually|usually)\b)/g

export function fixEnglishOcrPipe(english: string): string {
  return english.replace(OCR_PIPE_AS_I, "$1I")
}

/**
 * 仅在英文确实命中 OCR `|` → `I` 的同一条句子中，顺手清理中文译文里被带偏的 `|`：
 *   - `我|` → `我`（如「我|需要那个东西」）
 *   - 句首或标点后的孤立 `|`（如「|只是想要它？」→「我只是想要它？」）
 */
export function fixChineseOcrPipe(chinese: string): string {
  return chinese
    .replace(/我\|/g, "我")
    .replace(/(^|[，。？！；：、\s])\|(?=[\u4e00-\u9fff])/g, "$1我")
}

interface WordEntry {
  english?: string
  word?: string
  phonetic?: string
  [k: string]: unknown
}

function fixWordsJson(raw: unknown): { changed: boolean; next: unknown } {
  if (!raw) return { changed: false, next: raw }
  let arr: WordEntry[] | null = null
  let isString = false
  if (typeof raw === "string") {
    isString = true
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) arr = parsed
    } catch {
      return { changed: false, next: raw }
    }
  } else if (Array.isArray(raw)) {
    arr = raw as WordEntry[]
  }
  if (!arr) return { changed: false, next: raw }

  let changed = false
  const nextArr = arr.map((item) => {
    if (!item || typeof item !== "object") return item
    let itemChanged = false
    const copy = { ...item }
    if (typeof copy.english === "string" && copy.english.includes("|")) {
      const fixed = fixEnglishOcrPipe(copy.english)
      if (fixed !== copy.english) {
        copy.english = fixed
        if (fixed === "I" && !copy.phonetic) copy.phonetic = "/aɪ/"
        itemChanged = true
      }
    }
    if (typeof copy.word === "string" && copy.word.includes("|")) {
      const fixed = fixEnglishOcrPipe(copy.word)
      if (fixed !== copy.word) {
        copy.word = fixed
        if (fixed === "I" && !copy.phonetic) copy.phonetic = "/aɪ/"
        itemChanged = true
      }
    }
    if (itemChanged) changed = true
    return itemChanged ? copy : item
  })

  if (!changed) return { changed: false, next: raw }
  return { changed: true, next: isString ? JSON.stringify(nextArr) : nextArr }
}

async function main() {
  const url = loadDatabaseUrl()
  const conn = await mysql.createConnection({ uri: url, connectTimeout: 10000 })

  // 先查出所有含 `|` 的句子（仅约 3852 行，速度很快）
  const [rows] = await conn.query<mysql.RowDataPacket[]>(`
    SELECT s.id, s.english, s.chinese, s.words, l.title AS lessonTitle, c.title AS courseTitle,
           (c.deleted_at IS NULL AND l.deleted_at IS NULL) AS isActive
    FROM sentences s
    JOIN lessons l ON s.lesson_id = l.id
    JOIN courses c ON l.course_id = c.id
    WHERE s.english LIKE '%|%'
  `)

  const toFix: Array<{
    id: string
    courseTitle: string
    isActive: number
    oldEn: string
    newEn: string
    oldZh: string
    newZh: string
    wordsChanged: boolean
    nextWords: unknown
  }> = []
  const skipped: Array<{ id: string; courseTitle: string; english: string }> = []

  for (const r of rows) {
    const oldEn = String(r.english ?? "")
    const newEn = fixEnglishOcrPipe(oldEn)
    if (newEn === oldEn) {
      skipped.push({ id: String(r.id), courseTitle: String(r.courseTitle ?? ""), english: oldEn })
      continue
    }
    const oldZh = String(r.chinese ?? "")
    const newZh = oldZh.includes("|") ? fixChineseOcrPipe(oldZh) : oldZh
    const wRes = fixWordsJson(r.words)
    toFix.push({
      id: String(r.id),
      courseTitle: String(r.courseTitle ?? ""),
      isActive: Number(r.isActive),
      oldEn,
      newEn,
      oldZh,
      newZh,
      wordsChanged: wRes.changed,
      nextWords: wRes.next,
    })
  }

  const activeFixCount = toFix.filter((x) => x.isActive === 1).length
  const zhFixCount = toFix.filter((x) => x.newZh !== x.oldZh).length
  const wordsFixCount = toFix.filter((x) => x.wordsChanged).length

  console.log(`=== OCR 竖线 | -> I 清洗报告 (${APPLY ? "APPLY 模式" : "DRY-RUN 预览"}) ===`)
  console.log(`扫描到含 | 句子总数: ${rows.length}`)
  console.log(`命中可安全修复: ${toFix.length}（其中在架课程 ${activeFixCount} 条）`)
  console.log(`  - 同步修正中文译文含 |: ${zhFixCount} 条`)
  console.log(`  - 同步修正 words JSON: ${wordsFixCount} 条`)
  console.log(`跳过（非孤立 I，如分隔符/音标等）: ${skipped.length} 条`)

  console.log("\n--- 拟修复抽样（前 15 条）---")
  for (const item of toFix.slice(0, 15)) {
    console.log(`  [${item.courseTitle}]`)
    console.log(`    EN前: ${item.oldEn}`)
    console.log(`    EN后: ${item.newEn}`)
    if (item.newZh !== item.oldZh) {
      console.log(`    ZH前: ${item.oldZh}`)
      console.log(`    ZH后: ${item.newZh}`)
    }
  }

  if (skipped.length > 0) {
    console.log("\n--- 跳过不改抽样（前 10 条）---")
    for (const s of skipped.slice(0, 10)) {
      console.log(`  [${s.courseTitle}] ${s.english}`)
    }
  }

  if (APPLY && toFix.length > 0) {
    console.log(`\n开始分批写入数据库（共 ${toFix.length} 条）...`)
    let done = 0
    for (const item of toFix) {
      if (item.wordsChanged) {
        const serializedWords =
          typeof item.nextWords === "string" ? item.nextWords : JSON.stringify(item.nextWords)
        await conn.execute(
          "UPDATE sentences SET english = ?, chinese = ?, words = ? WHERE id = ?",
          [item.newEn, item.newZh, serializedWords, item.id],
        )
      } else {
        await conn.execute("UPDATE sentences SET english = ?, chinese = ? WHERE id = ?", [
          item.newEn,
          item.newZh,
          item.id,
        ])
      }
      done++
      if (done % 500 === 0 || done === toFix.length) {
        console.log(`  已更新 ${done}/${toFix.length}`)
      }
    }
    console.log("数据库更新完成！")
  }

  await conn.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
