/**
 * DeepSeek 模型与请求参数，三个调用点（llm.ts / api/chat / api/knowledge/analyze）共用。
 *
 * 为什么用 deepseek-flash 而不是 deepseek-chat：官方已宣布 deepseek-chat 与
 * deepseek-reasoner 下线，目前虽仍被路由到 V4.1-Flash，但不该再依赖这个别名。
 *
 * 为什么必须显式关 thinking：V4.1-Flash 默认开启思考模式。实测同一句翻译请求，
 * 默认开启时输出 134 token / 1.40s，关闭后 6 token / 0.58s（约 20 倍 token、2.4 倍延迟）。
 * 更隐蔽的是思考模式下 temperature 会被**静默忽略**（不报错、不生效），
 * 而本文件与 knowledge/analyze 都依赖 temperature 控制输出稳定性。
 * 这里是翻译/句子解析/学习助手场景，都不需要思维链。
 */
export const DEEPSEEK_MODEL = "deepseek-flash"
export const DEEPSEEK_THINKING = { type: "disabled" } as const

import { extractLlmUsage, recordAiUsage } from "@/lib/ai-usage"

interface LLMCallOptions {
  systemPrompt: string
  userMessage: string
  temperature?: number
  responseFormat?: "text" | "json"
  /**
   * 成本看板埋点（lib/ai-usage）：标记这次调用属于哪个功能。
   * 不传 = 不记日志 —— 所有真实调用点都应标注，看板靠它分组。
   */
  feature?: string
  /** 触发用户（脚本/管理端操作可空）；仅用于成本归因，不做权限判断 */
  userId?: string | null
  /**
   * 拿到本次调用的 token 用量（可选回调）。
   *
   * 为什么用回调而不是改返回值：`llmCall` 有十几个调用点，改返回类型等于全部
   * 要跟着改；而只有孵化间的 `incubator_jobs` 需要逐次记账。回调既能满足它，
   * 也不碰任何现有调用方的签名。
   *
   * 失败的调用不会触发（没有 usage 可报）。
   */
  onUsage?: (usage: { promptTokens: number; completionTokens: number; cachedTokens: number }) => void
}

export interface LlmEndpoint {
  url: string
  apiKey: string
  model: string
}

/**
 * LLM 端点解析：
 * - 线上（NODE_ENV=production）一律走官方 api.deepseek.com + DEEPSEEK_API_KEY，
 *   自定义路由仅供本地测试，绝不进生产路径；
 * - 本地开发（next dev）且 CUSTOM_LLM_* 三件套齐全时优先自定义路由，
 *   避免调试消耗官方额度；未配置则同样回落官方。
 * 为什么必须抽出来：三个调用点（llmCall / api/chat / knowledge/analyze）曾各自
 * 硬编码官方 URL，官方账户 402 Insufficient Balance 后全站 LLM 功能瘫死；实测
 * 自定义路由同样支持 thinking:{type:"disabled"}（message.content 正常出文）。
 */
export function resolveLlmEndpoint(): LlmEndpoint {
  if (process.env.NODE_ENV !== "production") {
    const baseUrl = process.env.CUSTOM_LLM_BASE_URL
    const customKey = process.env.CUSTOM_LLM_API_KEY
    const customModel = process.env.CUSTOM_LLM_MODEL
    if (baseUrl && customKey && customModel) {
      return {
        url: `${baseUrl.replace(/\/+$/, "")}/chat/completions`,
        apiKey: customKey,
        model: customModel,
      }
    }
  }
  const apiKey = process.env.DEEPSEEK_API_KEY
  if (!apiKey) throw new Error("DEEPSEEK_API_KEY not configured")
  return { url: "https://api.deepseek.com/v1/chat/completions", apiKey, model: DEEPSEEK_MODEL }
}

