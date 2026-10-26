/**
 * 扫码登录二维码的时效。
 *
 * 背景（2026-10-26 生产复盘）：二维码只有 **30 秒** 有效，而前端在
 * `expiresIn + 2` 秒就停轮询并盖上「已过期」遮罩。真实用户是"掏出手机 →
 * 打开微信 → 扫一扫 → 在关注页点关注"，30 秒根本不够：扫到的是一张已经
 * 作废的码，公众号侧不会推送任何事件，页面上什么都不会发生 ——
 * 用户看到的就是「扫完码没登录」。
 *
 * 历史上 44 个扫码建号用户里只有 22 个跑完浏览器侧握手，这里要守的就是
 * **二维码有效期与内存 scene 存活时间必须同源且覆盖扫码动作**：
 * 两处不一致（例如码 5 分钟、scene 2 分钟）会让"扫得慢的人"永远登录不了，
 * 而且日志里看不出任何异常。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { OA_QR_EXPIRE_SECONDS, OA_SCENE_TTL_MS } from "@/lib/oa-qr"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

describe("扫码登录二维码时效", () => {
  it("有效期放宽到 5 分钟（30 秒会让「看一眼再扫」的用户全部扫到过期码）", () => {
    expect(OA_QR_EXPIRE_SECONDS).toBe(300)
  })

  it("内存 scene 存活时间必须覆盖二维码有效期 + 扫码后的网络/操作延迟", () => {
    expect(OA_SCENE_TTL_MS).toBeGreaterThan(OA_QR_EXPIRE_SECONDS * 1000)
  })

  it("取码路由用同一常量，不再写死 30", () => {
    const src = read("src/app/api/auth/wechat/oa-qrcode/route.ts")
    expect(src).toContain("OA_QR_EXPIRE_SECONDS")
    expect(src).not.toMatch(/createOAQrCode\(scene,\s*30\)/)
  })

  it("scene/poller 的 TTL 与常量同源，不再有独立的 2 分钟硬编码", () => {
    const src = read("src/lib/wechat.ts")
    expect(src).toContain("OA_SCENE_TTL_MS")
    expect(src).not.toContain("const SCENE_TTL_MS = 120_000")
  })
})
