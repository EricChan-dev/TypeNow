/**
 * visitor id 的纯逻辑单测。
 *
 * 这个模块的作用只有一个：把匿名事件串成"人"。判定一旦放松，报表上的
 * 独立访客数就会被人为灌大 —— 而且**不会有任何报错**，只是数字变得不可信。
 */
import { describe, it, expect } from "vitest"
import {
  VISITOR_COOKIE,
  VISITOR_MAX_AGE_DAYS,
  VISITOR_ID_MAX_LENGTH,
  SHARED_COOKIE_APEX,
  newVisitorId,
  isVisitorId,
  parseVisitorId,
  visitorCookieDomain,
  needsHostOnlyCleanup,
} from "@/lib/visitor"

describe("visitor id 常量", () => {
  it("cookie 名带 typ_ 前缀", () => {
    expect(VISITOR_COOKIE).toBe("typ_vid")
  })

  it("有效期比归因窗口长（visitor 是长期身份，不是归因窗口）", () => {
    expect(VISITOR_MAX_AGE_DAYS).toBe(365)
    expect(VISITOR_MAX_AGE_DAYS).toBeGreaterThan(90)
  })

  it("UUID 长度不超过列宽，否则 INSERT 会被 MySQL 截断/报错", () => {
    expect(36).toBeLessThanOrEqual(VISITOR_ID_MAX_LENGTH)
  })
})

describe("newVisitorId", () => {
  it("生成的就是合规的 visitor id", () => {
    expect(isVisitorId(newVisitorId())).toBe(true)
  })

  it("每次生成都不同", () => {
    expect(newVisitorId()).not.toBe(newVisitorId())
  })
})

describe("isVisitorId", () => {
  it("接受 crypto.randomUUID 的输出", () => {
    expect(isVisitorId("3f2504e0-4f89-41d3-9a0c-0305e82c3301")).toBe(true)
    expect(isVisitorId("3F2504E0-4F89-41D3-9A0C-0305E82C3301")).toBe(true)
  })

  it("拒绝非字符串", () => {
    for (const v of [null, undefined, 42, {}, [], true]) {
      expect(isVisitorId(v)).toBe(false)
    }
  })

  it("拒绝长度不对的字符串", () => {
    expect(isVisitorId("3f2504e0-4f89-41d3-9a0c-0305e82c330")).toBe(false)
    expect(isVisitorId("3f2504e0-4f89-41d3-9a0c-0305e82c33011")).toBe(false)
    expect(isVisitorId("")).toBe(false)
  })

  it("拒绝非 UUID 形状的输入（防止随手往 visitor_id 里灌垃圾）", () => {
    expect(isVisitorId("hello")).toBe(false)
    expect(isVisitorId("1")).toBe(false)
    // 少一位、位置不对的分隔符、非 hex 字符
    expect(isVisitorId("3f2504e04f8941d39a0c0305e82c3301")).toBe(false)
    expect(isVisitorId("3f2504e0_4f89_41d3_9a0c_0305e82c3301")).toBe(false)
    expect(isVisitorId("zzzzzzzz-4f89-41d3-9a0c-0305e82c3301")).toBe(false)
  })

  it("拒绝超长字符串（不靠 slice 兜底，直接判不合格）", () => {
    expect(isVisitorId("a".repeat(500))).toBe(false)
  })
})

describe("parseVisitorId", () => {
  it("合规值原样返回", () => {
    const id = newVisitorId()
    expect(parseVisitorId(id)).toBe(id)
  })

  it("缺失或非法一律返回 null，让调用方决定重新生成还是不带", () => {
    expect(parseVisitorId(undefined)).toBeNull()
    expect(parseVisitorId(null)).toBeNull()
    expect(parseVisitorId("")).toBeNull()
    expect(parseVisitorId("garbage")).toBeNull()
  })

  it("带 % 转义痕迹的值不被接受（handler 不做 decode，避免多一条抛错路径）", () => {
    expect(parseVisitorId("%zz")).toBeNull()
    expect(parseVisitorId("3f2504e0-4f89-41d3-9a0c-0305e82c3301%20")).toBeNull()
  })
})

/**
 * cookie 该挂哪个 Domain —— 2026-10-29 复盘的核心修复。
 *
 * 症状：同一个 admin 账号 7 天里对应 **85 个 visitor_id**。
 * 根因：nginx 的 `server_name miaoxueshe.cn www.miaoxueshe.cn;` 让两个 host
 * 服务同一份应用，而 typ_vid 是 host-only，浏览器对 apex 与 www 各存一份 ——
 * 同一个人从 www 进、再从 apex 进，就是两个"独立访客"。
 *
 * 所以这里盯两件事：本站域必须挂到父域 **且两种写法返回同一个值**
 * （否则等于没修），非本站域必须返回 null（绝不在别人的域上撒 cookie）。
 */
