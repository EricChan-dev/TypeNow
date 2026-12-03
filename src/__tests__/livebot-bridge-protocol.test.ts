import fs from "node:fs"
import path from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { createRadarSession } from "@/lib/livebot/lead-radar"
import {
  EXTENSION_DOWNLOAD_PATH,
  EXT_SOURCE,
  WEB_SOURCE,
  acquireScreenWakeLock,
  loadLivebotPrefs,
  loadRadarHistory,
  postToExtension,
  saveLivebotPrefs,
  saveRadarSessionToHistory,
  subscribeExtensionMessages,
} from "@/lib/livebot/bridge-protocol"

interface MockWindowEnv {
  store: Map<string, string>
  listeners: Set<(event: MessageEvent) => void>
  postMessage: ReturnType<typeof vi.fn>
  dispatchMessage: (event: Partial<MessageEvent>) => void
}

function installMockWindow(origin = "https://typenow.cn"): MockWindowEnv {
  const store = new Map<string, string>()
  const listeners = new Set<(event: MessageEvent) => void>()
  const postMessage = vi.fn()

  const mockWindow = {
    location: { origin },
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, String(val))
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
      clear: () => {
        store.clear()
      },
    },
    postMessage,
    addEventListener: (type: string, fn: (event: MessageEvent) => void) => {
      if (type === "message") listeners.add(fn)
    },
    removeEventListener: (type: string, fn: (event: MessageEvent) => void) => {
      if (type === "message") listeners.delete(fn)
    },
  }

  Object.defineProperty(globalThis, "window", {
    value: mockWindow,
    configurable: true,
    writable: true,
  })

  return {
    store,
    listeners,
    postMessage,
    dispatchMessage: (partial) => {
      const ev = {
        source: mockWindow as unknown as MessageEventSource,
        origin,
        data: undefined,
        ...partial,
      } as MessageEvent
      for (const fn of Array.from(listeners)) {
        fn(ev)
      }
    },
  }
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, "window")
  vi.restoreAllMocks()
})

