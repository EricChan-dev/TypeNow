/**
 * 离开练习页的埋点（lesson_exit）。
 *
 * 为什么需要这条事件：2026-10-29 复盘当天数据时发现 `lesson_start` 38 次、
 * `practice_complete` 0 次 —— 中间**没有任何中间态**，于是
 *
 *   「点进课时就退」  和  「练到第 3 句退」
 *
 * 在数据上完全一样。38 个人（次）进了练习、零人练完，却回答不了卡在哪一步，
 * 也就没法判断该改哪段产品。这条事件带上「练到第几句 / 共几句 / 是否练完」，
 * 把那段空白补上。
 *
 * 测试分两层：
 *   1. 事件本身登记在白名单与字典里（漏登记 = 后端 400 静默丢数据）；
 *   2. 调用点在练习页上真的存在，且进度是**从 ref 读**的 —— 卸载时的清理函数
 *      只能看到首次渲染的闭包，直接引用 state 会永远报 0，而这在报表上只表现
 *      为「所有人都是 0 句就走」，看起来像"用户根本不想练"。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { ALLOWED_EVENTS, EVENT_META, isAllowedEvent } from "@/lib/analytics-events"

const root = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8")

describe("lesson_exit 事件登记", () => {
  it("在白名单里（否则上报会被 400 拒绝）", () => {
    expect(ALLOWED_EVENTS).toContain("lesson_exit")
    expect(isAllowedEvent("lesson_exit")).toBe(true)
  })

  it("归在学习分类下，且字典里有中文名", () => {
    expect(EVENT_META.lesson_exit.category).toBe("learning")
    expect(EVENT_META.lesson_exit.label).toBe("离开练习")
    expect(EVENT_META.lesson_exit.description.length).toBeGreaterThan(20)
  })

  it("字典声明的 props 覆盖调用点实际会传的字段", () => {
    // props 不只是文档：后台事件字典直接展示它，漏写等于"看到数据也不知道
    // 每个字段是什么"。这里钉住调用点需要的全部字段
    for (const p of ["courseId", "lessonId", "mode", "progress", "total", "index", "completed"]) {
      expect(EVENT_META.lesson_exit.props, `缺少 ${p}`).toContain(p)
    }
  })
})

describe("trackLessonExit helper", () => {
  const src = read("src/lib/analytics.ts")

  it("导出 trackLessonExit 并上报 lesson_exit", () => {
    expect(src).toContain("export function trackLessonExit")
    expect(src).toContain('track("lesson_exit"')
  })

  it("payload 原样透传（不吞字段、不改名）", () => {
    expect(src).toMatch(/track\("lesson_exit",\s*\{\s*\.\.\.input/)
  })
})

describe("练习页的调用点", () => {
  const src = read("src/components/home/learn/DictationPractice.tsx")

  /**
   * 把「上报块」切出来：从 trackLessonExit 之前 1200 字符到之后 700 字符。
   *
   * 为什么前后都要取：进度是从 ref 算好再传进去的（`const progress =
   * completedRef.current.size` 在**调用之前**），只往后切会看不到它。
   */
  function exitBlock(): string {
    const idx = src.indexOf("trackLessonExit({")
    // 窗口放宽到 3000：2026-11 起这段多了「为什么要挂 pagehide」的注释，
    // 原来的 1200 字符已经切不到 `return () => {`，断言会误报成「没有清理函数」。
    // 尾部长一点（+2500）：pagehide 的注册与去重守卫写在 report() 之后，
    // 只取 +700 会切不到它们，断言会把「有 pagehide」误判成没有。
    return src.slice(Math.max(0, idx - 3000), idx + 2500)
  }

  it("从 lib/analytics 引入 trackLessonExit 并调用", () => {
    expect(src).toContain("trackLessonExit,")
    expect(src).toContain("trackLessonExit({")
  })

  it("在卸载清理函数里上报（而不是某个按钮的 onClick）", () => {
    // 关闭标签页、切后台、路由跳转都可能结束一次练习，
    // 只有卸载那一刻才知道真实进度
    expect(exitBlock()).toContain("return () => {")
  })

  it("同时挂 pagehide —— 关标签页/关浏览器不会触发 React 卸载", () => {
    // 2026-11 实测：近 14 天 lesson_start 751 次、lesson_exit 只有 3 次。
    // 原因就是只挂了卸载清理：站外离开（关标签、手机返回）页面直接被销毁，
    // 清理函数不执行。pagehide 是这些场景里唯一可靠的钩子。
    const block = exitBlock()
    expect(block).toContain('window.addEventListener("pagehide"')
    expect(block).toContain('window.removeEventListener("pagehide"')
  })

  it("两个触发点共用同一份上报，且有一次性去重（不重复计数）", () => {
    const block = exitBlock()
    // 上报逻辑必须收在一个 report() 里，被 pagehide 与卸载共同调用
    expect(block).toMatch(/const report = \(\) => \{/)
    expect(block).toContain("if (reported) return")
    expect(block).toContain("reported = true")
  })

  it("不按 visibilitychange 上报（切 App 不等于离开，会把一次练习拆成多次）", () => {
    expect(exitBlock()).not.toContain('addEventListener("visibilitychange"')
  })

  it("进度从 ref 读，不读 state（卸载闭包里 state 会停在初值 0）", () => {
    const body = exitBlock()
    expect(body).toContain("completedRef.current.size")
    expect(body).toContain("sentencesRef.current.length")
    // 裸的 completed.size / sentences.length 说明读的是 state，不行
    expect(body).not.toMatch(/[^.\w]completed\.size/)
    expect(body).not.toMatch(/[^.\w]sentences\.length/)
  })

  it("一句都没加载出来时不报（total===0 提前返回）", () => {
    expect(exitBlock()).toContain("if (total === 0) return")
  })

  it("不依赖已移除的「全课完成音效」那套状态（避免跟着旧实现一起坏掉）", () => {
    // 只针对旧的音效 state 与旧的 sfx 入口；`playLessonCompleteSound`（2026-11-12
    // 迁移后的统一引擎入口）是音效，跟离开上报无关，不能被裸子串误伤。
    const body = exitBlock()
    expect(body).not.toContain("lessonSoundRef")
    expect(body).not.toMatch(/playLessonComplete(?!Sound)/)
  })
})
