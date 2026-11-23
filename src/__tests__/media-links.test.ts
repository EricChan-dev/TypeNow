/**
 * 素材库（外链登记）的规则测试。
 *
 * 重点不是「能不能存」，而是**存进去的东西不能被当成代码执行**：
 * `javascript:` 链接写进 `<img src>` / `<a href>` 就是存储型 XSS；
 * `data:` 没有长度约束，等于往 varchar(1024) 里塞二进制垃圾。
 * 这几条一旦被"顺手放宽"，后台就成了一个可被任何管理员（或被盗管理员）
 * 往全站注入脚本的入口，所以用单测钉死。
 *
 * 另外守住"只存链接、不落文件"这个前提：素材库不能悄悄变回上传。
 */

import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import {
  MEDIA_NOTE_MAX,
  MEDIA_TITLE_MAX,
  MEDIA_URL_MAX,
  normalizeMediaText,
  normalizeMediaUrl,
  validateMediaLinkInput,
} from "@/lib/media-links"

describe("素材外链 · 地址校验", () => {
  it("放行 http / https，并去掉首尾空白", () => {
    expect(normalizeMediaUrl("https://cdn.example.com/a.png")).toBe("https://cdn.example.com/a.png")
    expect(normalizeMediaUrl("  http://example.com/v.mp4 ")).toBe("http://example.com/v.mp4")
  })

  it("拦住可执行的伪协议", () => {
    // 这三种是真正会造成后果的：XSS、二进制垃圾、无意义的本地路径
    expect(normalizeMediaUrl("javascript:alert(1)")).toBeNull()
    expect(normalizeMediaUrl("data:image/png;base64,AAAA")).toBeNull()
    expect(normalizeMediaUrl("file:///etc/passwd")).toBeNull()
    expect(normalizeMediaUrl("ftp://example.com/a.png")).toBeNull()
  })

  it("拦住空值、非字符串、超长与畸形地址", () => {
    expect(normalizeMediaUrl("")).toBeNull()
    expect(normalizeMediaUrl("   ")).toBeNull()
    expect(normalizeMediaUrl(null)).toBeNull()
    expect(normalizeMediaUrl(123)).toBeNull()
    expect(normalizeMediaUrl("http://")).toBeNull()
    expect(normalizeMediaUrl(`https://a.com/${"x".repeat(MEDIA_URL_MAX)}`)).toBeNull()
    // 中间带空白：浏览器会裁掉，但复制出去的链接打不开
    expect(normalizeMediaUrl("https://a.com/a b.png")).toBeNull()
  })
})

describe("素材外链 · 文本字段", () => {
  it("去掉首尾空白并限制长度", () => {
    expect(normalizeMediaText("  首页 Banner  ", MEDIA_TITLE_MAX)).toBe("首页 Banner")
    expect(normalizeMediaText("", MEDIA_TITLE_MAX)).toBeNull()
    expect(normalizeMediaText("x".repeat(MEDIA_TITLE_MAX + 1), MEDIA_TITLE_MAX)).toBeNull()
    expect(normalizeMediaText("x".repeat(MEDIA_TITLE_MAX), MEDIA_TITLE_MAX)).not.toBeNull()
  })
})

describe("素材外链 · 新建入参", () => {
  const valid = {
    kind: "image",
    url: "https://cdn.example.com/banner.png",
    title: "首页 Banner",
    note: "2026-11 活动用",
    sortOrder: 0,
  }

  it("完整且合法的入参通过", () => {
    const result = validateMediaLinkInput(valid)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value).toMatchObject({
        kind: "image",
        url: valid.url,
        title: valid.title,
        note: valid.note,
        sortOrder: 0,
      })
    }
  })

  it("备注可以留空", () => {
    const result = validateMediaLinkInput({ ...valid, note: "" })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.note).toBeNull()
  })

  it("类型、地址、名称缺失或非法时逐条拒绝", () => {
    expect(validateMediaLinkInput({ ...valid, kind: "audio" }).ok).toBe(false)
    expect(validateMediaLinkInput({ ...valid, url: "javascript:alert(1)" }).ok).toBe(false)
    expect(validateMediaLinkInput({ ...valid, title: "   " }).ok).toBe(false)
    expect(validateMediaLinkInput({ ...valid, note: "x".repeat(MEDIA_NOTE_MAX + 1) }).ok).toBe(false)
    expect(validateMediaLinkInput({ ...valid, sortOrder: 1.5 }).ok).toBe(false)
    expect(validateMediaLinkInput({ ...valid, sortOrder: 10000 }).ok).toBe(false)
    expect(validateMediaLinkInput(null).ok).toBe(false)
    expect(validateMediaLinkInput("nope").ok).toBe(false)
  })

  it("PATCH 模式允许只传一个字段", () => {
    expect(validateMediaLinkInput({ title: "只改名字" }, true).ok).toBe(true)
    expect(validateMediaLinkInput({ url: "not-a-url" }, true).ok).toBe(false)
  })
})

describe("素材库 · 实现约束（源码断言）", () => {
  const root = process.cwd()
  const read = (p: string) => readFileSync(join(root, p), "utf8")

  it("列表与删除都只看未软删的行", () => {
    const listRoute = read("src/app/api/admin/media-links/route.ts")
    const itemRoute = read("src/app/api/admin/media-links/[id]/route.ts")
    expect(listRoute).toContain("isNull(mediaLinks.deletedAt)")
    // 删除必须是软删：物理删除会让"谁什么时候加的"无从追溯
    expect(itemRoute).toContain("deletedAt: new Date()")
    expect(itemRoute).not.toContain(".delete(mediaLinks)")
  })

  it("接口依赖统一校验，不各自写一套", () => {
    expect(read("src/app/api/admin/media-links/route.ts")).toContain("validateMediaLinkInput")
    expect(read("src/app/api/admin/media-links/[id]/route.ts")).toContain("validateMediaLinkInput")
  })

  it("后台页面只登记链接，不做文件上传", () => {
    const page = read("src/app/admin/media/page.tsx")
    expect(page).toContain("/api/admin/media-links")
    // 一旦出现 FormData / 上传组件，就说明"只存外链"的前提被改掉了
    expect(page).not.toContain("FormData")
    expect(page).not.toContain("Upload")
  })
})
