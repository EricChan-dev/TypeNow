import { describe, expect, it } from "vitest"
import { validateAlipayBind } from "@/lib/alipay-bind"

/**
 * 收款支付宝绑定的入参校验。
 *
 * 这组用例锁的是一次真实的生产 400：账号正则里排除了 `@`，导致
 * 「用邮箱绑定」这条界面上明写支持的路径必然失败。凡是「输入框告诉用户
 * 可以填 X，后端却拒绝 X」的错，都该在这里留一条用例。
 */

describe("validateAlipayBind — 账号", () => {
  it("邮箱账号必须通过（生产 400 的根因）", () => {
    const r = validateAlipayBind("name@example.com", "张三")
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.account).toBe("name@example.com")
  })

  it("手机号通过", () => {
    expect(validateAlipayBind("13800138000", "张三").ok).toBe(true)
  })

  it("支付宝登录名（带点/下划线/加号）通过", () => {
    expect(validateAlipayBind("abc.def_1", "李四").ok).toBe(true)
    expect(validateAlipayBind("a+b@qq.com", "李四").ok).toBe(true)
  })

  it("前后空格被裁掉，不算非法", () => {
    const r = validateAlipayBind("  name@example.com  ", "  张三  ")
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.account).toBe("name@example.com")
      expect(r.realName).toBe("张三")
    }
  })

  it("中间带空格拒绝，且报错指向 account", () => {
    const r = validateAlipayBind("name @example.com", "张三")
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.field).toBe("account")
  })

  it("太短、太长、纯符号都拒绝", () => {
    expect(validateAlipayBind("ab", "张三").ok).toBe(false)
    expect(validateAlipayBind("a".repeat(101), "张三").ok).toBe(false)
    expect(validateAlipayBind("***", "张三").ok).toBe(false)
    expect(validateAlipayBind("", "张三").ok).toBe(false)
  })
})

describe("validateAlipayBind — 实名", () => {
  it("中文姓名通过", () => {
    expect(validateAlipayBind("13800138000", "张三").ok).toBe(true)
    expect(validateAlipayBind("13800138000", "欧阳修文").ok).toBe(true)
  })

  it("少数民族间隔号、英文名通过", () => {
    expect(validateAlipayBind("13800138000", "阿依古丽·买买提").ok).toBe(true)
    expect(validateAlipayBind("13800138000", "John Smith").ok).toBe(true)
    expect(validateAlipayBind("13800138000", "李·小龙").ok).toBe(true)
  })

  it("单字、超长、带数字或符号的姓名拒绝，且报错指向 realName", () => {
    const single = validateAlipayBind("13800138000", "张")
    expect(single.ok).toBe(false)
    if (!single.ok) expect(single.field).toBe("realName")

    expect(validateAlipayBind("13800138000", "张".repeat(41)).ok).toBe(false)
    expect(validateAlipayBind("13800138000", "张三123").ok).toBe(false)
    expect(validateAlipayBind("13800138000", "张三@").ok).toBe(false)
    expect(validateAlipayBind("13800138000", "").ok).toBe(false)
  })
})
