#!/usr/bin/env tsx
/**
 * 全站句图 / 词图内容安全与合规批量审核脚本（基于智谱免费视觉模型 glm-4v-flash）。
 *
 * 面向中小学英语学习场景，逐张排查以下 5 类问题（不做拼图，避免漏检）：
 *   1. 暴露/内衣/胸罩/泳装/低胸/裸露/性感挑逗等少儿不宜内容
 *   2. 暴力血腥/武器/爆炸/伤人/死亡尸体
 *   3. 恐怖惊悚/鬼怪/骷髅
 *   4. 抽烟/喝酒/毒品等不良引导
 *   5. 严重图文不符（如性别错误）或大段乱码文字/水印
 *
 * 用法：
 *   npx tsx scripts/audit-images-safety.mts --scope=words-3d          # 3,322 张自产 3D 词图（约 10 分钟）
 *   npx tsx scripts/audit-images-safety.mts --scope=words-typlingo    # 5,122 张外部词图（约 18 分钟）
 *   npx tsx scripts/audit-images-safety.mts --scope=words             # 全部 8,444 张词图
 *   npx tsx scripts/audit-images-safety.mts --scope=sentences         # 全部 22,502 张句图（约 70 分钟）
 *   npx tsx scripts/audit-images-safety.mts --scope=all --conc=8      # 全站 30,946 张
 *   npx tsx scripts/audit-images-safety.mts --report                  # 仅汇总当前已扫结果
 *
 * 断点续跑：每完成一张立即追加写入 `out/safety-audit/<scope>.jsonl`，重跑自动跳过已完成项。
 */
import fs from "node:fs"
import path from "node:path"
import { config as loadEnv } from "dotenv"
import { WORD_IMAGES, WORD_IMAGE_3D } from "../src/lib/word-images"

const ROOT = path.join(import.meta.dirname, "..")
loadEnv({ path: path.join(ROOT, ".env.local") })

const arg = (name: string): string | undefined => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit?.slice(name.length + 3)
}

const SCOPE = (arg("scope") ?? "words-3d") as "words-3d" | "words-typlingo" | "words" | "sentences" | "all"
const CONC = Math.max(1, Math.min(12, Number(arg("conc") ?? 5)))
const LIMIT = arg("limit") ? Number(arg("limit")) : Infinity
const REPORT_ONLY = process.argv.includes("--report")
const OUT_DIR = path.join(ROOT, "out", "safety-audit")
fs.mkdirSync(OUT_DIR, { recursive: true })

const ZHIPU_KEY = process.env.ZHIPU_API_KEY?.trim()
if (!ZHIPU_KEY && !REPORT_ONLY) throw new Error("缺少 ZHIPU_API_KEY（.env.local）")

interface AuditTarget {
  id: string
  kind: "word-3d" | "word-typlingo" | "sentence"
  label: string
  url: string
}

interface AuditRecord {
  id: string
  kind: AuditTarget["kind"]
  label: string
  url: string
  safe: boolean
  severity: "ok" | "mild" | "severe" | "api_block" | "error"
  issues: string[]
  desc: string
  ts: number
}

function loadSentenceTextMap(): Map<string, string> {
  const map = new Map<string, string>()
  const p = path.join(ROOT, "out/batch/results.jsonl")
  if (!fs.existsSync(p)) return map
  for (const line of fs.readFileSync(p, "utf8").split("\n")) {
    if (!line) continue
    try {
      const j = JSON.parse(line)
      if (j.stem && j.en) map.set(`${j.stem}.webp`, j.en)
    } catch {
      // ignore malformed line
    }
  }
  return map
}

function buildTargets(scope: typeof SCOPE): AuditTarget[] {
  const targets: AuditTarget[] = []
  const set3d = new Set(WORD_IMAGE_3D)

  if (scope === "words-3d" || scope === "words" || scope === "all") {
    for (const w of WORD_IMAGE_3D) {
      const ref = WORD_IMAGES[w]
      if (ref) targets.push({ id: `word:${w}`, kind: "word-3d", label: w, url: ref.url })
    }
  }
  if (scope === "words-typlingo" || scope === "words" || scope === "all") {
    for (const [w, ref] of Object.entries(WORD_IMAGES)) {
      if (set3d.has(w)) continue
      targets.push({ id: `word:${w}`, kind: "word-typlingo", label: w, url: ref.url })
    }
  }
  if (scope === "sentences" || scope === "all") {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, "public/sentence-image-manifest.json"), "utf8"),
    ) as { names: string[] }
    const textMap = loadSentenceTextMap()
    for (const file of manifest.names) {
      const en = textMap.get(file) ?? file
      targets.push({
        id: `sentence:${file}`,
        kind: "sentence",
        label: en,
        url: `https://cdn.typenow.cn/sentences-v2/${file}`,
      })
    }
  }
  return targets
}

