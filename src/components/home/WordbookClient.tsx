"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { BookText, Loader2, Trash2, Volume2, ChevronDown, ChevronRight } from "lucide-react"
import { toast } from "sonner"
import { fetchTtsAudio } from "@/lib/tts-client"
import { mergeChineseGlosses } from "@/lib/dict-display"
import { PhoneticSymbols } from "@/components/home/phonetics/PhoneticSymbols"

interface WordbookRow {
  id: string
  word: string
  sourceSentenceId: string | null
  addedAt: string
  phonetic: string | null
  phoneticUk: string | null
  translations: string[] | null
  pos: { pos: string; meaning: string }[] | null
  synonyms: string[] | null
  examples: { en: string; zh: string }[] | null
}

function fmt(d: string) {
  try {
    const dt = new Date(d)
    const y = dt.getFullYear()
    const m = String(dt.getMonth() + 1).padStart(2, "0")
    const day = String(dt.getDate()).padStart(2, "0")
    return `${y}/${m}/${day}`
  } catch { return "" }
}

export function WordbookClient() {
  const [items, setItems] = useState<WordbookRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<string | null>(null)
  const [speaking, setSpeaking] = useState<string | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/wordbook?page=1&size=100")
      if (!res.ok) { setError("加载失败，请稍后重试"); return }
      const j = await res.json()
      setItems(j.items ?? [])
      setTotal(Number(j.total ?? 0))
    } catch { setError("网络异常，加载失败") } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  /*
    缺中文释义的词，进页面后**后台补一次查词**。

    为什么需要：词典的中文来自两个地方 —— 上游 Free Dictionary，和查词时用 LLM
    补的那份（`word_dictionary_cache.web_translations`）。有的词收藏时上游没中文、
    AI 回填也没跑成（未配 key / 调用失败），两份都空，单词本只能显示
    「（暂无中文释义）」—— 而这个词其实是能查到的。

    为什么放在客户端做、而不是在 /api/wordbook 里同步补：
      · 查词要打上游 + 可能调一次 LLM，秒级延迟，塞进列表接口会让整页卡住；
      · `/api/dict/word` 已经把「取上游 → 解析 → 缺中文时 AI 补 → 写缓存」整条
        链路做完了，再来一份服务端实现就会有两份口径；
      · 客户端补完只更新这一行，未命中的保持原样，不打扰不阻塞。

    成本控制：每次进页面最多补 5 个（`BACKFILL_MAX_PER_VISIT`），且同一个词
    本次会话只试一次 —— 补不出来（真的查不到）的词不会在每次渲染时反复触发。
    补到的结果由查词接口写进缓存，下次进来服务端就自带中文了。
  */
  const backfillTriedRef = useRef(0)
  const backfillWordsRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    const MAX_PER_VISIT = 5
    const budget = MAX_PER_VISIT - backfillTriedRef.current
    if (budget <= 0) return
    const pending = items
      .filter((w) => !w.translations?.length && !backfillWordsRef.current.has(w.word))
      .slice(0, budget)
    for (const row of pending) {
      backfillWordsRef.current.add(row.word)
      backfillTriedRef.current += 1
      void fetch(`/api/dict/word?word=${encodeURIComponent(row.word)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (!j) return
          const zh = mergeChineseGlosses(j.translations ?? null, j.aiTranslations ?? null, 8)
          if (zh.length === 0) return
          setItems((prev) =>
            prev.map((w) =>
              w.word === row.word
                ? {
                    ...w,
                    translations: zh,
                    pos: j.pos ?? w.pos,
                    synonyms: j.synonyms ?? w.synonyms,
                    examples: j.examples ?? w.examples,
                    phonetic: j.phonetic ?? w.phonetic,
                    phoneticUk: j.phoneticUk ?? w.phoneticUk,
                  }
                : w,
            ),
          )
        })
        .catch(() => { /* 补释义失败不影响列表 */ })
    }
  }, [items])

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const removeWord = async (word: string) => {
    setBusy(word)
    try {
      const res = await fetch(`/api/wordbook?word=${encodeURIComponent(word)}`, { method: "DELETE" })
      if (!res.ok) throw new Error()
      setItems((prev) => prev.filter((w) => w.word !== word))
      setTotal((t) => Math.max(0, t - 1))
      toast.success("已移除")
    } catch {
      toast.error("操作失败")
    } finally {
      setBusy(null)
    }
  }

  const speak = async (word: string) => {
    if (speaking) return
    setSpeaking(word)
    try {
      // 单词必然是短文本 → GET（响应带 Cache-Control，同一个词的重听零请求）
      const blob = await fetchTtsAudio({ text: word })
      const url = URL.createObjectURL(blob)
      if (audioRef.current) audioRef.current.pause()
      const audio = new Audio(url)
      audioRef.current = audio
      audio.onended = () => {
        URL.revokeObjectURL(url)
        setSpeaking(null)
      }
      await audio.play()
    } catch {
      toast.error("朗读失败")
      setSpeaking(null)
    }
  }

  return (
    <div className="h-full overflow-y-auto scrollbar-none">
      <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-16 space-y-5">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2.5">
            <BookText className="h-5 w-5 text-emerald-400" />
            <h1 className="text-lg font-bold text-foreground/80">单词本</h1>
            <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300">
              共 {total} 个
            </span>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-20 text-foreground/40 gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> 加载中…
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-border bg-card/60 px-6 py-16 text-center space-y-3">
            <div className="text-base font-semibold text-foreground/80">{error}</div>
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex items-center justify-center rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent/90 transition-colors"
            >
              重新加载
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card/60 px-6 py-16 text-center space-y-2">
            <div className="text-base font-semibold text-foreground/80">单词本是空的</div>
            <div className="text-sm text-foreground/50">
              在已完成句子上悬浮单词，点击「加入单词本」即可收藏
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-border bg-card/60 divide-y divide-border/60 overflow-hidden">
            {items.map((row) => {
              const open = expanded.has(row.id)
              const firstTrans = row.translations?.[0] ?? ""
              return (
                <div key={row.id} className="px-3 sm:px-4 py-3">
                  <div className="flex items-center gap-2 sm:gap-3 flex-wrap sm:flex-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleExpand(row.id)}
                      className="shrink-0 min-h-9 min-w-9 rounded-lg hover:bg-foreground/5 flex items-center justify-center text-foreground/50"
                      aria-label={open ? "收起" : "展开"}
                    >
                      {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    </button>

                    <span className="text-base sm:text-lg font-bold text-foreground/90 sm:min-w-[6rem]">
                      {row.word}
                    </span>

                    {(row.phonetic || row.phoneticUk) && (
                      <span className="text-[12px] text-foreground/50 font-mono inline-flex items-center gap-1.5 flex-wrap">
                        {row.phonetic && (
                          <span className="inline-flex items-center gap-1">
                            美 <PhoneticSymbols text={row.phonetic} size="xs" accent="us" readOnly />
                          </span>
                        )}
                        {row.phonetic && row.phoneticUk && <span className="opacity-50">·</span>}
                        {row.phoneticUk && (
                          <span className="inline-flex items-center gap-1">
                            英 <PhoneticSymbols text={row.phoneticUk} size="xs" accent="uk" readOnly />
                          </span>
                        )}
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => speak(row.word)}
                      disabled={speaking === row.word}
                      className="shrink-0 min-h-9 min-w-9 rounded-full bg-foreground/5 hover:bg-foreground/10 flex items-center justify-center disabled:opacity-50"
                      title="朗读"
                      aria-label="朗读"
                    >
                      {speaking === row.word
                        ? <Loader2 className="h-4 w-4 animate-spin" />
                        : <Volume2 className="h-4 w-4 text-foreground/60" />}
                    </button>

                    {/* 移动端释义独立成行占满宽度，防止被挤成 0 宽塌缩；桌面端与主行并排 */}
                    <span className="order-last sm:order-none basis-full sm:basis-auto pl-11 sm:pl-0 text-sm text-foreground/65 sm:flex-1 sm:min-w-0 line-clamp-2 sm:line-clamp-none sm:truncate">
                      {firstTrans || "（暂无中文释义）"}
                    </span>

                    <span className="ml-auto sm:ml-0 text-[11px] text-foreground/40 shrink-0">
                      {fmt(row.addedAt)}
                    </span>

                    <button
                      type="button"
                      onClick={() => removeWord(row.word)}
                      disabled={busy === row.word}
                      className="shrink-0 min-h-9 min-w-9 rounded-full hover:bg-red-500/15 text-foreground/40 hover:text-red-400 flex items-center justify-center disabled:opacity-50"
                      title="移除"
                      aria-label="移除"
                    >
                      {busy === row.word
                        ? <Loader2 className="h-4 w-4 animate-spin" />
                        : <Trash2 className="h-4 w-4" />}
                    </button>
                  </div>

                  {open && (
                    <div className="mt-3 pl-9 pr-2 space-y-2.5">
                      {row.translations && row.translations.length > 0 && (
                        <div className="flex flex-col gap-1">
                          <span className="text-[11px] uppercase tracking-wider text-foreground/40 font-semibold">中文释义</span>
                          <div className="text-[13px] text-foreground/80 leading-relaxed">
                            {row.translations.slice(0, 8).join("；")}
                          </div>
                        </div>
                      )}

                      {row.pos && row.pos.length > 0 && (
                        <div className="flex flex-col gap-1.5">
                          <span className="text-[11px] uppercase tracking-wider text-foreground/40 font-semibold">词性 · 释义</span>
                          <div className="flex flex-col gap-1.5">
                            {row.pos.slice(0, 8).map((p, i) => (
                              <div key={i} className="flex gap-2 text-[12px]">
                                {p.pos && (
                                  <span className="shrink-0 px-1.5 py-0.5 rounded bg-brand/15 text-brand font-mono text-[10px] uppercase">
                                    {p.pos}
                                  </span>
                                )}
                                <span className="text-foreground/75 leading-snug">{p.meaning}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {row.synonyms && row.synonyms.length > 0 && (
                        <div className="flex flex-col gap-1">
                          <span className="text-[11px] uppercase tracking-wider text-foreground/40 font-semibold">同义词</span>
                          <div className="flex flex-wrap gap-1.5">
                            {row.synonyms.slice(0, 12).map((s) => (
                              <span key={s} className="text-[11px] px-2 py-0.5 rounded-full bg-foreground/5 text-foreground/65">{s}</span>
                            ))}
                          </div>
                        </div>
                      )}

                      {row.examples && row.examples.length > 0 && (
                        <div className="flex flex-col gap-1">
                          <span className="text-[11px] uppercase tracking-wider text-foreground/40 font-semibold">例句</span>
                          <div className="flex flex-col gap-1">
                            {row.examples.slice(0, 3).map((e, i) => (
                              <div key={i} className="text-[12px] text-foreground/70 leading-relaxed">
                                <div>{e.en}</div>
                                {e.zh && <div className="text-foreground/45">{e.zh}</div>}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {(!row.translations?.length && !row.pos?.length && !row.synonyms?.length) && (
                        <div className="text-[12px] text-foreground/45">
                          暂无更多详情
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
