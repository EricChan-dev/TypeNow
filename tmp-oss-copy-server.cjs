// 在 ECS 上跑（v2）：旧桶公共读 → 匿名 GET，新桶用 AK2 签名 PUT。
// v1 用 undici fetch 流式 PUT，12 并发直接把 1.8G 内存打爆（dmesg 有 OOM kill）。
// v2 改用 node:https + pipeline 真流式，并发降到 4。
const crypto = require("node:crypto")
const fs = require("node:fs")
const https = require("node:https")
const { pipeline } = require("node:stream/promises")

const SRC = "typenow-covers"
const DST = "miaoxueshe-covers"
const EP = "oss-cn-hangzhou-internal.aliyuncs.com"
const CONCURRENCY = 4

const env = Object.fromEntries(
  fs
    .readFileSync("/home/admin/TypeNow/.env.production", "utf8")
    .split("\n")
    .filter((l) => /^[A-Z0-9_]+=/.test(l))
    .map((l) => {
      const i = l.indexOf("=")
      return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, "")]
    }),
)
const AK = env.ALIYUN_ACCESS_KEY_ID2
const SK = env.ALIYUN_ACCESS_KEY_SECRET2
if (!AK || !SK) throw new Error("AK2 缺失")

const missing = JSON.parse(fs.readFileSync("/tmp/oss-missing.json", "utf8"))

function sign(method, bucket, key, contentType = "") {
  const date = new Date().toUTCString()
  const toSign = `${method}\n\n${contentType}\n${date}\n/${bucket}/${key}`
  const sig = crypto.createHmac("sha1", SK).update(toSign).digest("base64")
  return { date, authorization: `OSS ${AK}:${sig}` }
}

const encPath = (key) => "/" + key.split("/").map(encodeURIComponent).join("/")

const log = (msg) => {
  const line = `${new Date().toISOString()} ${msg}`
  fs.appendFileSync("/tmp/oss-copy.log", line + "\n")
}

function request(opts) {
  return new Promise((resolve, reject) => {
    const req = https.request(opts, resolve)
    req.on("error", reject)
    req.end()
  })
}

async function headDest(key) {
  const s = sign("HEAD", DST, key)
  const res = await request({
    host: `${DST}.${EP}`,
    path: encPath(key),
    method: "HEAD",
    headers: { Date: s.date, Authorization: s.authorization },
  })
  res.resume()
  return res.statusCode
}

function copyOne(key) {
  return new Promise((resolve, reject) => {
    const srcReq = https.request(
      { host: `${SRC}.${EP}`, path: encPath(key), method: "GET" },
      (srcRes) => {
        if (srcRes.statusCode !== 200) {
          srcRes.resume()
          return reject(new Error(`src ${srcRes.statusCode}`))
        }
        const type = srcRes.headers["content-type"] || "application/octet-stream"
        const cc = srcRes.headers["cache-control"] || "public, max-age=31536000, immutable"
        const len = srcRes.headers["content-length"]
        const s = sign("PUT", DST, key, type)
        const putReq = https.request(
          {
            host: `${DST}.${EP}`,
            path: encPath(key),
            method: "PUT",
            headers: {
              Date: s.date,
              Authorization: s.authorization,
              "Content-Type": type,
              "Content-Length": len,
              "Cache-Control": cc,
            },
          },
          (putRes) => {
            let body = ""
            putRes.setEncoding("utf8")
            putRes.on("data", (c) => (body += c))
            putRes.on("end", () => {
              if (putRes.statusCode >= 200 && putRes.statusCode < 300) {
                resolve(Number(len))
              } else {
                reject(new Error(`put ${putRes.statusCode} ${body.slice(0, 150)}`))
              }
            })
          },
        )
        putReq.on("error", reject)
        pipeline(srcRes, putReq).catch(reject)
      },
    )
    srcReq.on("error", reject)
    srcReq.end()
  })
}

;(async () => {
  log(`开始 v2：${missing.length} 个对象，并发 ${CONCURRENCY}`)
  let done = 0,
    ok = 0,
    skip = 0,
    fail = 0,
    bytes = 0
  const failures = []
  const queue = missing.slice()
  const started = Date.now()

  async function worker() {
    for (;;) {
      const item = queue.shift()
      if (!item) return
      let status = "fail"
      let err = ""
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          if ((await headDest(item.key)) === 200) {
            status = "skip"
            break
          }
          const n = await copyOne(item.key)
          bytes += n
          status = "ok"
          break
        } catch (e) {
          err = String(e.message || e)
          await new Promise((r) => setTimeout(r, 500 * attempt))
        }
      }
      done++
      if (status === "ok") ok++
      else if (status === "skip") skip++
      else {
        fail++
        failures.push({ key: item.key, error: err })
        log(`FAIL ${item.key}: ${err}`)
      }
      if (done % 25 === 0 || done === missing.length) {
        log(
          `进度 ${done}/${missing.length} ok=${ok} skip=${skip} fail=${fail} ${(bytes / 1048576).toFixed(0)}MB ${(
            (Date.now() - started) / 60000
          ).toFixed(1)}min`,
        )
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  fs.writeFileSync("/tmp/oss-copy-failures.json", JSON.stringify(failures))
  log(`完成 ok=${ok} skip=${skip} fail=${fail} 本次 ${(bytes / 1073741824).toFixed(2)}GB`)
})()