describe("bridge-protocol", () => {
  it("离线安装包静态产物存在于 public/downloads/miaoxueshe-livebot-bridge.zip 且体积合规", () => {
    expect(EXTENSION_DOWNLOAD_PATH).toBe("/downloads/miaoxueshe-livebot-bridge.zip")
    const zipAbsPath = path.join(process.cwd(), "public/downloads/miaoxueshe-livebot-bridge.zip")
    expect(fs.existsSync(zipAbsPath)).toBe(true)
    const stat = fs.statSync(zipAbsPath)
    expect(stat.size).toBeGreaterThan(500)
    expect(stat.size).toBeLessThan(100 * 1024)
  })

  it("SSR 无 window 环境与损坏 JSON 下 loadLivebotPrefs 安全回退默认值", () => {
    expect(loadLivebotPrefs()).toEqual({
      lastRoomInput: "",
      stage: "cold_start",
      persona: "mom",
      hasConfirmedFormalSend: false,
    })

    const env = installMockWindow()
    env.store.set("typenow_livebot_prefs_v1", "{bad json")
    expect(loadLivebotPrefs()).toEqual({
      lastRoomInput: "",
      stage: "cold_start",
      persona: "mom",
      hasConfirmedFormalSend: false,
    })

    env.store.set(
      "typenow_livebot_prefs_v1",
      JSON.stringify({
        lastRoomInput: 12345,
        stage: "invalid_stage",
        persona: "unknown_persona",
        hasConfirmedFormalSend: 1,
        blacklistUsers: ["  主号A ", "", 42, "主号A", "同行B"],
        welcomeOverride: "not_bool",
      }),
    )
    expect(loadLivebotPrefs()).toEqual({
      lastRoomInput: "",
      stage: "cold_start",
      persona: "mom",
      hasConfirmedFormalSend: true,
      blacklistUsers: ["主号A", "同行B"],
    })
  })

  it("saveLivebotPrefs 与 loadLivebotPrefs 完整持久化含高级微调项，且配额溢出不抛错", () => {
    installMockWindow()
    saveLivebotPrefs({
      lastRoomInput: "https://live.douyin.com/88481234",
      stage: "traffic_convert",
      persona: "teacher",
      hasConfirmedFormalSend: true,
      blacklistUsers: ["主播小号", "测试号"],
      welcomeOverride: true,
    })

    expect(loadLivebotPrefs()).toEqual({
      lastRoomInput: "https://live.douyin.com/88481234",
      stage: "traffic_convert",
      persona: "teacher",
      hasConfirmedFormalSend: true,
      blacklistUsers: ["主播小号", "测试号"],
      welcomeOverride: true,
    })

    // 模拟隐私模式 QuotaExceededError
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError")
    })
    expect(() =>
      saveLivebotPrefs({
        lastRoomInput: "123",
        stage: "cold_start",
        persona: "mom",
        hasConfirmedFormalSend: false,
      }),
    ).not.toThrow()
  })

  it("saveRadarSessionToHistory 对同场次去重置顶并严格保留最近 7 场", () => {
    const env = installMockWindow()

    for (let i = 1; i <= 9; i++) {
      const sess = { ...createRadarSession(`room_${i}`, 1_000_000 + i * 1000), id: `sess_${i}` }
      saveRadarSessionToHistory(sess)
    }

    const loaded = loadRadarHistory()
    expect(loaded).toHaveLength(7)
    expect(loaded.map((s) => s.id)).toEqual([
      "sess_9",
      "sess_8",
      "sess_7",
      "sess_6",
      "sess_5",
      "sess_4",
      "sess_3",
    ])

    // 更新已有场次 sess_5 时应置顶且总数仍为 7
    const updated5 = {
      ...createRadarSession("room_5", 1_005_000),
      id: "sess_5",
      totalEvents: 42,
    }
    const afterUpdate = saveRadarSessionToHistory(updated5)
    expect(afterUpdate).toHaveLength(7)
    expect(afterUpdate[0]?.id).toBe("sess_5")
    expect(afterUpdate[0]?.totalEvents).toBe(42)

    // 脏数据容错
    env.store.set("typenow_livebot_sessions_v1", JSON.stringify({ broken: true }))
    expect(loadRadarHistory()).toEqual([])
  })

  it("postToExtension 与 subscribeExtensionMessages 严格校验 origin、event.source 与 EXT_SOURCE", () => {
    const env = installMockWindow("https://typenow.cn")
    const onPongOrStatus = vi.fn()
    const onLiveEvents = vi.fn()
    const onSendResult = vi.fn()

    const unsubscribe = subscribeExtensionMessages({
      onPongOrStatus,
      onLiveEvents,
      onSendResult,
    })

    const reqId = postToExtension("OPEN_ROOM", { roomIdOrUrl: "88486666" })
    expect(reqId).toMatch(/^req_\d+_/)
    expect(env.postMessage).toHaveBeenCalledWith(
      {
        source: WEB_SOURCE,
        type: "OPEN_ROOM",
        requestId: reqId,
        payload: { roomIdOrUrl: "88486666" },
      },
      "https://typenow.cn",
    )

    // 1. 跨源消息必须丢弃
    env.dispatchMessage({
      origin: "https://evil.example.com",
      data: { source: EXT_SOURCE, type: "PONG", payload: { version: "1.0.0" } },
    })
    // 2. 非当前 window source（例如嵌入 iframe）必须丢弃
    env.dispatchMessage({
      source: {} as MessageEventSource,
      data: { source: EXT_SOURCE, type: "PONG", payload: { version: "1.0.0" } },
    })
    // 3. 网页自身发出的 WEB_SOURCE 回环消息必须忽略
    env.dispatchMessage({
      data: { source: WEB_SOURCE, type: "PING", requestId: reqId, payload: {} },
    })
    expect(onPongOrStatus).not.toHaveBeenCalled()

    // 4. 合法扩展消息正常分发
    env.dispatchMessage({
      data: {
        source: EXT_SOURCE,
        type: "PONG",
        payload: { version: "1.0.0", roomTabOpen: true, loginState: "logged_in" },
      },
    })
    expect(onPongOrStatus).toHaveBeenCalledWith({
      version: "1.0.0",
      roomTabOpen: true,
      loginState: "logged_in",
    })

    env.dispatchMessage({
      data: {
        source: EXT_SOURCE,
        type: "LIVE_EVENTS",
        payload: {
          roomId: "88486666",
          events: [{ type: "chat", user: "小美", text: "什么软件", ts: 123 }],
        },
      },
    })
    expect(onLiveEvents).toHaveBeenCalledWith("88486666", [
      { type: "chat", user: "小美", text: "什么软件", ts: 123 },
    ])

    env.dispatchMessage({
      data: {
        source: EXT_SOURCE,
        type: "SEND_RESULT",
        requestId: reqId,
        payload: { ok: false, error: "not-logged-in" },
      },
    })
    expect(onSendResult).toHaveBeenCalledWith(reqId, { ok: false, error: "not-logged-in" })

    // 5. 取消订阅后不再触发回调
    unsubscribe()
    env.dispatchMessage({
      data: { source: EXT_SOURCE, type: "ROOM_STATUS", payload: { roomTabOpen: false } },
    })
    expect(onPongOrStatus).toHaveBeenCalledTimes(1)
  })

  it("acquireScreenWakeLock 在平板/备用机支持 WakeLock 时申请屏幕常亮、切回前台重绑并在释放时清理", async () => {
    const releaseFirst = vi.fn(async () => {})
    const releaseSecond = vi.fn(async () => {})
    let callCount = 0
    let releaseHandler = null as (() => void) | null

    const mockNav = {
      wakeLock: {
        request: vi.fn(async () => {
          callCount += 1
          return {
            release: callCount === 1 ? releaseFirst : releaseSecond,
            addEventListener: (_type: string, fn: () => void) => {
              releaseHandler = fn
            },
          }
        }),
      },
    }

    let visibilityListener = null as (() => void) | null
    const mockDoc = {
      visibilityState: "visible" as DocumentVisibilityState,
      addEventListener: vi.fn((_type: string, fn: () => void) => {
        visibilityListener = fn
      }),
      removeEventListener: vi.fn(),
    }

    const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0))
    const states: boolean[] = []
    const cleanup = acquireScreenWakeLock((active) => states.push(active), mockNav, mockDoc)

    await flushMicrotasks()
    expect(mockNav.wakeLock.request).toHaveBeenCalledWith("screen")
    expect(states).toEqual([true])

    // 模拟锁屏/切后台释放后重新切回前台自动重申常亮
    releaseHandler?.()
    expect(states).toEqual([true, false])

    visibilityListener?.()
    await flushMicrotasks()
    expect(mockNav.wakeLock.request).toHaveBeenCalledTimes(2)
    expect(states).toEqual([true, false, true])

    cleanup()
    await flushMicrotasks()
    expect(releaseSecond).toHaveBeenCalledTimes(1)
    expect(mockDoc.removeEventListener).toHaveBeenCalledTimes(1)
  })
})