describe("visitorCookieDomain", () => {
  it("apex 与 www 返回同一个父域（否则两个 host 仍是两份 cookie）", () => {
    expect(visitorCookieDomain("miaoxueshe.cn")).toBe(SHARED_COOKIE_APEX)
    expect(visitorCookieDomain("www.miaoxueshe.cn")).toBe(SHARED_COOKIE_APEX)
    expect(visitorCookieDomain("www.miaoxueshe.cn")).toBe(visitorCookieDomain("miaoxueshe.cn"))
  })

  it("其它子域也共用（未来加 m. / app. 不必再改这里）", () => {
    expect(visitorCookieDomain("m.miaoxueshe.cn")).toBe(SHARED_COOKIE_APEX)
    expect(visitorCookieDomain("staging.miaoxueshe.cn")).toBe(SHARED_COOKIE_APEX)
  })

  it("本机 / 内网不设 Domain（设了也没意义，localhost 挂不了父域）", () => {
    expect(visitorCookieDomain("localhost")).toBeNull()
    expect(visitorCookieDomain("127.0.0.1")).toBeNull()
    expect(visitorCookieDomain("192.168.1.10")).toBeNull()
  })

  it("别人的域一律 null —— 绝不在他人站点的父域上撒 cookie", () => {
    expect(visitorCookieDomain("evil.com")).toBeNull()
    expect(visitorCookieDomain("other-brand.com")).toBeNull()
    // 后缀伪装：必须按 `.miaoxueshe.cn` 判，不能用 includes/startsWith
    expect(visitorCookieDomain("miaoxueshe.cn.evil.com")).toBeNull()
    expect(visitorCookieDomain("notmiaoxueshe.cn")).toBeNull()
    expect(visitorCookieDomain("evilmiaoxueshe.cn")).toBeNull()
  })

  it("大小写与首尾空白归一（location.hostname 理论上已是小写，但不该依赖这点）", () => {
    expect(visitorCookieDomain("WWW.MiaoXueShe.CN")).toBe(SHARED_COOKIE_APEX)
    expect(visitorCookieDomain("  miaoxueshe.cn  ")).toBe(SHARED_COOKIE_APEX)
  })

  it("空值返回 null（拿不到 host 时保持 host-only，不抛错）", () => {
    expect(visitorCookieDomain("")).toBeNull()
    expect(visitorCookieDomain("   ")).toBeNull()
  })
})

/**
 * 迁移期的删除判断 —— 这里错一步的后果比"没修"更糟。
 *
 * 背景：父域 cookie 只在**新建**时写。10-29 之前已经拿过 cookie 的人，浏览器里
 * 存的是 host-only 那份，不重写的话这次修复对他们最长还要一年才生效。
 * 所以现在每次进站都会把同名的值重写一遍（值不变，只是补上 Domain），
 * 并在**子域**上顺手删掉旧的 host-only 那份。
 *
 * 关键在于「只在子域删」：
 *   · www.miaoxueshe.cn 上，host-only 的 domain 是 www.miaoxueshe.cn，与父域
 *     miaoxueshe.cn 是两个 key，两份能并存，必须删旧的；
 *   · miaoxueshe.cn 上，host-only 的 domain 就是 miaoxueshe.cn，与 Domain=miaoxueshe.cn
 *     是**同一个 key** —— 再"删一次 host-only"会把刚写好的那份删掉，
 *     用户下次进来变成新访客。这个错误在报表上表现为"独立访客数暴涨"，
 *     而且看起来像功能有效（终于每人不重复了），极难发现是删错了。
 */
describe("needsHostOnlyCleanup", () => {
  it("apex 上绝不清理（会把刚写好的父域 cookie 删掉）", () => {
    expect(needsHostOnlyCleanup("miaoxueshe.cn")).toBe(false)
  })

  it("子域上要清理（旧的 host-only 那份与父域并存，读哪份不确定）", () => {
    expect(needsHostOnlyCleanup("www.miaoxueshe.cn")).toBe(true)
    expect(needsHostOnlyCleanup("m.miaoxueshe.cn")).toBe(true)
    expect(needsHostOnlyCleanup("WWW.MiaoXueShe.CN")).toBe(true)
  })

  it("非本站域不清理（那些地方本来就不设 Domain，没有迁移问题）", () => {
    expect(needsHostOnlyCleanup("localhost")).toBe(false)
    expect(needsHostOnlyCleanup("127.0.0.1")).toBe(false)
    expect(needsHostOnlyCleanup("evil.com")).toBe(false)
    expect(needsHostOnlyCleanup("miaoxueshe.cn.evil.com")).toBe(false)
  })

  it("空值不清理（拿不到 host 时什么都不做最安全）", () => {
    expect(needsHostOnlyCleanup("")).toBe(false)
    expect(needsHostOnlyCleanup("   ")).toBe(false)
  })

  it("与 visitorCookieDomain 互补：要么写父域，要么两者都不做", () => {
    // 不变量：会被清理的地方，一定也是要挂父域的地方。
    // 若哪天有人改了其中一个，这条会先红
    for (const h of ["miaoxueshe.cn", "www.miaoxueshe.cn", "m.miaoxueshe.cn", "localhost", "evil.com"]) {
      if (needsHostOnlyCleanup(h)) expect(visitorCookieDomain(h)).toBe(SHARED_COOKIE_APEX)
    }
  })
})
