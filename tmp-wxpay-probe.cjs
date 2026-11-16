// 用生产环境的微信支付凭证直接查一笔历史交易：能查到=这笔单子确实在该商户号下。
const fs = require("node:fs"), crypto = require("node:crypto"), https = require("node:https")
const env = Object.fromEntries(fs.readFileSync("/home/admin/TypeNow/.env.production","utf8").split("\n").filter(l=>/^[A-Z0-9_]+=/.test(l)).map(l=>{const i=l.indexOf("=");return [l.slice(0,i), l.slice(i+1).replace(/^"|"$/g,"").replace(/\\n/g,"\n")]}))
const mchId = env.WECHAT_PAY_MCH_ID, serial = env.WECHAT_PAY_SERIAL_NO
let pk = env.WECHAT_PAY_PRIVATE_KEY || ""
const pkPath = env.WECHAT_PAY_PRIVATE_KEY_PATH
if (!pk && pkPath) pk = fs.readFileSync(pkPath, "utf8")
if (!pk) { console.log("PRIVATE_KEY 缺失"); process.exit(1) }
const txid = process.argv[2]
const path = `/v3/pay/transactions/id/${txid}?mchid=${mchId}`
const ts = Math.floor(Date.now()/1000), nonce = crypto.randomBytes(16).toString("hex")
const msg = `GET\n${path}\n${ts}\n${nonce}\n\n`
const sig = crypto.createSign("RSA-SHA256").update(msg).sign(pk, "base64")
const auth = `WECHATPAY2-SHA256-RSA2048 mchid="${mchId}",nonce_str="${nonce}",signature="${sig}",timestamp="${ts}",serial_no="${serial}"`
const req = https.request({ host: "api.mch.weixin.qq.com", path, method: "GET", headers: { Authorization: auth, Accept: "application/json" } }, (res) => {
  let b = ""; res.setEncoding("utf8"); res.on("data", c => b += c); res.on("end", () => {
    console.log("HTTP", res.statusCode)
    try { const j = JSON.parse(b); console.log(JSON.stringify({ appid: j.appid, mchid: j.mchid, sub_mchid: j.sub_mchid, sp_appid: j.sp_appid, trade_state: j.trade_state, amount: j.amount, success_time: j.success_time, out_trade_no: j.out_trade_no }, null, 1)) }
    catch { console.log(b.slice(0, 400)) }
  })
})
req.on("error", e => console.log("ERR", e.message)); req.end()
