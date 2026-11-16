/**
 * 公众号自定义菜单 CLI：查看 / 预览 / 推送 / 删除。
 *
 *   npx tsx scripts/wechat-oa-menu.ts --get      # 回读线上当前菜单（含后台手工配置的）
 *   npx tsx scripts/wechat-oa-menu.ts --print    # 只打印将要推送的 JSON，不联网
 *   npx tsx scripts/wechat-oa-menu.ts --push     # 校验并推送
 *   npx tsx scripts/wechat-oa-menu.ts --delete   # 删除 API 菜单
 *
 * 菜单内容本身在 src/lib/wechat-oa-menu.ts，这里只负责「推上去」。
 *
 * ⚠️ 出口 IP 必须在公众号后台白名单里（基本配置 → IP 白名单），否则
 * `cgi-bin/token` 会返回 40164。本机通常不在白名单，所以生产推送在服务器上跑：
 *   ssh typenow-prod "cd /home/admin/TypeNow && npx tsx scripts/wechat-oa-menu.ts --push"
 *
 * 凭据从 .env.local 读（WECHAT_OA_APP_ID / WECHAT_OA_APP_SECRET），
 * 已在环境变量里的优先。**任何情况下都不打印 access_token / secret**。
 */

import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import type { OAMenu } from "../src/lib/wechat-oa-menu"

const API_BASE = "https://api.weixin.qq.com/cgi-bin"

/**
 * 把 env 文件里缺的变量补进 process.env；已存在的不覆盖。
 *
 * 顺序是 `.env.local` → `.env.production`：本地开发只有前者，服务器上只有后者
 * （`scripts/deploy-artifacts.sh` 只传产物，仓库根没有 `.env.local`）。两个都读，
 * 同一条命令才能在本机和生产都拿到正确的 `NEXT_PUBLIC_SITE_URL`。
 *
 * ⚠️ 必须在**导入 `lib/wechat-oa-menu` 之前**执行：那个模块用 `SITE_URL` 在
 * 模块顶层算出了 `WECHAT_OA_ORIGIN`，一旦被静态 import 就跟着 import 时机固化了。
 * 之前菜单链接里出现 `https://typenow.cn/login`（默认兜底域名）就是这么来的 ——
 * 菜单推上去以后点开跳到旧站，而且微信侧没有任何报错可看。
 */
function loadEnvFile(): void {
  for (const name of [".env.local", ".env.production"]) {
    const file = path.resolve(process.cwd(), name)
    if (!existsSync(file)) continue

    for (const line of readFileSync(file, "utf8").split("\n")) {
      const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line)
      if (!match) continue
      let value = match[2].trim()
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1)
      }
      if (process.env[match[1]] === undefined) process.env[match[1]] = value
    }
  }
}

loadEnvFile()

function requireCredentials(): { appId: string; appSecret: string } {
  const appId = process.env.WECHAT_OA_APP_ID
  const appSecret = process.env.WECHAT_OA_APP_SECRET
  if (!appId || !appSecret) {
    throw new Error(
      "缺少 WECHAT_OA_APP_ID / WECHAT_OA_APP_SECRET（看 .env.local）"
    )
  }
  return { appId, appSecret }
}

/**
 * 微信错误码的可执行提示。
 *
 * 这几个错误都不是「代码写错了」，而是配置问题；不给出下一步动作的话，
 * 看到 40164 的人只会以为是脚本坏了。
 */
const ERRCODE_HINTS: Record<number, string> = {
  40001: "access_token 无效（可能刚被别处刷新）",
  40013: "appid 无效",
  40125: "appsecret 无效",
  40164: "调用方出口 IP 不在公众号 IP 白名单（后台 → 基本配置）",
  48001: "该接口未授权：账号可能未认证，或没有自定义菜单权限",
  46003: "当前没有自定义菜单",
}

interface WeChatResponse {
  errcode?: number
  errmsg?: string
  [key: string]: unknown
}

function explain(data: WeChatResponse): string {
  if (!data.errcode) return "ok"
  const hint = ERRCODE_HINTS[data.errcode]
  return `errcode=${data.errcode} ${data.errmsg ?? ""}${hint ? ` → ${hint}` : ""}`
}

async function getAccessToken(appId: string, appSecret: string): Promise<string> {
  const res = await fetch(
    `${API_BASE}/token?grant_type=client_credential&appid=${appId}&secret=${appSecret}`
  )
  const data = (await res.json()) as WeChatResponse & { access_token?: string }
  if (!data.access_token) {
    throw new Error(`获取 access_token 失败：${explain(data)}`)
  }
  return data.access_token
}

async function callApi(
  token: string,
  name: string,
  body?: unknown
): Promise<WeChatResponse> {
  const res = await fetch(`${API_BASE}/${name}?access_token=${token}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  // 这里刻意不用 res.ok 判断：微信的失败也是 200 + errcode
  return (await res.json()) as WeChatResponse
}

async function main(): Promise<void> {
  const command = process.argv[2] ?? "--help"

  // 动态 import：让上面的 loadEnvFile() 先跑完，`SITE_URL` 才是对的。
  const { buildOAMenu, validateOAMenu } = await import("../src/lib/wechat-oa-menu")
  const menu: OAMenu = buildOAMenu()

  if (command === "--help" || command === "-h") {
    console.log(
      [
        "用法：npx tsx scripts/wechat-oa-menu.ts <命令>",
        "  --get     回读线上菜单",
        "  --print   打印将要推送的菜单 JSON",
        "  --push    校验并推送菜单",
        "  --delete  删除 API 菜单（后台手工配置的菜单不受影响）",
      ].join("\n")
    )
    return
  }

  if (command === "--print") {
    console.log(JSON.stringify(menu, null, 2))
    return
  }

  const errors = validateOAMenu(menu)
  if (errors.length > 0) {
    throw new Error(`菜单自检未通过：\n- ${errors.join("\n- ")}`)
  }

  loadEnvFile()
  const { appId, appSecret } = requireCredentials()
  const token = await getAccessToken(appId, appSecret)

  if (command === "--get") {
    const apiMenu = await callApi(token, "menu/get")
    console.log("[API 菜单] menu/get:", explain(apiMenu))
    if (!apiMenu.errcode) console.log(JSON.stringify(apiMenu, null, 2))

    const selfMenu = await callApi(token, "get_current_selfmenu_info")
    console.log("[生效菜单] get_current_selfmenu_info:", explain(selfMenu))
    if (!selfMenu.errcode) console.log(JSON.stringify(selfMenu, null, 2))
    return
  }

  if (command === "--push") {
    console.log("准备推送：", JSON.stringify(menu))
    const result = await callApi(token, "menu/create", menu)
    console.log("推送结果：", explain(result))
    if (result.errcode) process.exitCode = 1
    return
  }

  if (command === "--delete") {
    const result = await callApi(token, "menu/delete")
    console.log("删除结果：", explain(result))
    if (result.errcode) process.exitCode = 1
    return
  }

  throw new Error(`未知命令：${command}（--help 看用法）`)
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exitCode = 1
})
