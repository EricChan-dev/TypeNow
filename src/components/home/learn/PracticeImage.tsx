"use client"

import { useState } from "react"
import Image from "next/image"
import type { ResolvedPracticeImage } from "@/lib/practice-image"

/**
 * 练习页配图。
 *
 * 2026-11 用户把规则定成「**有句图显示句图，没句图显示词图，都没有就不显示**」，
 * 所以这个组件不关心图是哪一层来的 —— 挑图逻辑全在 `lib/practice-image`，
 * 这里只负责「把给定 URL 画出来 + 加载状态 + 入场动画」。
 *
 * ── 为什么从 DictationPractice 里搬出来 ─────────────────────────────────────
 * 听写 / 学习 / 拼图 / 拆句重组四个分支都在 DictationPractice 内部，原先它是个
 * 私有函数就够了。2026-11 用户要求「口语模式也可以选是否展示配图」，而口语的
 * 内容由 `SpeakingPractice` 自己渲染（它连中文提示条都是自己画的），配图必须画在
 * 那里才能满足「中文在图片上方」—— 两边都要用，所以提到独立模块。
 * 反过来从 DictationPractice 导出会让两个文件互相 import（它已经 import 了
 * SpeakingPractice），形成循环。
 *
 * 两种排版槽位（与图源无关，只跟页面位置有关）：
 *   · `compact=false`：整句听写/复习屏，用 practice.css 的
 *     `.full-sentence-image`（min(420px,72vw,32vh)、contain、带转圈）；
 *   · `compact=true`：拆句重组屏 / 口语模式，用原产品 `#fragmentWordImage` 的
 *     `.fragment-word-image`（300×170、cover、flex 居中）。口语选 compact 是因为
 *     它下面还有波形图 + 评分卡的交互区，大图会把它们挤出首屏。
 *
 * 为什么等 onLoad 才加 `has-image`：CSS 里 img 默认 `opacity: 0`，只有
 * `.has-image` 才淡入；直接加上会先露出一块渐变底，加载失败时更明显。
 * 出错就整块卸载，不留空框。
 *
 * 动画见 practice-ui-tuning.css 的 `practice-image-pop`（回弹抖动）。
 *
 * **`key` 必须由调用方给**（渲染点都写成 `PracticeImage key={…}`）。
 * 2026-11 第一版把 `key={url}` 写在组件内部那个 div 上 —— 那是唯一根节点，
 * React 的 key 只在**同一父级的兄弟之间**参与比对，单根子元素的 key 变了也不会
 * 重挂载。结果是 status 永远是 `ok`、`has-image` 一直在，入场动画只在第一句播过
 * 一次，之后每句都是静止图（用户复测：「句图还是没有动画」）。
 * 交给父级 key 才会真的换句重挂载。
 */
export function PracticeImage({
  image,
  compact = false,
}: {
  image: ResolvedPracticeImage
  compact?: boolean
}) {
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading")
  if (status === "error") return null
  const slot = compact ? "fragment-word-image" : "full-sentence-image"
  return (
    <div
      key={image.url}
      className={`${slot}${status === "ok" ? " has-image" : " is-loading"}`}
      data-image-kind={image.kind}
    >
      {compact ? (
        /* `.fragment-word-image` 不是 position:relative，不能用 fill，
           交给 CSS 的 100%×100% + overflow:hidden 兜住圆角 */
        <Image
          key={image.url}
          src={image.url}
          alt=""
          width={960}
          height={540}
          sizes="300px"
          /*
            **必须 unoptimized**：整课预取（`lib/practice-image-prefetch`）拿的是
            CDN 上的原始地址；如果这里还走 `/_next/image?url=…&w=…` 改写，浏览器
            缓存键就不是同一个 URL —— 预取全白干，练到那句照样要等一次服务端往返。
            图本身已经是 960×540 的 webp（词图 20~40KB、句图 ~100KB），
            OSS 上传时就带了 immutable，直连比过一遍优化器更快。
          */
          unoptimized
          draggable={false}
          onLoad={() => setStatus("ok")}
          onError={() => setStatus("error")}
        />
      ) : (
        /* fill 需要定位父级：.full-sentence-image 自带 position: relative */
        <Image
          key={image.url}
          src={image.url}
          alt=""
          fill
          sizes="(max-width: 560px) 88vw, 480px"
          /* 同 compact 分支：不预取就白费，见上面的说明。 */
          unoptimized
          draggable={false}
          onLoad={() => setStatus("ok")}
          onError={() => setStatus("error")}
        />
      )}
    </div>
  )
}