export async function llmCall(options: LLMCallOptions): Promise<string> {
  const endpoint = resolveLlmEndpoint()
  const startedAt = Date.now()
  // 埋点收敛在这里（而非各调用点）：计时、usage 提取、成败两条路径一次写全，
  // 调用方只管标 feature/userId。记录失败不影响业务（见 recordAiUsage）。
  const track = (ok: boolean, errorMessage?: string, usage?: ReturnType<typeof extractLlmUsage>) => {
    if (!options.feature) return
    recordAiUsage({
      feature: options.feature,
      userId: options.userId ?? null,
      model: endpoint.model,
      promptTokens: usage?.prompt_tokens ?? 0,
      completionTokens: usage?.completion_tokens ?? 0,
      cacheHitTokens: usage?.prompt_cache_hit_tokens ?? 0,
      ok,
      errorMessage,
      latencyMs: Date.now() - startedAt,
    })
  }

  let res: Response
  try {
    res = await fetch(endpoint.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${endpoint.apiKey}`,
      },
      body: JSON.stringify({
        model: endpoint.model,
        messages: [
          { role: "system", content: options.systemPrompt },
          { role: "user", content: options.userMessage },
        ],
        temperature: options.temperature ?? 0.7,
        thinking: DEEPSEEK_THINKING,
      }),
    })
  } catch (err) {
    track(false, err instanceof Error ? err.message : String(err))
    throw err
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => "")
    console.error("LLM API error:", res.status, errText)
    track(false, `LLM API error: ${res.status}`)
    throw new Error(`LLM API error: ${res.status}`)
  }

  const data = await res.json()
  const usage = extractLlmUsage(data)
  track(true, undefined, usage)
  if (options.onUsage) {
    try {
      options.onUsage({
        promptTokens: usage?.prompt_tokens ?? 0,
        completionTokens: usage?.completion_tokens ?? 0,
        cachedTokens: usage?.prompt_cache_hit_tokens ?? 0,
      })
    } catch {
      // 记账回调出问题不能影响主流程：拿到正文才是调用方的第一诉求
    }
  }
  return data.choices[0].message.content
}

/**
 * 从模型原文里剥出 JSON：优先 ```json 代码块，退而求其次截取首尾大括号，
 * 都没有就原样返回（交给上层 JSON.parse 报错）。
 *
 * 导出版：course-ai（任务④课程简介/课节分析）复用；api/knowledge/analyze 里
 * 还有一份逐字相同的复制品，不动它以免牵连既有行为。
 */
export function extractJson(raw: string): string {
  const jsonBlock = raw.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (jsonBlock) return jsonBlock[1].trim()
  const firstBrace = raw.indexOf("{")
  const lastBrace = raw.lastIndexOf("}")
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return raw.slice(firstBrace, lastBrace + 1)
  }
  return raw
}

/**
 * 句子讲解的 system prompt —— 7 字段 JSON（中文解释/英文解释/逐词注解/语法/
 * 文化/场景/例句），是 sentence_knowledge.data 的唯一形状定义。
 *
 * 单一事实源：analyzeSentence（本文件）与回填脚本 scripts/preburn-knowledge.ts
 * 都引用这里。src/app/api/knowledge/analyze/route.ts 里还有一份逐字相同的拷贝 ——
 * 既有约定"不动它以免牵连既有行为"，但两处绝不能漂移，否则同一条句子会因
 * 预烧与首访两条路径长出不同形状的讲解；src/__tests__/llm-prompt-parity.test.ts
 * 用源码断言盯住这一点。
 */
export const SENTENCE_ANALYSIS_SYSTEM_PROMPT = `你是一个专业的英语教学助手，精通英语语法、词汇和文化背景知识。请分析给定的英语句子，只返回纯JSON，不要包含任何markdown标记或其他文字。

JSON 格式如下：
{
  "chineseExplanation": "用中文准确翻译并解释这句话的完整含义",
  "englishExplanation": "用简单英文解释这句话的含义和语境，帮助学习者理解",
  "wordAnnotations": "逐词详细注解。按以下格式输出每个单词：\\n[单词]\\n发音：/音标/\\n中文含义\\n词性\\n基本含义：...\\n上下文含义：在句中的具体意思\\n同义词：...\\n反义词：...\\n常用短语：...\\n例句：...\\n记忆技巧：...\\n\\n注意：介词、连词、冠词等虚词也应详细解释其语法功能",
  "grammarAnalysis": "语法分析。包含以下内容：\\n句子成分拆解：逐词标注主语/谓语/宾语/表语/定语/状语等\\n句型：简单句/复合句/并列句\\n时态语气：...\\n重点语法：2-3个关键语法点详解\\n常见错误：学习者容易犯的2-3个错误\\n词序：句子词序规则分析\\n语法规则应用：...",
  "cultureNotes": "文化与实用知识。包含：\\n文化元素：句子反映的文化背景或价值观\\n实际应用：在什么具体情境下使用\\n背景信息：相关的英语国家文化知识",
  "usageScenarios": "功能和使用场景。详细说明这句话的交际功能和典型使用场景",
  "relatedExamples": "相关例句。提供3个结构或功能相似的英语句子，每个例句附带简短解释说明它与原句的异同"
}
所有字段不能为空。内容必须像专业英语教材一样详细、深入、实用。只返回JSON，不要任何其他内容。`

/**
 * Convenience: generate structured knowledge for an English sentence.
 * Returns parsed JSON or null on failure.
 */
export async function analyzeSentence(
  english: string,
  opts?: { feature?: string; userId?: string | null },
): Promise<Record<string, string> | null> {
  try {
    const raw = await llmCall({
      systemPrompt: SENTENCE_ANALYSIS_SYSTEM_PROMPT,
      userMessage: english,
      temperature: 0.5,
      feature: opts?.feature,
      userId: opts?.userId,
    })
    return JSON.parse(extractJson(raw))
  } catch (e) {
    console.error("analyzeSentence error:", e)
    return null
  }
}
