/**
 * 频谱接线的 iOS 回归测试。
 *
 * 两个必须守住的约束：
 *  1. AudioContext 还在 suspended 时**不能** createMediaElementSource ——
 *     声音会被接进一个不运行的图里，表现为「进度在走但没声音」；
 *  2. 必须在 play() 之前接线，等播放开始后再接会让 iOS 中途改道、断音。
 *
 * 这里用假 AudioContext 直接验证第 1 条与注册回调；第 2 条由
 * useTTSSettings 的调用顺序保证（见 tts-playback-count）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  attachVisualizer,
  disposeVisualizer,
  prepareVisualizer,
  setVisualizerPrepareHook,
  unlockAudioContext,
} from "@/lib/audio-visualizer"

/** 统计真正创建了 MediaElementSource 的次数（类字段是实例属性，不能 spy 原型）。 */
let createdSources = 0

class FakeAudioContext {
  state: AudioContextState = "suspended"
  destination = {}
  resume = vi.fn(async () => {
    this.state = "running"
  })
  createMediaElementSource = vi.fn(() => {
    createdSources++
    return {
      connect: vi.fn(),
      disconnect: vi.fn(),
    }
  })
  createAnalyser = vi.fn(() => ({
    fftSize: 0,
    frequencyBinCount: 128,
    connect: vi.fn(),
    disconnect: vi.fn(),
    getByteFrequencyData: vi.fn(),
  }))
  close = vi.fn(async () => {
    this.state = "closed"
  })
}

function fakeAudio(): HTMLAudioElement {
  return { paused: false, seeking: false } as unknown as HTMLAudioElement
}

beforeEach(() => {
  // disposeVisualizer -> stopVisualizer 会找 #audioCanvas；node 环境没有 document，
  // 给一个「画布不存在」的最小桩，接线逻辑本身不需要真实画布。
  vi.stubGlobal("document", { getElementById: () => null })
})

afterEach(() => {
  disposeVisualizer()
  setVisualizerPrepareHook(null)
  vi.unstubAllGlobals()
  createdSources = 0
})

describe("音频频谱接线", () => {
  it("AudioContext 处于 suspended 时拒绝接线，避免把声音接进不运行的图", () => {
    vi.stubGlobal("window", { AudioContext: FakeAudioContext })

    expect(attachVisualizer(fakeAudio())).toBe(false)
    expect(createdSources).toBe(0)
  })

  it("手势里 unlock 后 AudioContext 变成 running，才允许接线", () => {
    vi.stubGlobal("window", { AudioContext: FakeAudioContext })

    unlockAudioContext()
    expect(attachVisualizer(fakeAudio())).toBe(true)
    expect(createdSources).toBe(1)
  })

  it("prepareVisualizer 只在页面注册了回调时转交", () => {
    const hook = vi.fn(() => true)
    setVisualizerPrepareHook(hook)
    const el = fakeAudio()
    prepareVisualizer(el)
    expect(hook).toHaveBeenCalledWith(el)
  })
})
