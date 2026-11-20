/**
 * 公众号菜单与自动回复的纯逻辑单测。
 *
 * 这两块以前完全没有测试，而它们的失败方式都很「安静」：
 * 菜单 key 和事件路由对不上 → 点菜单毫无反应；关键词匹配写成 includes →
 * 用户发「不想退订」被误判成退订。所以这里重点守：
 *   1. 菜单自检能挡住微信的长度/类型/重复问题（推到线上才发现就晚了）；
 *   2. 关键词只做精确匹配，且不吞掉退订/订阅指令；
 *   3. 欢迎语保持对标产品的三段结构（品牌改名时这里会先炸）。
 */
import { describe, expect, it } from "vitest"
import {
  OA_MENU_KEYS,
  buildOAMenu,
  validateOAMenu,
  type OAMenu,
} from "@/lib/wechat-oa-menu"
import {
  buildClickReply,
  buildContactReply,
  buildKeywordReply,
  buildOptInReply,
  buildOptOutReply,
  buildPartnerReply,
  buildSceneNewUserReply,
  buildSceneReturningReply,
  buildWelcomeReply,
  normalizeOACommand,
} from "@/lib/wechat-oa-reply"

describe("公众号自定义菜单", () => {
  it("三项菜单与对标产品结构一致，链接都指向 https", () => {
    const menu = buildOAMenu()
    expect(menu.button.map((b) => b.name)).toEqual([
      "官网登录",
      "我要合伙",
      "联系客服",
    ])
    expect(menu.button[0]).toMatchObject({
      type: "view",
      url: "https://miaoxueshe.cn/login",
    })
    expect(menu.button[1]).toMatchObject({
      type: "click",
      key: OA_MENU_KEYS.PARTNER,
    })
    expect(menu.button[2]).toMatchObject({
      type: "click",
      key: OA_MENU_KEYS.CONTACT,
    })
    expect(validateOAMenu(menu)).toEqual([])
  })

  it("标题超过 16 字节（6 个汉字）会被拦下", () => {
    const menu: OAMenu = {
      button: [{ type: "view", name: "官网登录入口", url: "https://miaoxueshe.cn" }],
    }
    expect(validateOAMenu(menu).join()).toContain("16 字节")
  })

  it("view 必须 https，click 必须有 key", () => {
    const menu: OAMenu = {
      button: [
        { type: "view", name: "官网", url: "http://miaoxueshe.cn" },
        { type: "click", name: "客服" },
      ],
    }
    const errors = validateOAMenu(menu).join()
    expect(errors).toContain("https")
    expect(errors).toContain("key")
  })

  it("重复 key / 重复标题 / 超过 3 项都会被拦下", () => {
    const menu: OAMenu = {
      button: [
        { type: "click", name: "客服", key: "SAME" },
        { type: "click", name: "客服", key: "SAME" },
        { type: "click", name: "再一个", key: "OTHER" },
        { type: "click", name: "第四个", key: "X" },
      ],
    }
    const errors = validateOAMenu(menu).join()
    expect(errors).toContain("1–3")
    expect(errors).toContain("重复")
  })
})

