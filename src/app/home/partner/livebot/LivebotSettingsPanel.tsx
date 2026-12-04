"use client"

import { useState } from "react"
import { RotateCcw, Settings2, Sparkles, Shield, MessageSquareText, Clock } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  DEFAULT_CONTROL_SETTINGS,
  type LivebotControlSettings,
} from "@/lib/livebot/bridge-protocol"
import {
  KEYWORD_GROUPS,
  STAGE_CONFIGS,
  WARMUP_PRESETS,
  WELCOME_PRESETS,
  splitTemplateLines,
  type LiveStage,
  type WarmupPresetId,
  type WelcomePresetId,
} from "@/lib/livebot/presets"

type SettingsTab = "warmup" | "welcome" | "ai_keyword" | "safety"

interface LivebotSettingsPanelProps {
  stage: LiveStage
  welcomeEnabled: boolean
  settings: LivebotControlSettings
  blacklistText: string
  onToggleWelcome: (enabled: boolean) => void
  onChangeSettings: (patch: Partial<LivebotControlSettings>) => void
  onChangeBlacklist: (text: string) => void
  onResetDefaults: () => void
}

const INTERVAL_QUICK_OPTIONS = [30, 60, 90, 120, 180, 300]
const WELCOME_COOLDOWN_OPTIONS = [30, 60, 90, 120]

