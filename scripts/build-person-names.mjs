/**
 * 生成 `src/lib/person-names.ts` 的跨句人名表。
 *
 * 背景：线上 `sentences.words[].pos` 有两套标注口径（UD 标签 `PROPN` /
 * `PROPN_PERSON`，与中文标签 `人名` / `专有名词`），同一个词在不同句子里
 * 会被标成不同类别 —— `Lily` 在 A 句是 `人名`、在 B 句是 `PROPN`。而
 * `PROPN` 里混着 China/English/Sunday 这类**该练**的地名语言节日，所以
 * 不能整类当人名（见 dictation-tokens.ts 的 PERSON_NAME_POS 注释）。
 *
 * 这里用「其它句子里的证据」把这个洞补上，判定是三条多数票：
 *
 *   1. 该词在**至少 2 句**里被标成 `人名`/`PROPN_PERSON`（人证）；
 *   2. 它从未被标成普通词性（比例 ≤10%）—— may/will/mark/rose/day 出局；
 *   3. 标注器**更常把它当人名**而不是普通专有名词（`专有名词` 次数 ≤ 人名次数×2）
 *      —— beijing/london/paris/england/tokyo 出局（它们绝大多数时候是地名），
 *      而 li/wang/chen 这些中文姓氏留得住（两者都常出现，人数占优）。
 *
 * 这样 sam/tom/lily/sarah 进表，may/will/mark/day/china/english/beijing 不进。
 *
 * ⚠️ 表是**快照**，会和语料漂移：`big` 就是这样进来的（`Big Ben`、课文里一条叫
 * Big 的狗贡献了 9 次人证，当时普通词性占比没超线）。所以 `buildSlotHints`
 * 在查表前加了一道 `NON_NAME_POS` 否决：本句词性是形容词/动词/副词等**非名词类**
 * 时，人名表不生效。表的陈旧由那道闸兜底，不必为了一个词重新生成整张表
 * （重新生成会连带丢掉 60 多个真名字 —— 它们被标成「名词」，旧口径算作普通词）。
 *
 * 用法（需要 .env.local 里的 DATABASE_URL，只读）：
 *   node scripts/build-person-names.mjs
 *
 * 重新生成后跑 `pnpm test`，`src/__tests__/slot-hints-names.test.ts`
 * 会校验「词表覆盖 Lily/Sam/Tom、且不覆盖 China/English/may」。
 */
import fs from "node:fs"
import path from "node:path"
import mysql from "mysql2/promise"

const env = fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8")
const url = env
  .match(/^DATABASE_URL=(.*)$/m)[1]
  .trim()
  .replace(/^["']|["']$/g, "")

/** 与 `cleanWordForNameLookup` 同口径（外加 en dash）：查表前两边都要清洗。 */
const cleanKey = (w) => w.toLowerCase().replace(/[.,!?;:"()—–\-]/g, "")

const conn = await mysql.createConnection({ uri: url })
const [rows] = await conn.query(`
  SELECT LOWER(jt.english) w,
         SUM(jt.pos IN ('人名','PROPN_PERSON')) AS name_n,
         SUM(jt.pos = '专有名词') AS zh_n,
         SUM(jt.pos = 'PROPN') AS en_n,
         SUM(jt.pos NOT IN ('人名','PROPN_PERSON','PROPN','专有名词','PUNCT','标点','')) AS other_n,
         COUNT(*) AS total_n
  FROM sentences s,
       JSON_TABLE(s.words, '$[*]' COLUMNS (
         english VARCHAR(60) PATH '$.english',
         pos VARCHAR(40) PATH '$.pos'
       )) jt
  GROUP BY LOWER(jt.english)
  HAVING w IS NOT NULL AND w <> ''
`)
await conn.end()

const names = new Set()
for (const r of rows) {
  const nameN = Number(r.name_n)
  const zhN = Number(r.zh_n)
  const enN = Number(r.en_n)
  const otherN = Number(r.other_n)
  const totalN = Number(r.total_n) || 1
  // 至少 2 句人证 + 至少 1 次被标成普通专有名词（否则它本来就由词性直接覆盖）
  if (nameN < 2 || zhN + enN < 1) continue
  // 同时被当普通词用过的（may/will/mark/rose/day…）一律不进表
  if (otherN / totalN > 0.1) continue
  // 标注器更常把它当地名/语言（beijing/london/paris…）就不算人名
  if (zhN > nameN * 2) continue
  const key = cleanKey(r.w)
  if (key.length >= 2) names.add(key)
}

const sorted = [...names].sort()
const lines = []
let line = ""
for (const w of sorted) {
  if (line.length + w.length + 1 > 96) {
    lines.push(line)
    line = w
  } else {
    line = line ? `${line} ${w}` : w
  }
}
if (line) lines.push(line)

const body = lines.map((l) => `  ${JSON.stringify(l).replace(/^"|"$/g, "")}`).join("\n")
const out = path.join(process.cwd(), "src/lib/person-names.ts")
fs.writeFileSync(
  out,
  `/**
 * 跨句归一的人名表 —— **生成物，别手改**。
 *
 * 生成器：\`node scripts/build-person-names.mjs\`（只读线上库，按 sentence.words 聚合）。
 * 判定规则：该词在 ≥2 句里被标成 \`人名\`/\`PROPN_PERSON\`，且从未(>10%)被标成普通词性。
 *
 * 为什么需要它：\`words[].pos\` 是两套标注口径混在一起的，同一个名字在不同句子里
 * 可能是 \`人名\` 也可能是 \`PROPN\`；而 \`PROPN\` 里还混着 China/English/Sunday 这类
 * **该练**的地名/语言/节日，不能整类当人名。用「其它句子怎么标它」来补这个洞，
 * 精确保住人名、同时不误伤地名（见 __tests__/slot-hints-names.test.ts 的断言）。
 *
 * ${sorted.length} 条。
 */
const RAW = \`
${body}
\`

/** 小写、去标点后的人名集合（查询前请用 cleanWordForNameLookup 清洗）。 */
export const PERSON_NAME_SURFACES: ReadonlySet<string> = new Set(
  RAW.split("\\n").flatMap((line) => line.trim().split(/\\s+/)).filter(Boolean),
)

/** 该词形是否是「有跨句人名证据」的词。 */
export function isKnownPersonName(surface: string): boolean {
  return PERSON_NAME_SURFACES.has(surface)
}
`,
  "utf8",
)
console.log(`wrote ${out}: ${sorted.length} names, ${lines.length} lines`)