describe("扫码登录回执", () => {
  // 这两条以前完全没测。它们的失败方式是「安静」的：文案照发，只是末尾
  // 少一个链接 —— 用户收到一条叫他去学习的消息却无处可点，而日志里一切正常。
  it("新用户回执必须带可点链接，且直达 /home 而不是再绕一次 /login", () => {
    const text = buildSceneNewUserReply("小明")
    expect(text).toContain('<a href="https://miaoxueshe.cn/home">点这里开始学习</a>')
    expect(text).not.toContain("https://miaoxueshe.cn/login")
    // 扫码登录那步已在浏览器建好会话，绕 /login 只会多一次跳转
  })

  it("新用户回执保留三段定位（品牌/课程/碎片时间）与品牌锁定标", () => {
    const text = buildSceneNewUserReply("小明")
    expect(text).toContain("小明")
    expect(text).toContain("喵学未来 · TypeNow")
    expect(text).toContain("AI 驱动中译英打字练习")
    expect(text).toContain("丰富课程 + 智能复习")
    expect(text).toContain("碎片时间，轻松提升")
  })

  it("老用户回执也必须带链接（原来整条消息一个链接都没有）", () => {
    const text = buildSceneReturningReply("小红")
    expect(text).toContain("欢迎回来，小红")
    expect(text).toContain('<a href="https://miaoxueshe.cn/home">点这里进入喵学未来</a>')
  })

  it("姓名缺失时由调用方兜底，文案本身不做二次兜底（避免出现「欢迎， undefined」）", () => {
    // 调用方固定传 name || "同学"，这里只保证传入什么就原样出现
    expect(buildSceneNewUserReply("同学")).toContain("同学")
  })
})

describe("关注欢迎语", () => {
  it("保持「感谢关注 → 说明 → 点这里开始学习」的三段结构", () => {
    const text = buildWelcomeReply()
    expect(text.startsWith("👋 感谢关注！")).toBe(true)
    expect(text).toContain("这是你的学习配套公众号")
    expect(text).toContain("可接收学习提醒")
    expect(text).toContain('<a href="https://miaoxueshe.cn/login">点这里开始学习</a>')
    // 三段之间各留一个空行，手机窄屏上才不会被挤成一坨
    expect(text.split("\n").filter((line) => line === "").length).toBe(2)
  })
})

describe("菜单点击回复", () => {
  it("我要合伙 → 合伙人说明 + 登录后回跳合伙人页", () => {
    const text = buildClickReply(OA_MENU_KEYS.PARTNER)
    expect(text).toBe(buildPartnerReply())
    expect(text).toContain("佣金")
    expect(text).toContain("login?next=/home/partner")
  })

  it("联系客服 → 让用户直接在本公众号留言", () => {
    const text = buildClickReply(OA_MENU_KEYS.CONTACT)
    expect(text).toBe(buildContactReply())
    expect(text).toContain("在本公众号发消息")
  })

  it("未知 key 返回 null（菜单没推成功时不能胡回复）", () => {
    expect(buildClickReply("LEGACY_KEY")).toBeNull()
  })
})

describe("文本关键词回复", () => {
  it("只做精确匹配：客服 / 合伙 / 学习", () => {
    expect(buildKeywordReply("客服")).toBe(buildContactReply())
    expect(buildKeywordReply("  合伙。")).toBe(buildPartnerReply())
    expect(buildKeywordReply("学习")).toContain("开始学习")
  })

  it("包含关键词不算命中（避免把「怎么退订」当成客服咨询）", () => {
    expect(buildKeywordReply("我要客服")).toBeNull()
    expect(buildKeywordReply("不想学习")).toBeNull()
    expect(buildKeywordReply("随便聊聊")).toBeNull()
    expect(buildKeywordReply("")).toBeNull()
  })

  it("退订 / 订阅不在关键词表里（状态变更由事件路由处理）", () => {
    expect(buildKeywordReply("退订")).toBeNull()
    expect(buildKeywordReply("订阅")).toBeNull()
  })

  it("归一化只去掉空白与首尾标点", () => {
    expect(normalizeOACommand(" 退订 ")).toBe("退订")
    expect(normalizeOACommand("，客服！")).toBe("客服")
    expect(normalizeOACommand("退 订")).toBe("退订")
  })
})

describe("服务通知开关回执", () => {
  it("回执要给出可执行的自助入口（政策里承诺过）", () => {
    expect(buildOptOutReply()).toContain("设置 → 消息通知")
    expect(buildOptOutReply()).toContain("回复「订阅」")
    expect(buildOptInReply()).toContain("设置 → 消息通知")
    expect(buildOptInReply()).toContain("回复「退订」")
  })
})
