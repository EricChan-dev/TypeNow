import { useSyncExternalStore } from "react"

/**
 * 客户端「我现在是不是会员 / 还能不能领体验」的共享状态。
 *
 * 为什么需要它：产品要求**每一处提到免费额度的地方都带一个引导**
 * （领取 3 天体验 或 开通会员）。这些提示散在课程详情、句子讲解、跟读评分、
 * AI 小咪等互不相干的组件里，逐个传 props 意味着把 `trial_available`
 * 从服务端一路串到树底 —— 每加一处就要改一整条链路，迟早漏。
 *
 * 所以做成模块级单例 + `useSyncExternalStore`（与 lib/sfx、lib/desktop-only 同一套）：
 * 第一个挂载的引导组件触发一次 `/api/auth/me`，结果全站共享，
 * 领取成功后由 `markTrialClaimed()` 就地更新，所有引导同时让位。
 */

export interface TrialStatus {
  /** 还能领体验会员（非会员且从未领过） */
  trialAvailable: boolean
  /** 当前是付费/合伙人/体验会员（= 不需要再引导开通） */
  isPro: boolean
}

let snapshot: TrialStatus | null = null
const listeners = new Set<() => void>()
let started = false

function emit() {
  for (const l of listeners) l()
}

function load() {
  if (started) return
  started = true
  fetch("/api/auth/me")
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      const u = (data as { user?: { is_pro?: boolean; is_partner?: boolean; trial_available?: boolean } } | null)?.user
      // 拿不到用户（未登录/接口异常）时按「已是会员」处理：
      // 宁可不显示引导，也不要在错误状态下把付费用户推去买会员。
      snapshot = u
        ? { trialAvailable: !!u.trial_available, isPro: !!u.is_pro || !!u.is_partner }
        : { trialAvailable: false, isPro: true }
      emit()
    })
    .catch(() => {
      snapshot = { trialAvailable: false, isPro: true }
      emit()
    })
}

function subscribe(l: () => void) {
  listeners.add(l)
  load()
  return () => {
    listeners.delete(l)
  }
}

function getSnapshot(): TrialStatus | null {
  return snapshot
}

/** 服务端渲染/水合期一律 null，避免与客户端快照不一致导致水合报错。 */
function getServerSnapshot(): TrialStatus | null {
  return null
}

/** 读取共享状态；null = 还没拿到（此时不要渲染引导，避免闪一下又消失）。 */
export function useTrialStatus(): TrialStatus | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

/** 领取成功后调用：立刻把所有引导切到「已是会员」，并让后续挂载不再请求。 */
export function markTrialClaimed(): void {
  snapshot = { trialAvailable: false, isPro: true }
  started = true
  emit()
}

/** 测试/调试用：重置单例。 */
export function resetTrialStatus(): void {
  snapshot = null
  started = false
  listeners.clear()
}
