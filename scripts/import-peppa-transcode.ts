/**
 * 佩奇 S1：把 1080p mpeg4 重编码成浏览器能放的 720p H.264 并传 OSS。
 * 只做「转码 + 上传」这一段，落库与转写在另一支脚本里 —— 这一段最慢（51 集），
 * 单独跑可以在它跑的时候并行改后面的逻辑。
 * 可重入：目标 key 已存在就跳过。
 */
import { spawn } from "node:child_process"
import { readdirSync } from "node:fs"
import { loadEnv, ossPut } from "./lib/media-pipeline"

const SRC = `${process.env.HOME}/Downloads/分级视频/Peppa Pig Season 1.1080p`
const TMP = "/tmp/peppa-import"

function parse(file: string) {
  const m = file.match(/^1-(\d+)\.(.+?)【/)
  if (!m) return null
  const ep = Number(m[1])
  const title = m[2].replace(/\./g, " ")
  const slug = `s1e${String(ep).padStart(2, "0")}-${m[2].toLowerCase().replace(/\./g, "-")}`
  return { ep, title, slug, path: `${SRC}/${file}` }
}

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "ignore", "pipe"] })
    let err = ""
    p.stderr.on("data", (d) => (err += d.toString()))
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${code}: ${err.slice(-400)}`))))
  })
}

async function main() {
  const env = loadEnv()
  const files = readdirSync(SRC).filter((f) => f.endsWith(".mp4")).sort()
  console.log(`[peppa] ${files.length} files`)
  for (const file of files) {
    const info = parse(file)
    if (!info) { console.log(`skip (unparsed): ${file}`); continue }
    if (info.ep === 1) { console.log(`skip: ep1 already imported`); continue }
    const key = `animation/peppa/${info.slug}.mp4`
    const out = `${TMP}/${info.slug}.mp4`
    try {
      console.log(`[${info.ep}] transcode ${info.slug}`)
      await run("ffmpeg", ["-v", "error", "-y", "-i", info.path, "-vf", "scale=1280:720:flags=lanczos",
        "-c:v", "libx264", "-preset", "medium", "-crf", "22", "-profile:v", "high", "-level", "4.0",
        "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-ac", "2", "-movflags", "+faststart", out])
      await ossPut(env, key, out, "video/mp4")
      console.log(`[${info.ep}] uploaded https://cdn.typenow.cn/${key}`)
    } catch (e) {
      console.log(`[${info.ep}] FAILED ${(e as Error).message}`)
    }
  }
  console.log("[peppa] done")
}

main().catch((e) => { console.error(e); process.exit(1) })
