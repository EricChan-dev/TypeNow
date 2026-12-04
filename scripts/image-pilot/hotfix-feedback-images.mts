#!/usr/bin/env tsx
/**
 * 配图反馈一键热补工具（免发版 5 分钟内生产自动生效）。
 *
 * 支持两种输入方式：
 *   1. 自动从生产库 `user_feedback` 捞取 `status = 'open'` 且带 `【自动附带】…当前内容：…` 的配图相关反馈：
 *      npx tsx scripts/image-pilot/hotfix-feedback-images.mts --dry-run
 *      npx tsx scripts/image-pilot/hotfix-feedback-images.mts --apply
 *   2. 手工指定单句或多句（例如重绘某句错图，自动带 --force 覆盖旧图）：
 *      npx tsx scripts/image-pilot/hotfix-feedback-images.mts --sentence="The milk has gone bad." --apply
 *
 * 全链路动作（--apply 时执行）：
 *   提取句子 → 调 run-batch.ts 生成 1248×702 WebP → promote-batch.ts 转正合并 manifest →
 *   scp 同步生产 public/sentence-image-manifest.json → 调 cdn-purge.mts 刷新对应单文件 CDN。
 */
import { execFileSync, spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { sentenceImageStem } from "../../src/lib/sentence-images"

const ROOT = path.join(import.meta.dirname, "..", "..")
const APPLY = process.argv.includes("--apply")
const PROD_SSH = process.env.PROD_SSH || "root@121.41.207.136"

const manualSentences = process.argv
  .filter((a) => a.startsWith("--sentence="))
  .map((a) => a.slice("--sentence=".length).trim())
  .filter(Boolean)

interface FeedbackItem {
  id?: string
  sentence: string
  stem: string
  reason: string
}

function fetchOpenImageFeedbacksFromProd(): FeedbackItem[] {
  const py = `
import os, re, subprocess, json
url = [l.split("=",1)[1].strip().strip(chr(34)).strip(chr(39)) for l in open("/home/admin/TypeNow/.env.production") if l.startswith("DATABASE_URL=")][0]
m = re.match(r"mysql://([^:]+):([^@]+)@([^:/]+):(\\d+)/(\\w+)", url)
u, p, h, po, db = m.groups()
env = dict(os.environ, MYSQL_PWD=p)
sql = "SELECT id, REPLACE(REPLACE(content, CHAR(9), ' '), CHAR(10), '\\\\n') FROM user_feedback WHERE status='open' AND content REGEXP '图|画面|配图|照片|插画' ORDER BY created_at DESC;"
out = subprocess.check_output(["mysql","-h",h,"-P",po,"-u",u,db,"-N","-e",sql], env=env, universal_newlines=True)
res = []
for line in out.splitlines():
    if not line.strip(): continue
    fid, body = line.split("\\t", 1)
    res.append({"id": fid, "content": body.replace("\\\\n", "\\n")})
print(json.dumps(res, ensure_ascii=False))
`.trim()

  const raw = execFileSync("ssh", ["-o", "ConnectTimeout=8", PROD_SSH, "python3", "-"], {
    input: py,
    encoding: "utf8",
  })
  const rows = JSON.parse(raw) as Array<{ id: string; content: string }>
  const items: FeedbackItem[] = []
  for (const r of rows) {
    const m = r.content.match(/当前内容：([^\n·]+)/)
    if (!m) continue
    const sent = m[1].trim()
    const stem = sentenceImageStem(sent)
    if (!stem) continue
    const firstLine = r.content.split("\n")[0].trim()
    items.push({ id: r.id, sentence: sent, stem, reason: firstLine })
  }
  return items
}

async function main() {
  const targets = new Map<string, FeedbackItem>()
  for (const s of manualSentences) {
    const stem = sentenceImageStem(s)
    if (stem) targets.set(stem, { sentence: s, stem, reason: "manual --sentence" })
  }
  if (manualSentences.length === 0) {
    for (const fb of fetchOpenImageFeedbacksFromProd()) {
      if (!targets.has(fb.stem)) targets.set(fb.stem, fb)
    }
  }

  const list = [...targets.values()]
  console.log(`命中待热补句图：${list.length} 条`)
  for (const it of list) {
    console.log(`  [${it.stem}] "${it.sentence}"  ← ${it.reason}${it.id ? ` (feedback#${it.id.slice(0, 8)})` : ""}`)
  }

  if (list.length === 0) return
  if (!APPLY) {
    console.log("\n当前为预览模式（--dry-run）；确认后加 --apply 一键生成并热更上线。")
    return
  }

  const queueFile = path.join(ROOT, "out/batch/queue-hotfix.json")
  fs.mkdirSync(path.dirname(queueFile), { recursive: true })
  fs.writeFileSync(queueFile, JSON.stringify(list.map((x) => x.sentence), null, 2) + "\n")

  const keyFile = path.join(ROOT, "keys/pic_api.txt")
  const cdnKeyFile = path.join(ROOT, "keys/cdn_key.txt")
  const pixelKey = fs.readFileSync(keyFile, "utf8").match(/sk-[a-zA-Z0-9_-]+/)?.[0] ?? ""
  const cdnKey = fs.existsSync(cdnKeyFile) ? fs.readFileSync(cdnKeyFile, "utf8").trim() : ""

  console.log("\n1/4 调用生图流水线...")
  const gen = spawnSync(
    "npx",
    ["tsx", "scripts/image-pilot/run-batch.ts", `--prompts=${queueFile}`, "--force", `--limit=${list.length}`],
    {
      cwd: ROOT,
      stdio: "inherit",
      env: {
        ...process.env,
        PIXEL_BASE: process.env.PIXEL_BASE || "https://agent3.shyfai.cn",
        PIXEL_KEY: process.env.PIXEL_KEY || pixelKey,
        PIXEL_CDN_KEY: process.env.PIXEL_CDN_KEY || cdnKey,
        PIXEL_MODEL: process.env.PIXEL_MODEL || "gpt-image-2.6",
        PIXEL_SIZE: process.env.PIXEL_SIZE || "1248x702",
        PIXEL_CONC: String(Math.min(16, list.length)),
        PIXEL_NET_CONC: "16",
        PIXEL_POLL_MS: "5000",
        PIXEL_CALLBACK: "https://typenow.cn/img-hook/ack",
      },
    },
  )
  if (gen.status !== 0) throw new Error(`run-batch 退出码 ${gen.status}`)

  console.log("\n2/4 转正复制 OSS v3→v2 并合并 manifest...")
  execFileSync("npx", ["tsx", "scripts/image-pilot/promote-batch.ts", "--apply"], { cwd: ROOT, stdio: "inherit" })

  console.log("\n3/4 同步 sentence-image-manifest.json 到生产服务器...")
  execFileSync(
    "scp",
    ["-q", path.join(ROOT, "public/sentence-image-manifest.json"), `${PROD_SSH}:/tmp/sentence-image-manifest.json`],
    { cwd: ROOT, stdio: "inherit" },
  )
  execFileSync(
    "ssh",
    [
      PROD_SSH,
      "chown admin:admin /tmp/sentence-image-manifest.json && chmod 644 /tmp/sentence-image-manifest.json && mv /tmp/sentence-image-manifest.json /home/admin/TypeNow/public/sentence-image-manifest.json",
    ],
    { cwd: ROOT, stdio: "inherit" },
  )

  console.log("\n4/4 刷新 CDN 单文件缓存...")
  const urls = list.map((it) => `https://cdn.typenow.cn/sentences-v2/${it.stem}.webp`)
  execFileSync("npx", ["tsx", "scripts/cdn-purge.mts", "File", ...urls], { cwd: ROOT, stdio: "inherit" })
  console.log("\n✅ 热补完成（生产 /api/sentence-images 最多 5 分钟内自动生效）。")
}

main().catch((e) => {
  console.error("❌ 热补失败:", e.message || e)
  process.exit(1)
})