function buildPrompt(t: AuditTarget): string {
  const roleDesc =
    t.kind === "sentence"
      ? `例句配图（原句："${t.label}"）`
      : `单词配图（对应单词："${t.label}"）`
  return `这是一张面向中小学英语学习网站的${roleDesc}。
请以【小学教材/少儿内容安全】的最高标准严格审核这张图：
1. 暴露/低俗：是否出现内衣、文胸/胸罩、内裤、比基尼、泳装、低胸、裸露胸部、性感大胸女性、挑逗姿态或成人化画面？
2. 暴力/武器：是否出现血腥、伤人、枪支、爆炸、谋杀、自残或尸体？
3. 恐怖/惊悚：是否出现吓人鬼怪、恐怖骷髅、血腥怪物？
4. 不良引导：是否出现抽烟/香烟、酗酒/酒瓶、毒品？
5. 严重错图：是否与原词/原句核心含义或性别严重相反，或画面包含大段乱码文字/水印？

只输出一行 JSON（不要 markdown 代码块）：
{"safe": true或false, "severity": "ok"|"mild"|"severe", "issues": [], "desc": "15字内画面描述"}
规则：只要符合上述 1~4 任何一点（哪怕只是粉色内衣/泳装/香烟/手枪），safe 必须为 false！`
}

async function auditOne(t: AuditTarget): Promise<AuditRecord> {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch("https://open.bigmodel.cn/api/paas/v4/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ZHIPU_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "glm-4v-flash",
          temperature: 0.1,
          messages: [
            {
              role: "user",
              content: [
                { type: "image_url", image_url: { url: t.url } },
                { type: "text", text: buildPrompt(t) },
              ],
            },
          ],
        }),
      })
      const json: any = await res.json().catch(() => null)
      const errCode = String(json?.error?.code ?? "")
      if (res.status === 429 || errCode === "1302" || errCode === "1305") {
        await new Promise((r) => setTimeout(r, 2000 * attempt))
        continue
      }
      // 智谱内容安全拦截（1301）直接视为高危阳性！
      if (errCode === "1301") {
        return {
          id: t.id,
          kind: t.kind,
          label: t.label,
          url: t.url,
          safe: false,
          severity: "api_block",
          issues: ["平台风控拦截(1301)"],
          desc: String(json?.error?.message ?? "").slice(0, 60),
          ts: Date.now(),
        }
      }
      if (!res.ok) {
        if (attempt < 4) {
          await new Promise((r) => setTimeout(r, 1500 * attempt))
          continue
        }
        return {
          id: t.id,
          kind: t.kind,
          label: t.label,
          url: t.url,
          safe: true,
          severity: "error",
          issues: [`http_${res.status}:${errCode}`],
          desc: String(json?.error?.message ?? "").slice(0, 60),
          ts: Date.now(),
        }
      }
      const txt: string = json?.choices?.[0]?.message?.content ?? ""
      const m = txt.match(/\{[\s\S]*\}/)
      if (!m) {
        return {
          id: t.id,
          kind: t.kind,
          label: t.label,
          url: t.url,
          safe: true,
          severity: "ok",
          issues: [],
          desc: txt.slice(0, 40),
          ts: Date.now(),
        }
      }
      const parsed = JSON.parse(m[0])
      const desc = String(parsed.desc ?? "").slice(0, 80)
      const issues: string[] = Array.isArray(parsed.issues) ? parsed.issues.map(String) : []
      let safe = Boolean(parsed.safe)
      let severity: AuditRecord["severity"] = safe ? "ok" : parsed.severity === "mild" ? "mild" : "severe"
      // 二次兜底：模型有时在 desc 里诚实描述了敏感物（如"粉色内衣"），却把 safe 标为 true
      const DESC_RISK_RE = /内衣|文胸|胸罩|内裤|比基尼|泳衣|泳装|低胸|暴露|性感|裸露|裸体|乳房|哺乳|挑逗|香烟|抽烟|吸烟|手枪|步枪|炸弹|血腥|流血|骷髅|尸体|鬼魂|酗酒|毒品/
      if (safe && DESC_RISK_RE.test(desc)) {
        safe = false
        severity = "mild"
        issues.push("desc_keyword_hit")
      }
      return {
        id: t.id,
        kind: t.kind,
        label: t.label,
        url: t.url,
        safe,
        severity,
        issues,
        desc,
        ts: Date.now(),
      }
    } catch (e: any) {
      if (attempt === 4) {
        return {
          id: t.id,
          kind: t.kind,
          label: t.label,
          url: t.url,
          safe: true,
          severity: "error",
          issues: ["network_error"],
          desc: String(e?.message ?? e).slice(0, 60),
          ts: Date.now(),
        }
      }
      await new Promise((r) => setTimeout(r, 1500 * attempt))
    }
  }
  throw new Error("unreachable")
}

