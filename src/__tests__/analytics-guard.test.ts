/**
 * 内部流量判定（src/lib/analytics-guard.ts）。
 *
 * 这个模块的核心风险是**误判**：把真实用户当成内部机器，事件就静默消失 ——
 * 而"数据变少"在报表上看起来永远像"用户变少了"，不会有人怀疑到过滤规则头上。
 * 所以这里两侧都钉：该拦的必须拦住，真实域名必须原样放行。
 */
import { describe, it, expect } from "vitest"
import {
  DEV_TRACK_FLAG,
  hostnameOf,
  isInternalHostname,
  shouldSkipTracking,
} from "@/lib/analytics-guard"

describe("isInternalHostname", () => {
  it("本机回环地址全部拦下", () => {
    for (const h of ["localhost", "127.0.0.1", "0.0.0.0", "[::1]", "::1", "LOCALHOST"]) {
      expect(isInternalHostname(h), `${h} 应判为内部`).toBe(true)
    }
  })

  it("私有网段与 mDNS 拦下", () => {
    for (const h of [
      "192.168.1.20",
      "10.0.0.5",
      "169.254.3.4",
      "172.16.0.1",
      "172.20.1.1",
      "172.31.255.254",
      "macbook.local",
    ]) {
      expect(isInternalHostname(h), `${h} 应判为内部`).toBe(true)
    }
  })

  it("172 段只看 16–31：172.32 与 172.15 是公网地址，不能拦", () => {
    expect(isInternalHostname("172.15.0.1")).toBe(false)
    expect(isInternalHostname("172.32.0.1")).toBe(false)
  })

  it("dev 子域拦下，正式域名与其他子域不拦", () => {
    expect(isInternalHostname("dev.typenow.cn")).toBe(true)
    expect(isInternalHostname("typenow.cn")).toBe(false)
    expect(isInternalHostname("www.typenow.cn")).toBe(false)
  })

  it("空值不拦（拿不到 host 时宁可放行，别把全站埋点关掉）", () => {
    expect(isInternalHostname("")).toBe(false)
    expect(isInternalHostname("   ")).toBe(false)
  })

  it("形似的域名不误伤", () => {
    expect(isInternalHostname("localhost.typenow.cn")).toBe(false)
    expect(isInternalHostname("notlocalhost")).toBe(false)
    expect(isInternalHostname("typenow.cn.evil.com")).toBe(false)
    // 只有 .local 后缀才算 mDNS，不能把 xlocal 也算进去
    expect(isInternalHostname("xlocal")).toBe(false)
  })
})

describe("shouldSkipTracking", () => {
  it("内部 host 默认被拦", () => {
    expect(shouldSkipTracking("localhost", false)).toBe(true)
  })

  it("显式打开开关后放行（本地要联调埋点时用）", () => {
    expect(shouldSkipTracking("localhost", true)).toBe(false)
  })

  it("正式域名无论开关都放行", () => {
    expect(shouldSkipTracking("typenow.cn", false)).toBe(false)
    expect(shouldSkipTracking("typenow.cn", true)).toBe(false)
  })

  it("开关的键名是文档里写的那个（改名字会让本地调试静默失效）", () => {
    expect(DEV_TRACK_FLAG).toBe("typ_track_dev")
  })
})

describe("hostnameOf", () => {
  it("带协议时取出 hostname", () => {
    expect(hostnameOf("https://typenow.cn")).toBe("typenow.cn")
    expect(hostnameOf("https://typenow.cn:443/home")).toBe("typenow.cn")
    expect(hostnameOf("http://localhost:3000")).toBe("localhost")
  })

  it("不带协议时去掉端口", () => {
    expect(hostnameOf("typenow.cn:8080")).toBe("typenow.cn")
    expect(hostnameOf("localhost:3000")).toBe("localhost")
    expect(hostnameOf("typenow.cn")).toBe("typenow.cn")
  })

  it("IPv6 的方括号保留", () => {
    expect(hostnameOf("[::1]:3000")).toBe("[::1]")
    expect(hostnameOf("http://[::1]:3000/x")).toBe("[::1]")
  })

  it("去掉 userinfo（否则 user@host 会被当成 host）", () => {
    expect(hostnameOf("user:pw@typenow.cn:3000")).toBe("typenow.cn")
    expect(hostnameOf("https://user@typenow.cn")).toBe("typenow.cn")
  })

  it("解析失败或空值返回空串（调用方按不拦处理）", () => {
    expect(hostnameOf(null)).toBe("")
    expect(hostnameOf(undefined)).toBe("")
    expect(hostnameOf("")).toBe("")
  })

  it("大小写归一", () => {
    expect(hostnameOf("TypeNow.CN")).toBe("typenow.cn")
    expect(hostnameOf("HTTPS://TypeNow.CN")).toBe("typenow.cn")
  })
})
