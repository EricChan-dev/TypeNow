/**
 * 生成素材库目录页：把本地 989 个片子按「期 → 方向」列成一张可点的网页，
 * 传到 OSS 上，这样不用登控制台就能看清单、点开播。
 *
 *   npx tsx scripts/qimeng-library-index.ts          # 只生成到 .tmp-qm/
 *   npx tsx scripts/qimeng-library-index.ts --apply  # 生成并上传
 *
 * 用的是 upload 脚本里同一份 key 映射（buildJobs），
 * 所以页面上每条链接就是 OSS 上的真实路径，不会对不上。
 */
import { writeFileSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { buildJobs, put, PREFIX, HOST } from "./upload-qimeng-library"

const ROOT = process.cwd()
const OUT_HTML = join(ROOT, ".tmp-qm/library-index.html")
const OUT_CSV = join(ROOT, ".tmp-qm/library-catalog.csv")
const APPLY = process.argv.includes("--apply")

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const mb = (n: number) => (n / 1024 / 1024).toFixed(n / 1024 / 1024 >= 100 ? 0 : 1)

/** 期次的中文名，仅用于页面上给人看 */
const SEASON_LABEL: Record<string, string> = {
  "season-01-may-jun": "第一期 · 5–6 月",
  "season-02-jul": "第二期 · 7 月",
  "season-03-aug": "第三期 · 8 月",
  "season-04-sep": "第四期 · 9 月",
  "season-05-oct": "第五期 · 10 月",
  "season-06-nov": "第六期 · 11 月",
  "season-06b-landscape": "第六期 · 全横屏",
  "season-07-dec": "第七期 · 12 月",
  "season-08-jan": "第八期 · 1 月",
  "season-09-feb": "第九期 · 2 月",
  "wave-01": "第一波更新",
  "frank-studio": "Frank 的启迪小屋",
  "": "根目录（版权声明等）",
}

const DIR_LABEL: Record<string, string> = { landscape: "横屏", portrait: "竖屏" }

async function main() {
  const { jobs } = await buildJobs()
  const rows = jobs
    .map((j) => {
      const segs = j.key.split("/") // qimeng / library / season-xx / [dir] / file
      const season = segs[2] ?? ""
      const dir = segs.length === 5 ? segs[3] : ""
      return { key: j.key, size: j.size, season, dir, name: segs[segs.length - 1] }
    })
    .sort((a, b) => (a.season + a.dir + a.name).localeCompare(b.season + b.dir + b.name))

  const totalBytes = rows.reduce((a, r) => a + r.size, 0)
  const seasons = [...new Set(rows.map((r) => r.season))]
  const stamp = new Date().toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })

  const sections = seasons
    .map((s) => {
      const list = rows.filter((r) => r.season === s)
      const bytes = list.reduce((a, r) => a + r.size, 0)
      const groups = [...new Set(list.map((r) => r.dir))]
      const body = groups
        .map((d) => {
          const items = list.filter((r) => r.dir === d)
          const lis = items
            .map(
              (r) =>
                `<li><a href="${HOST}/${r.key}" target="_blank" rel="noopener">${esc(r.name)}</a><span>${mb(r.size)} MB</span></li>`,
            )
            .join("")
          const head = d ? `<h3>${esc(DIR_LABEL[d] ?? d)} · ${items.length}</h3>` : items.length ? "" : ""
          return `${head}<ul>${lis}</ul>`
        })
        .join("")
      return `<section><h2>${esc(SEASON_LABEL[s] ?? s)}<em>${list.length} 个 · ${mb(bytes)} MB</em></h2>${body}</section>`
    })
    .join("")

  const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>启蒙英语 · 素材库</title>
<style>
:root{--pri:#ff8a5b;--ink:#3b2f2a;--ink2:#8c7a72;--line:#f0e3d8;--bg:#fffaf5}
*{box-sizing:border-box}
body{margin:0;padding:0 20px 80px;background:var(--bg);color:var(--ink);
  font:15px/1.6 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif}
header{padding:40px 0 24px;border-bottom:2px solid var(--line)}
h1{margin:0 0 6px;font-size:26px;letter-spacing:.5px}
.meta{color:var(--ink2);font-size:13px}
section{margin-top:34px}
h2{display:flex;align-items:baseline;gap:12px;margin:0 0 10px;font-size:17px}
h2 em{font-style:normal;font-weight:400;color:var(--ink2);font-size:12.5px}
h3{margin:16px 0 6px;font-size:13px;color:var(--ink2);font-weight:600}
ul{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-radius:14px;overflow:hidden;background:#fff}
li{display:flex;align-items:center;gap:12px;padding:9px 14px;border-bottom:1px solid var(--line)}
li:last-child{border-bottom:0}
li a{flex:1;color:var(--ink);text-decoration:none;word-break:break-all;font-size:13.5px}
li a:hover{color:var(--pri)}
li span{color:var(--ink2);font-size:12px;white-space:nowrap}
footer{margin-top:44px;color:var(--ink2);font-size:12px;line-height:1.9}
code{background:#fff;border:1px solid var(--line);border-radius:5px;padding:1px 5px;font-size:12px}
</style></head><body>
<header>
  <h1>启蒙英语 · 素材库</h1>
  <div class="meta">${rows.length} 个文件 · ${(totalBytes / 1024 / 1024 / 1024).toFixed(2)} GB · 生成于 ${stamp}</div>
</header>
${sections}
<footer>
  路径规则：<code>https://cdn.typenow.cn/qimeng/library/&lt;期&gt;/[横屏|竖屏]/&lt;文件名&gt;</code><br>
  机器可读清单：<a href="${HOST}/${PREFIX}/_manifest.csv">_manifest.csv</a> ·
  <a href="${HOST}/${PREFIX}/_catalog.csv">_catalog.csv</a><br>
  素材仅供内部开发与演示使用，版权归属另谈，请勿公开分发。
</footer>
</body></html>`

  writeFileSync(OUT_HTML, html, "utf8")

  const csv = ["key,url,size_bytes,size_mb", ...rows.map((r) => `${r.key},${HOST}/${r.key},${r.size},${mb(r.size)}`)].join("\n")
  writeFileSync(OUT_CSV, csv, "utf8")

  console.log(`目录页：${OUT_HTML}（${rows.length} 条，${(totalBytes / 1024 / 1024 / 1024).toFixed(2)}GB）`)
  console.log(`清单：${OUT_CSV}`)
  console.log(`访问地址：${HOST}/${PREFIX}/_index.html`)

  if (!APPLY) {
    console.log("\n（未上传；加 --apply 上传目录页与清单）")
    return
  }

  for (const [file, key, type] of [
    [OUT_HTML, `${PREFIX}/_index.html`, "text/html; charset=utf-8"],
    [OUT_CSV, `${PREFIX}/_catalog.csv`, "text/csv; charset=utf-8"],
  ] as const) {
    await put({ local: file, key, size: readFileSync(file).length, type })
    console.log(`已上传 ${key}`)
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
