/**
 * 单词配图清单（静态）。
 *
 * ── 为什么是一张静态映射，而不是数据库表 ──────────────────────────────────────
 *
 * 生产库给本地开发账号的权限是「仅 DML、无 DDL」（见 docs/ops-server-notes.md），
 * 建不了新表；而这一批只有 100 多张，用静态清单最省事、也能一条 revert 回滚。
 * 接口字段固定为 `imageUrl`，将来换到 `content_images` 表时前端不用改。
 *
 * ── 图片从哪来（两批） ────────────────────────────────────────────────────────
 *
 * ① **本地 50 张**：智谱 `glm-image` 生成（0.1 元/张），风格是扁平卡通插画、
 *    深色粗描边、明亮纯色、浅色干净背景、画面无文字。源脚本 scripts/gen-sentence-images.ts，
 *    提示词是「一个具体画面」，形容词必须带对比参照物（否则画不出「短」「细」）。
 *    存在 `public/images/words/<word>.webp`。
 *
 * ② **CDN 54 张**：2026-10 从哇学社词图库复用（原 193 张，剔除解析垃圾 24、
 *    人名/专有名词 14、虚词与语气词 98，剩 57；其中 bag/share/pencil 本地已有，
 *    故新增 54）。原图 1024×576 JPG，转成与①同规格的 960×540 WebP(q82) 后传
 *    OSS `typenow-covers` 桶 `words/` 前缀，经 cdn.typenow.cn 出图 —— 所以第 100
 *    张之后不再占仓库体积。挑选脚本 `docs/waxueshe-compare/wax-word-curate.mjs`，
 *    转码上传 `docs/waxueshe-compare/wax-word-upload.mjs`。
 *
 * ── 规格与约定 ────────────────────────────────────────────────────────────────
 *
 * · 960×540 WebP（q82），单张约 20~40KB，一张图约等于一次首屏 JS 的 1/10；
 * · **按词去重**：一个词全站共用一张，句子再怎么复用都不增加成本；
 * · 只收「画得出来」的词。抽象名词（number/class/day）和虚词不配图 ——
 *   哇学社给 the 配了一碗苹果，那是装饰不是释义，我们不跟；
 * · 词条 key 一律小写；查词时先 normalize 再查表。
 *
 * ── 版权 ──────────────────────────────────────────────────────────────────────
 *
 * ②那批是哇学社资产（课件词图），法务结论出来前只做技术接入，是否对外上线另议。
 */

export interface WordImageRef {
  url: string;
  width: number;
  height: number;
}

/** 统一规格，省得每条都写一遍。 */
const W = 960
const H = 540

/** 词图 CDN 前缀（OSS `typenow-covers` 桶 `words/` 前缀，经 cdn.typenow.cn）。 */
const REMOTE_BASE = "https://cdn.typenow.cn/words"

/** word（小写） → 本地图片。文件名就是词本身，一眼能对上。 */
const FILES: Record<string, string> = {
  new: "new",
  book: "book",
  like: "like",
  bag: "bag",
  share: "share",
  nice: "nice",
  old: "old",
  toy: "toy",
  give: "give",
  fruit: "fruit",
  long: "long",
  bread: "bread",
  box: "box",
  friend: "friend",
  let: "let",
  put: "put",
  milk: "milk",
  ruler: "ruler",
  look: "look",
  happy: "happy",
  teacher: "teacher",
  pen: "pen",
  short: "short",
  big: "big",
  rice: "rice",
  desk: "desk",
  food: "food",
  eraser: "eraser",
  good: "good",
  much: "much",
  see: "see",
  eat: "eat",
  pencil: "pencil",
  yuan: "yuan",
  gift: "gift",
  many: "many",
  thin: "thin",
  touch: "touch",
  shelf: "shelf",
  meat: "meat",
  class: "class",
  home: "home",
  fat: "fat",
  sweet: "sweet",
  sister: "sister",
  body: "body",
  number: "number",
  day: "day",
  find: "find",
  paper: "paper",
}

/**
 * 2026-10 复用哇学社词图（CDN）。key 与文件名同名，加词只加一行。
 *
 * 顺序按「数字 → 人的称呼/动作 → 季节天气 → 食物 → 感受 → 学科地点」粗排，
 * 方便日后按教材单元往里补，没有功能含义。
 */
const REMOTE: readonly string[] = [
  "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty", "mum", "dad", "feet", "chameleons", "pandas", "run", "jump", "smile", "angry", "sad", "disappointed", "interesting", "quickly", "spring", "summer", "autumn", "winter", "morning", "wednesday", "cheese", "mooncakes", "jiaozi", "water", "maths", "history", "zoo", "danger", "mars", "america", "hainan", "white", "beautiful", "cap", "cat",
]

export const WORD_IMAGES: Record<string, WordImageRef> = Object.fromEntries([
  ...Object.entries(FILES).map(([word, file]) => [word, { url: `/images/words/${file}.webp`, width: W, height: H }] as const),
  ...REMOTE.map((word) => [word, { url: `${REMOTE_BASE}/${word}.webp`, width: W, height: H }] as const),
])

/**
 * 取某个词的配图地址；没有就返回 null。
 *
 * 返回 null 时**不要渲染占位块** —— 空占位比没有图更难看（这条是 WordDetailCard
 * 早先删掉 16:9 灰块时定下的，见该文件头注释）。
 */
export function getWordImage(word: string | null | undefined): string | null {
  const key = String(word ?? "").trim().toLowerCase()
  if (!key) return null
  return WORD_IMAGES[key]?.url ?? null
}

/** 供单测/审计：当前有多少个词有图。 */
export function wordImageCount(): number {
  return Object.keys(WORD_IMAGES).length
}
