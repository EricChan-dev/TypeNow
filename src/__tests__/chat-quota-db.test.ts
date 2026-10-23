/**
 * 小咪每日额度的持久化口径。
 *
 * 背景 bug：聊满 20 次后刷新页面，剩余次数又显示 20。原因是额度记在
 * lib/rate-limit 的内存 Map 里，route chunk 之间不共享、部署即清零。
 * 现在改为数 `ai_chat_logs` 当天成功且 used_free_quota=1 的行。
 */
import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

const root = process.cwd()
const read = (p: string) => readFileSync(resolve(root, p), "utf8")
const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")

const quota = stripComments(read("src/lib/chat-quota.ts"))
const chat = stripComments(read("src/app/api/chat/route.ts"))
const me = stripComments(read("src/app/api/auth/me/route.ts"))

describe("额度来源：数据库，而不是内存桶", () => {
  it("只数当天、成功、走了免费额度的对话", () => {
    expect(quota).toContain("aiChatLogs")
    expect(quota).toContain("eq(aiChatLogs.usedFreeQuota, 1)")
    expect(quota).toContain('eq(aiChatLogs.status, "ok")')
    expect(quota).toContain("DATE(")
    expect(quota).toContain("toShanghaiDateStr()")
  })

  it("chat 与 me 两个接口读同一份 quota", () => {
    expect(chat).toContain("getUsedFreeChatsToday(userId)")
    expect(chat).toContain("getChatQuota(userId, dailyFreeQuota)")
    expect(me).toContain("getChatQuota(user.id, chatLimit)")
    expect(chat).not.toContain("peekRateLimit")
    expect(me).not.toContain("peekRateLimit")
  })

  it("额度用尽时剩余是 0，不会出现负数", () => {
    expect(quota).toContain("Math.max(0, limit - used)")
    expect(chat).toContain("Math.max(0, dailyFreeQuota - usedToday)")
  })
})