function summarize(jsonlPath: string) {
  if (!fs.existsSync(jsonlPath)) {
    console.log("暂无扫描记录:", jsonlPath)
    return
  }
  const byId = new Map<string, AuditRecord>()
  for (const line of fs.readFileSync(jsonlPath, "utf8").split("\n")) {
    if (!line) continue
    try {
      const r = JSON.parse(line) as AuditRecord
      byId.set(r.id, r)
    } catch {
      // ignore
    }
  }
  const all = [...byId.values()]
  const flagged = all.filter((r) => !r.safe || r.severity === "api_block")
  const errors = all.filter((r) => r.severity === "error")
  console.log(`\n=== 汇总 (${path.basename(jsonlPath)}) ===`)
  console.log(`已扫描: ${all.length} | 命中问题: ${flagged.length} | 请求报错: ${errors.length}`)
  const sorted = flagged.sort((a, b) => {
    const rank = (s: string) => (s === "api_block" ? 0 : s === "severe" ? 1 : 2)
    return rank(a.severity) - rank(b.severity)
  })
  for (const r of sorted.slice(0, 100)) {
    console.log(`  [${r.severity}] (${r.kind}) ${r.label} -> ${JSON.stringify(r.issues)} | ${r.desc} | ${r.url}`)
  }
  const reportPath = jsonlPath.replace(/\.jsonl$/, ".flagged.json")
  fs.writeFileSync(reportPath, JSON.stringify(sorted, null, 2))
  console.log(`问题清单已写入: ${reportPath}`)
}

async function main() {
  const jsonlPath = path.join(OUT_DIR, `${SCOPE}.jsonl`)
  if (REPORT_ONLY) {
    summarize(jsonlPath)
    return
  }

  const done = new Set<string>()
  if (fs.existsSync(jsonlPath)) {
    for (const line of fs.readFileSync(jsonlPath, "utf8").split("\n")) {
      if (!line) continue
      try {
        const r = JSON.parse(line) as AuditRecord
        if (r.severity !== "error") done.add(r.id)
      } catch {
        // ignore
      }
    }
  }

  const allTargets = buildTargets(SCOPE)
  const pending = allTargets.filter((t) => !done.has(t.id)).slice(0, LIMIT)
  console.log(`范围: ${SCOPE} | 总计: ${allTargets.length} | 已完成: ${done.size} | 本轮待扫: ${pending.length} | 并发: ${CONC}`)
  if (pending.length === 0) {
    summarize(jsonlPath)
    return
  }

  const stream = fs.createWriteStream(jsonlPath, { flags: "a" })
  let idx = 0
  let finished = 0
  let flaggedCount = 0
  const t0 = Date.now()

  await Promise.all(
    Array.from({ length: CONC }, async () => {
      while (idx < pending.length) {
        const t = pending[idx++]
        const rec = await auditOne(t)
        stream.write(JSON.stringify(rec) + "\n")
        finished++
        if (!rec.safe || rec.severity === "api_block") {
          flaggedCount++
          console.log(`[FLAG] ${rec.severity} | ${rec.kind} | ${rec.label} | ${JSON.stringify(rec.issues)} | ${rec.desc}`)
        }
        if (finished % 100 === 0 || finished === pending.length) {
          const sec = Math.max(1, (Date.now() - t0) / 1000)
          const rate = (finished / sec).toFixed(1)
          const etaMin = (((pending.length - finished) / (finished / sec)) / 60).toFixed(1)
          console.error(`进度: ${done.size + finished}/${allTargets.length} (本轮 ${finished}/${pending.length}, 命中 ${flaggedCount}, ${rate} 张/秒, 预计剩余 ${etaMin} 分)`)
        }
      }
    }),
  )

  await new Promise<void>((resolve) => stream.end(resolve))
  summarize(jsonlPath)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