export function LivebotSettingsPanel({
  stage,
  welcomeEnabled,
  settings,
  blacklistText,
  onToggleWelcome,
  onChangeSettings,
  onChangeBlacklist,
  onResetDefaults,
}: LivebotSettingsPanelProps) {
  const [expanded, setExpanded] = useState(false)
  const [tab, setTab] = useState<SettingsTab>("warmup")

  const warmupCount = splitTemplateLines(settings.warmupCustomText).length
  const welcomeCount = splitTemplateLines(settings.welcomeCustomText).length

  const handleSelectWarmupPreset = (presetId: WarmupPresetId) => {
    if (presetId === "custom") {
      onChangeSettings({ warmupPreset: "custom" })
      return
    }
    onChangeSettings({
      warmupPreset: presetId,
      warmupCustomText: WARMUP_PRESETS[presetId].lines.join("\n"),
    })
  }

  const handleSelectWelcomePreset = (presetId: WelcomePresetId) => {
    if (presetId === "custom") {
      onChangeSettings({ welcomePreset: "custom" })
      return
    }
    onChangeSettings({
      welcomePreset: presetId,
      welcomeCustomText: WELCOME_PRESETS[presetId].lines.join("\n"),
    })
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-xs">
      {/* 顶部快捷开关条：参考主流场控工具，一眼掌控全部核心机制 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => onChangeSettings({ warmupEnabled: !settings.warmupEnabled })}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-medium transition-colors",
              settings.warmupEnabled
                ? "border-orange-300 bg-orange-50 text-orange-800"
                : "border-slate-200 bg-slate-50 text-slate-500",
            )}
          >
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            定时暖场 {settings.warmupEnabled ? `(${settings.warmupIntervalSec}s)` : "已关"}
          </button>

          <button
            type="button"
            onClick={() => onToggleWelcome(!welcomeEnabled)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-medium transition-colors",
              welcomeEnabled
                ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                : "border-slate-200 bg-slate-50 text-slate-500",
            )}
          >
            👋 进场欢迎 {welcomeEnabled ? "开" : "关"}
          </button>

          <button
            type="button"
            onClick={() => onChangeSettings({ keywordEnabled: !settings.keywordEnabled })}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-medium transition-colors",
              settings.keywordEnabled
                ? "border-sky-300 bg-sky-50 text-sky-800"
                : "border-slate-200 bg-slate-50 text-slate-500",
            )}
          >
            🔑 关键词秒回 {settings.keywordEnabled ? "开" : "关"}
          </button>

          <button
            type="button"
            onClick={() => onChangeSettings({ aiEnabled: !settings.aiEnabled })}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-medium transition-colors",
              settings.aiEnabled
                ? "border-violet-300 bg-violet-50 text-violet-800"
                : "border-slate-200 bg-slate-50 text-slate-500",
            )}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            AI 自动回复 {settings.aiEnabled ? "开" : "关"}
          </button>

          <button
            type="button"
            onClick={() => onChangeSettings({ giftEnabled: !settings.giftEnabled })}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-medium transition-colors",
              settings.giftEnabled
                ? "border-pink-300 bg-pink-50 text-pink-800"
                : "border-slate-200 bg-slate-50 text-slate-500",
            )}
          >
            🎁 感谢送礼 {settings.giftEnabled ? "开" : "关"}
          </button>

          <button
            type="button"
            onClick={() => onChangeSettings({ likeEnabled: !settings.likeEnabled })}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-medium transition-colors",
              settings.likeEnabled
                ? "border-rose-300 bg-rose-50 text-rose-800"
                : "border-slate-200 bg-slate-50 text-slate-500",
            )}
          >
            ❤️ 感谢点赞 {settings.likeEnabled ? "开" : "关"}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
          {expanded ? "收起场控设置" : "展开话术 / 定时 / 防风控设置"}
        </button>
      </div>

      {/* 展开后的 4 标签页专业场控配置面板 */}
      {expanded && (
        <div className="border-t border-slate-100 p-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: "warmup", label: "⏱️ 暖场与定时", icon: Clock },
                  { id: "welcome", label: "👋 欢迎与感谢", icon: MessageSquareText },
                  { id: "ai_keyword", label: "🤖 关键词与 AI", icon: Sparkles },
                  { id: "safety", label: "🛡️ 防风控与黑名单", icon: Shield },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cn(
                    "rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors",
                    tab === item.id
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onResetDefaults}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              恢复默认设置
            </button>
          </div>

          {/* Tab 1: 暖场与定时 */}
          {tab === "warmup" && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">定时自动发送暖场</span>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={settings.warmupEnabled}
                        onChange={(e) => onChangeSettings({ warmupEnabled: e.target.checked })}
                        className="h-4 w-4 rounded border-slate-300 text-orange-600"
                      />
                      {settings.warmupEnabled ? "已开启" : "已关闭"}
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-slate-500">发送间隔：</span>
                    {INTERVAL_QUICK_OPTIONS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => onChangeSettings({ warmupIntervalSec: sec })}
                        className={cn(
                          "rounded-lg border px-2.5 py-1 font-medium",
                          settings.warmupIntervalSec === sec
                            ? "border-orange-500 bg-orange-50 text-orange-700"
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                        )}
                      >
                        {sec}秒
                      </button>
                    ))}
                    <div className="inline-flex items-center gap-1">
                      <input
                        type="number"
                        min={15}
                        max={600}
                        value={settings.warmupIntervalSec}
                        onChange={(e) => {
                          const v = Number(e.target.value)
                          if (Number.isFinite(v)) {
                            onChangeSettings({ warmupIntervalSec: Math.min(600, Math.max(15, Math.round(v))) })
                          }
                        }}
                        className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-center text-xs text-slate-900"
                      />
                      <span className="text-slate-500">秒</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    🛡️ 防风控机制：实际发送会自动叠加 ±20% 随机抖动（例：设 90 秒会在 72–108 秒间随机发出），杜绝固定节拍。
                  </p>
                </div>

                <div className="space-y-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">轮播方式</span>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                      <button
                        type="button"
                        onClick={() => onChangeSettings({ warmupMode: "random" })}
                        className={cn(
                          "rounded-md px-2.5 py-1 font-medium",
                          settings.warmupMode === "random"
                            ? "bg-orange-600 text-white"
                            : "text-slate-600",
                        )}
                      >
                        随机抽取（防重复）
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeSettings({ warmupMode: "sequential" })}
                        className={cn(
                          "rounded-md px-2.5 py-1 font-medium",
                          settings.warmupMode === "sequential"
                            ? "bg-orange-600 text-white"
                            : "text-slate-600",
                        )}
                      >
                        按行顺序
                      </button>
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center justify-between gap-2 pt-1 font-medium text-slate-700">
                    <span>公屏活跃时自动暂停暖场（30 秒内有人发言则跳过）</span>
                    <input
                      type="checkbox"
                      checked={settings.pauseWarmupWhenActive}
                      onChange={(e) => onChangeSettings({ pauseWarmupWhenActive: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300 text-orange-600"
                    />
                  </label>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">
                    暖场短句预设（每行一条，当前 {warmupCount} 条 · 已涵盖键盘连平板/啥软件/播多久/变现/进抖音群）
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(Object.values(WARMUP_PRESETS) as Array<(typeof WARMUP_PRESETS)[keyof typeof WARMUP_PRESETS]>).map(
                      (p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleSelectWarmupPreset(p.id)}
                          className={cn(
                            "rounded-lg border px-2.5 py-1 font-medium",
                            settings.warmupPreset === p.id
                              ? "border-orange-500 bg-orange-50 text-orange-700"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                          )}
                        >
                          {p.label}
                        </button>
                      ),
                    )}
                  </div>
                </div>

                <textarea
                  rows={6}
                  value={settings.warmupCustomText}
                  onChange={(e) =>
                    onChangeSettings({
                      warmupPreset: "custom",
                      warmupCustomText: e.target.value,
                    })
                  }
                  placeholder="每行一条超短暖场弹幕，例如：&#10;键盘好好看&#10;键盘哪里买的&#10;这个学习方法好&#10;怎么玩呢"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs leading-relaxed text-slate-900 focus:border-orange-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Tab 2: 欢迎与感谢 */}
          {tab === "welcome" && (
            <div className="space-y-4 text-xs">
              <div className="space-y-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-800">
                    <input
                      type="checkbox"
                      checked={welcomeEnabled}
                      onChange={(e) => onToggleWelcome(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                    />
                    进场自动欢迎（当前阶段默认：{STAGE_CONFIGS[stage].welcomeEnabled ? "开" : "关"}）
                  </label>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-slate-500">欢迎冷却：</span>
                    {WELCOME_COOLDOWN_OPTIONS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => onChangeSettings({ welcomeCooldownSec: sec })}
                        className={cn(
                          "rounded-lg border px-2 py-0.5 font-medium",
                          settings.welcomeCooldownSec === sec
                            ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                            : "border-slate-200 bg-white text-slate-600",
                        )}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-slate-500">预设风格：</span>
                  {(Object.values(WELCOME_PRESETS) as Array<(typeof WELCOME_PRESETS)[keyof typeof WELCOME_PRESETS]>).map(
                    (p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSelectWelcomePreset(p.id)}
                        className={cn(
                          "rounded-lg border px-2.5 py-1 font-medium",
                          settings.welcomePreset === p.id
                            ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                        )}
                      >
                        {p.label}
                      </button>
                    ),
                  )}
                </div>

                <textarea
                  rows={4}
                  value={settings.welcomeCustomText}
                  onChange={(e) =>
                    onChangeSettings({
                      welcomePreset: "custom",
                      welcomeCustomText: e.target.value,
                    })
                  }
                  placeholder="每行一条，支持 {昵称} 自动替换为进房观众昵称，例如：&#10;欢迎{昵称}👋&#10;{昵称}来啦✨"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs leading-relaxed text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
                <p className="text-[11px] text-slate-500">
                  当前 {welcomeCount} 条随机轮换，支持占位符 <code>{"{昵称}"}</code>。
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-800">
                    <input
                      type="checkbox"
                      checked={settings.giftEnabled}
                      onChange={(e) => onChangeSettings({ giftEnabled: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300 text-pink-600"
                    />
                    🎁 感谢送礼短句（支持 {"{昵称}"} 与 {"{礼物}"}）
                  </label>
                  <textarea
                    rows={3}
                    value={settings.giftCustomText}
                    onChange={(e) => onChangeSettings({ giftCustomText: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-pink-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-800">
                    <input
                      type="checkbox"
                      checked={settings.likeEnabled}
                      onChange={(e) => onChangeSettings({ likeEnabled: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300 text-rose-600"
                    />
                    ❤️ 感谢点赞短句（支持 {"{昵称}"}，人多建议关闭）
                  </label>
                  <textarea
                    rows={3}
                    value={settings.likeCustomText}
                    onChange={(e) => onChangeSettings({ likeCustomText: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-rose-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Tab 3: 关键词与 AI */}
          {tab === "ai_keyword" && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <div>
                    <div className="font-semibold text-slate-900">🤖 AI 智能兜底回复</div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      未命中关键词的真实观众提问，由 AI 按所选人设生成 4–18 字短句回复；关闭后仅走本地规则。
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.aiEnabled}
                    onChange={(e) => onChangeSettings({ aiEnabled: e.target.checked })}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-violet-600"
                  />
                </label>

                <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <div>
                    <div className="font-semibold text-slate-900">🔑 关键词毫秒级秒回（自动防连重轮换）</div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      内置 {KEYWORD_GROUPS.length} 组高频问答库（60+ 条多样化话术，自动指路抖音粉丝群），并优先匹配下方自定义规则：
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {KEYWORD_GROUPS.map((g) => (
                        <span
                          key={g.id}
                          className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-sky-800 ring-1 ring-sky-200/80"
                        >
                          {g.label}（{stage === "cold_start" ? g.coldStartReplies.length : g.convertReplies.length}条）
                        </span>
                      ))}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.keywordEnabled}
                    onChange={(e) => onChangeSettings({ keywordEnabled: e.target.checked })}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-sky-600"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="livebot-custom-keywords" className="block font-semibold text-slate-800">
                  自定义关键词问答（每行一条，格式：<code>关键词1|关键词2 =&gt; 回复内容</code>）
                </label>
                <textarea
                  id="livebot-custom-keywords"
                  rows={4}
                  value={settings.customKeywordsText}
                  onChange={(e) => onChangeSettings({ customKeywordsText: e.target.value })}
                  placeholder={"示例：\n键盘|哪买|什么键盘 => 键盘看橱窗或问主播哦✨\n赚米|合伙人|怎么代理 => 点左上角头像进粉丝群了解😊"}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs leading-relaxed text-slate-900 focus:border-sky-500 focus:outline-none"
                />
                <p className="text-[11px] text-slate-500">
                  多个触发词用 <code>|</code> 分隔，命中后自动 <code>@观众昵称</code> 回复并经过违禁词安全盾校验。
                </p>
              </div>
            </div>
          )}

          {/* Tab 4: 防风控与黑名单 */}
          {tab === "safety" && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-1.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <div className="flex items-center justify-between font-semibold text-slate-800">
                    <span>每分钟最多自动发言条数</span>
                    <span className="text-orange-600">{settings.maxPerMinute} 条/分钟</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={8}
                    value={settings.maxPerMinute}
                    onChange={(e) => onChangeSettings({ maxPerMinute: Number(e.target.value) })}
                    className="w-full accent-orange-600"
                  />
                  <p className="text-[11px] text-slate-500">
                    建议保持 3–5 条/分钟（默认 {DEFAULT_CONTROL_SETTINGS.maxPerMinute} 条），过高易触发抖音公屏限流。
                  </p>
                </div>

                <div className="space-y-1.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <div className="flex items-center justify-between font-semibold text-slate-800">
                    <span>两次发言最小间隔</span>
                    <span className="text-orange-600">{settings.globalMinIntervalSec} 秒</span>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={30}
                    value={settings.globalMinIntervalSec}
                    onChange={(e) => onChangeSettings({ globalMinIntervalSec: Number(e.target.value) })}
                    className="w-full accent-orange-600"
                  />
                  <p className="text-[11px] text-slate-500">
                    建议 ≥10 秒（默认 {DEFAULT_CONTROL_SETTINGS.globalMinIntervalSec} 秒），防止连发两条被判定刷屏。
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="livebot-blacklist-input" className="block font-semibold text-slate-800">
                  黑名单昵称（务必填入主播主号/场控小号/同行，逗号或换行分隔）
                </label>
                <input
                  id="livebot-blacklist-input"
                  type="text"
                  value={blacklistText}
                  onChange={(e) => onChangeBlacklist(e.target.value)}
                  placeholder="例如：主播主号, 场控小助手"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-orange-500 focus:outline-none"
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
