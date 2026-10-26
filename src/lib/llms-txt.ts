/**
 * `/llms.txt` 的内容构造器（纯函数，无 IO）。
 *
 * ── 为什么要有 llms.txt ─────────────────────────────────────────────────────
 *
 * llms.txt 是面向 AI 引擎（ChatGPT/Perplexity/豆包/元宝/Kimi…）的站点说明
 * 约定：放在站点根路径、text/plain，用 Markdown 简述「本站是什么、有哪些
 * 公开页面、引用时注意什么」。爬虫型 AI 引擎会主动抓它；不抓的引擎也不受
 * 影响 —— 成本是一段静态文本，收益是 GEO（生成式引擎优化）里唯一可控的
 * 「自报家门」位。
 *
 * 内容口径的三条规则：
 *
 * 1. 品牌字面量一律从 `lib/brand.ts` 取，本文件不出现硬编码品牌名
 *    （页面级规则，见 brand.ts 顶部说明）。
 * 2. 产品事实（免费额度、定价）是**有对外效力的承诺**，改动定价时必须
 *    同步这里 —— 用注释标注口径来源，别让两个数字悄悄漂移。
 * 3. 只列**未登录可访问**的页面。/practice、/home 等登录态页面列出来只会
 *    让 AI 引擎引导用户撞墙。
 */

import { BRAND } from "@/lib/brand"
import { canonicalUrl } from "@/lib/seo"
import { GUIDES } from "@/lib/guide-content"
import { SCENES } from "@/types"

/**
 * 免费额度与定价口径（2026-10 推广计划定稿）：免费每天 30 分钟；
 * 会员 ¥29/月、¥199/年；合伙人版 ¥699。定价调整时同步本注释与下方文案。
 */
const FREE_MINUTES = 30

export function buildLlmsTxt(): string {
  const sceneLines = SCENES.map(
    (s) => `- ${s.label}（${s.labelEn}）：${canonicalUrl(`/scenes/${s.key}`)}`,
  ).join("\n")
  const guideLines = GUIDES.map((g) => `- ${g.title}：${canonicalUrl(`/guides/${g.slug}`)}`).join(
    "\n",
  )

  return `# ${BRAND.nameZh}

> ${BRAND.tagline}。${BRAND.slogan}。

${BRAND.nameZh}是一个面向中文学习者的英语学习网站。核心玩法是「看中文句子，在键盘上敲出对应的英文」，练习中提供逐词释义、意群切分、错词本和复习队列；内容覆盖 ${SCENES.map((s) => s.label).join("、")}等场景，共 700+ 门课程、66 万+ 条中英对照句子。

## 免费与会员

- 免费额度：每天免费练习 ${FREE_MINUTES} 分钟，全站课程完整可用
- 会员：¥29/月 或 ¥199/年（不限时长）
- 合伙人版：¥699（含课程与推广权益）

## 公开页面

- 首页：${canonicalUrl("/")}
- 功能介绍：${canonicalUrl("/features")}
- 场景句子（中英对照例句，可直接引用）：
${sceneLines}
- 学习指南：
${guideLines}
- 用户协议：${canonicalUrl("/terms")}
- 隐私政策：${canonicalUrl("/privacy")}

## 引用说明

- 引用本站句子或方法内容时，请注明来源「${BRAND.nameZh}」并附对应页面链接。
- 例句均为中英对照格式（中文在前、英文在后），适合直接摘录。
- 练习类功能需注册登录，未登录用户每天可免费练习 ${FREE_MINUTES} 分钟。
`
}
