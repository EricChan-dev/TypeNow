/**
 * 教材同步课封面：无字场景图 + 代码叠加两行标题。
 *
 * 用法：
 *   npx tsx scripts/gen-textbook-title-covers.mts --text-test     # 不调 API，只把标题叠到本地图上验排版
 *   npx tsx scripts/gen-textbook-title-covers.mts --sample         # 生成 3 张样张（花钱）
 *   npx tsx scripts/gen-textbook-title-covers.mts --only=pep3      # 只跑指定样张
 *
 * ── 为什么标题要代码叠、不让模型画 ──────────────────────────────────────────
 *
 * 教材同步课的封面必须让用户一眼看出「哪个版本、哪一册」，所以标题是必备信息，
 * 不能像 `gen-textbook-covers.ts` 那样整幅禁字（那版出来的是通用课堂插画，
 * 人教版三上和冀教版三上长得一样，用户没法区分）。
 *
 * 但让 glm-image 直接画中文标题不可靠：实测会出错字、缺笔、乱码，且每张字体不同。
 * 所以分工是「模型只画无字场景，文字由 sharp 排版」——
 * 这样几十上百张图的字体、字号、描边、位置完全一致，且永远不会写错字。
 *
 * ── 标题的两行结构 ──────────────────────────────────────────────────────────
 *
 *   第一行：年级 + 册次        （三年级上册 / 选择性必修 第三册）
 *   第二行：版本 + 子系列      （人教版·PEP课本 / 冀教版（一年级起点））
 *
 * 第一行给「我在学哪一册」，第二行给「这是哪套书」——按用户的识别顺序排。
 *
 * ── 与旧管线的关系 ──────────────────────────────────────────────────────────
 *
 * 不写库、不动 public/、不碰 courses.cover_url。产物只落 .covers-build/title-covers/，
 * 供人工比对后另开脚本放量。
 */

import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { config as loadEnv } from "dotenv"

// .mts 是 ESM 作用域，没有 __dirname，用 import.meta.dirname（Node 20.11+）
const ROOT = path.join(import.meta.dirname, "..")
loadEnv({ path: path.join(ROOT, ".env.local") })

const OUT_DIR = path.join(ROOT, ".covers-build", "title-covers")
const IMAGE_URL = "https://open.bigmodel.cn/api/paas/v4/images/generations"
const IMAGE_MODEL = "glm-image"

/** 目标画幅：课程卡是横向 3:2，所以出图与成品都按 3:2，不做竖版居中裁剪。 */
const W = 1440
const H = 960

// sharp 不是本仓库的直接依赖，它随 next 被提升进 .pnpm；必须借 next 的解析路径再 require。
// （不能写成 require(next/package.json)("sharp")——那会返回 package.json 对象，不是 require 函数。）
const anchor = createRequire(path.join(ROOT, "scripts", ".resolve-anchor.cjs"))
const sharpPath = anchor.resolve("sharp", { paths: [path.dirname(anchor.resolve("next/package.json"))] })
const sharp = anchor(sharpPath) as typeof import("sharp")

// ─── 画风（对齐参考图：明亮卡通矢量 + 饱和暖色）─────────────────────────────
const STYLE =
  "明亮友好的卡通矢量插画风格，饱和的暖色调（天蓝、草绿、暖橙、砖红），" +
  "干净利落的深色轮廓线，平涂上色加简单光影，造型圆润可爱，细节适度不要繁杂，" +
  "整体像儿童教育类 App 的横幅插画，画面明快、积极、有亲和力"

/** 画面里不许出现文字：标题由代码叠加，画面自带文字会重复且常常是乱码。 */
const NO_TEXT =
  "画面中不出现任何文字、字母、数字、汉字、招牌、板书、卡片文字、书页文字、水印或logo，" +
  "黑板、白板、书本、纸张、屏幕一律为空白或只有无法辨认的抽象横线"

const NEGATIVE =
  "文字, 汉字, 字母, 数字, 标题, 招牌, 板书, 卡片文字, 书页文字, 乱码, 水印, logo, 商标, 二维码, " +
  "多余手指, 畸形的手, 肢体错位, 双头, 低分辨率, 模糊, 噪点, 过曝, 写实摄影, 3D渲染, 阴暗压抑"

/**
 * 学段决定「画面里是谁」。
 *
 * 为什么必须分层：高中选择性必修用小学生课堂图，错的不是画风而是年龄——
 * 参考图那种小学场景直接套到高中、中职会显得不专业。
 */
type Stage = "primary" | "junior" | "senior" | "vocational"

const STAGE_SCENE: Record<Stage, string> = {
  primary:
    "场景是明亮的小学校园：操场、教学楼、花坛、黑板前的教室，人物是小学生（约 8-11 岁），" +
    "背着书包、举手、读书或和同学一起走，气氛活泼",
  junior:
    "场景是初中校园：教室、图书馆、社团活动角、城市街景，人物是初中生（约 12-15 岁），" +
    "穿校服、讨论、做实验、打篮球，气氛有活力",
  senior:
    "场景是高中校园：自习室、图书馆书架间、讨论桌、安静的走廊，人物是高中生或青年（约 16-18 岁），" +
    "专注阅读、做题、小组讨论，气氛沉静而有目标感",
  vocational:
    "场景是职业学校实训室：实训台、机房、工具墙、模拟工作台，人物是职校学生（约 16-19 岁），" +
    "动手操作、协作检修，气氛专业务实",
}

/**
 * 批量出图用的场景池。
 *
 * 为什么要有池子而不是每门课手写场景：教材同步课一个版本就是 8-12 册，
 * 手写 100 条场景既慢又容易串味。池子保证「同一学段内画面不重复、风格不跑偏」，
 * 再按年级和册次轮换，学生年龄/季节大致对得上（上册秋季开学、下册春季）。
 */
const SCENE_POOL: Record<Stage, string[]> = {
  primary: [
    "小学教室：三个孩子围在课桌边看同一本书，窗台上摆着绿植，窗外是秋天的校园",
    "小学楼道或教室门口：孩子们背着新书包陆续进教室，墙上贴着学生画作",
    "小学操场边缘：两个孩子在跑道上慢走聊天，远处同学在跳绳，天空很蓝",
    "小学阅读角：一个孩子盘腿坐在地垫上翻图画书，旁边书架上摆满绘本",
    "小学科学角：两个孩子观察桌上的植物和小模型，老师蹲在旁边讲解",
    "小学教室后排：两个孩子一起整理作业本，桌上摊开练习册和彩笔",
    "小学校园花坛边：三个孩子蹲着看花和昆虫，草地上有落叶",
    "小学黑板前：一个孩子踮脚擦黑板，另一个在整理讲台上的粉笔和书本",
    "小学图书角：孩子们排队借书，管理员在登记，阳光从窗口斜射进来",
    "小学美术课：孩子们围在长桌旁画画，桌上颜料和画笔散落，墙上贴满作品",
    "小学运动会：孩子们在跑道边加油，横幅和彩旗在风里飘（横幅上不要字）",
    "小学放学路队：孩子们背着书包在校门口排队，家长在远处等候",
  ],
  junior: [
    "初中教室：四人小组围桌讨论，桌上是摊开的课本和笔记本",
    "初中实验室：两名学生戴护目镜做简单实验，老师在旁记录",
    "初中图书馆：学生站在书架间找书，抱着几本走向阅览桌",
    "初中操场：几个学生在打篮球，场边有人坐着看书",
    "初中走廊：学生抱着作业本快步走过，墙上是社团海报（海报上不要字）",
    "初中英语角：学生两两对话，手里拿着单词卡（卡片上不要字）",
  ],
  senior: [
    "高中自习室：学生在成排课桌前安静做题，窗外是傍晚的校园",
    "高中图书馆：学生站在高书架前查阅资料，桌上摊开笔记本",
    "高中讨论桌：三名学生围坐讨论题目，白板上有推导（白板上不要字）",
    "高中走廊：学生靠窗读书，阳光落在书页上",
    "高中实验室：学生操作仪器记录数据，桌上是烧杯和记录表",
    "高中毕业班教室：黑板上方挂着倒计时牌（牌上不要字），学生在埋头复习",
  ],
  vocational: [
    "职校实训室：两名学生协作检修设备，桌上摆着工具和零件",
    "职校机房：学生对着屏幕操作，桌上放着线路板和手册（屏幕上不要字）",
    "职校工作台：学生戴手套操作工具，墙上挂着工具架",
    "职校车间：学生在设备旁记录参数，穿工装戴护具",
  ],
}

/** 稳定散列：同一门课每次都落到同一个场景，重跑不会换画面。 */
function hashOf(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return h
}

/** 按年级/册次/课程 id 从池子里取一个场景，避免同年级不同版本撞同一张图。 */
function autoScene(title: string, stage: Stage, id: string, used?: Set<string>): string {
  const pool = SCENE_POOL[stage]
  const g = title.match(/([一二三四五六七八九])年级/)
  const grade = g ? "一二三四五六七八九".indexOf(g[1]) : 0
  const term = /下册/.test(title) ? 1 : 0
  let idx = (grade * 2 + term + hashOf(id)) % pool.length
  // 一批里画面不许重样：撞了就往后挪，挪一圈总有空位（池子 12 条，单批远小于 12）。
  if (used) {
    for (let k = 0; k < pool.length && used.has(pool[idx]); k++) idx = (idx + 1) % pool.length
    used.add(pool[idx])
  }
  return pool[idx]
}

interface Sample {
  key: string
  /** 线上真实课程标题（用来验证解析规则，不是编的） */
  title: string
  /** 这门课的画面主题 */
  scene: string
  stage: Stage
}

const SAMPLES: Sample[] = [
  {
    key: "pep3",
    title: "【人教版】三年级上册【2026版课本同步】",
    scene: "小学英语课堂：三位小学生在黑板前互动，一个举手发言，窗外是晴天和教学楼",
    stage: "primary",
  },
  {
    key: "pep-xb3",
    title: "【人教版】高中年级选择性必修 第三册【2026版课本同步】",
    scene: "高中生在图书馆长桌前小组讨论，桌上摊开笔记本，背景是成排书架和窗外校园",
    stage: "senior",
  },
  {
    key: "eec",
    title: "【EEC版】三年级上册【2026版课本同步】",
    scene: "小学教室的一角：两个学生一起看一本摊开的图画书，旁边有绿植和彩色文具",
    stage: "primary",
  },
  // 下面两条是同一出版社的两套书（三年级起点 / 一年级起点），
  // 用来验证「两套书不能混」：标题第二行必须保住「一年级起点」这个标记。
  {
    key: "jj3",
    title: "【冀教版】三年级上册【2026版课本同步】",
    scene: "小学三年级课堂：两个孩子在课桌前做手工，桌上放着彩纸和胶棒，墙上贴着学生作品",
    stage: "primary",
  },
  {
    key: "jj-yq5",
    title: "【冀教版（一年级起点）】五年级下册【2026版课本同步】",
    scene: "小学五年级教室：一名女生站在讲台前朗读，台下两个同学听并记笔记，黑板槽里有粉笔",
    stage: "primary",
  },
]

// ─── 标题解析 ────────────────────────────────────────────────────────────────

const CN = "一二三四五六七八九"

/** 从标题里剥出【】里的版本名与括号里的子系列。 */
function versionParts(title: string): string {
  // 批次标记不是版本名。有的源标题少了开头的「【」（实测：
  // 「人教版】一年级上册【新起点版课本同步】【单词】」），只取第一个括号会把
  // 「新起点版课本同步」当成出版社印到封面上。
  const isBatch = (s: string) =>
    /\d{4}\s*版/.test(s) || /(?:课本同步|同步|单词|词汇|练习|试卷)/.test(s)
  const brackets = [...title.matchAll(/【([^】]+)】/g)].map((m) => m[1].trim())
  const hit = brackets.find((b) => b && !isBatch(b))
  if (hit) return hit
  // 兜底：残缺写法里第一个「】」之前那段（「人教版】…」→「人教版」）
  const head = title.split("】")[0].replace(/^【/, "").trim()
  if (head && !isBatch(head)) return head
  return "教材同步"
}

const NUM = "一二三四五"

/**
 * 把「必修 第二册」「必修四」「选必3」统一成「必修四」「选择性必修三」。
 *
 * 源标题里这些写法是混着来的：人教版写「高中必修四」，沪外教版写「高中年级必修 第二册」。
 * 不归一化，同一个版本在封面上会出现两套格式，列表里看着像两种不同的课。
 */
function normalizeVolume(raw: string): string {
  const m = raw.match(/(选择性必修|选必|必修)\s*第?\s*([一二三四五12345])\s*册?/)
  if (!m) return raw.replace(/\s+/g, " ").trim()
  const kind = m[1] === "选必" ? "选择性必修" : m[1]
  const n = /\d/.test(m[2]) ? (NUM[Number(m[2]) - 1] ?? m[2]) : m[2]
  return `${kind}${n}`
}

/**
 * 第一行：年级 + 册次。
 *
 * 年级取标题里**最后一个**「X年级」，理由同 match-textbook-books.mjs：
 * 「冀教版（一年级起点）五年级下册」按第一个读会变成一年级。
 */
function gradeTerm(title: string): string {
  const t = title.replace(/【[^】]*】/g, " ").replace(/[（(][^）)]*[）)]/g, " ")
  const terms = t.match(/(?:选择性必修|选必)\s*第?\s*[一二三四五12345]\s*册?/)?.[0]
  if (terms) return normalizeVolume(terms)
  // 高中常规必修：源标题里「高中必修四」和「高中年级必修 第二册」两种写法混着来。
  const required = t.match(/必修\s*第?\s*[一二三四五12345]\s*册?/)?.[0]
  if (required) return normalizeVolume(required)
  const grades = [...t.matchAll(/([一二三四五六七八九]|\d)\s*年级/g)]
  if (grades.length) {
    const raw = grades[grades.length - 1][1]
    // 标题里写阿拉伯数字的（少数课程包来源）要转回中文——封面上「三年级上册」比「3年级上册」自然
    const n = /\d/.test(raw) ? (CN[Number(raw) - 1] ?? raw) : raw
    const volume = /下册|下$/.test(t) ? "下册" : /全一册/.test(t) ? "全一册" : "上册"
    return `${n}年级${volume}`
  }
  return t.trim().slice(0, 12) || "教材同步"
}

/**
 * 第二行：版本 + 子系列。
 *
 * 「一年级起点」这类标记必须留在标题上——冀教版教材同步与冀教版（一年级起点）
 * 是两套不同的书，封面长得一样就等于没区分。
 */
function versionLine(title: string): string {
  const base = versionParts(title)
  const startPoint = /五四制|五[·•.]?四学制/.test(title)
    ? "五四制"
    : /一年级起点|一起点|一年级起/.test(title)
      ? "一年级起点"
      : /三年级起点|三起点|三年级起/.test(title)
        ? "三年级起点"
        : // 人教新起点是和 PEP（三年级起点）并行的另一套书，不标出来会与 PEP 混成一张封面
          /新起点/.test(title)
          ? "新起点"
          : ""
  // 只剥掉下面会自己补回去的起点标记；其余括号要保留——
  // 「教科版（EEC学院）」的（EEC学院）是这套书的真名，全剥掉就只剩「教科版」，与普通教科版混成一门。
  const name = base
    .replace(/[（(](?:一年级起点|三年级起点|一起点|三起点|五四制|五[·•.]?四学制)[）)]/g, "")
    // 主编不能整段扔掉：外研社版就有陈琳/孙有中/刘兆义/桂诗春等 6 个主编系列，
    // 全丢掉等于把 6 套不同的书做成同一张封面（实测会撞成「外研社版」×15）。
    // 压成「·陈琳主编」既保留区分，又不至于像「（主编：龚亚夫&鲁宗干）」那样排成乱码。
    .replace(/[（(]\s*主编[:：]\s*([^）)]+?)\s*[）)]/g, (_m, names: string) => {
      const list = names.split(/[&、,，]/).map((x) => x.trim()).filter(Boolean)
      return `·${list[0]}${list.length > 1 ? "等" : ""}主编`
    })
    .trim()
  return startPoint ? `${name}（${startPoint}）` : name
}

/** 把标题切成两行；行长超过 9 个字时压字号，避免溢出版心。 */
function titleLines(title: string): { line1: string; line2: string } {
  return { line1: gradeTerm(title), line2: versionLine(title) }
}

// ─── 文字排版（代码叠字）────────────────────────────────────────────────────

/** 中文字体候选：macOS 自带，按可用性降级。 */
const FONT_STACK = "'Hiragino Sans GB','STHeiti','Heiti SC','PingFang SC','Microsoft YaHei',sans-serif"

function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

/** 字号按行长自适应：第一行最宽，第二行略小。 */
function fitFont(text: string, base: number, maxWidth: number): number {
  // 中文按 1em 估宽，英文/数字按 0.55em
  const weight = [...text].reduce((a, ch) => a + (/[\x00-\x7F]/.test(ch) ? 0.56 : 1), 0)
  return Math.min(base, Math.floor(maxWidth / Math.max(weight, 1)))
}

/**
 * 两行标题图层。
 *
 * 参考图的做法是「白字 + 深蓝粗描边」，靠描边保证在任意背景上都读得清，
 * 所以这里不铺半透明黑条——那会破坏插画的明亮感。
 *
 * 实现上刻意**不用 SVG 滤镜**（feDropShadow / feGaussianBlur）：
 * librsvg 对滤镜支持不稳，实测把描边渲染成了大片糊状色块。
 * 改成「三层纯文字叠加」，每层都是 librsvg 稳定支持的 fill/stroke：
 *   1. 阴影层：同色深蓝、放大偏移，做出下沉感；
 *   2. 轮廓层：深蓝实心 + 粗描边，形成外圈；
 *   3. 文字层：纯白填充，压在上面。
 * 也不用 paint-order——它同样支持不完整，靠层叠顺序代替。
 */
function titleSvg(line1: string, line2: string): string {
  // 版心留宽一点：「选择性必修 第三册」这种长标题按 W-160 算会几乎顶到左右边缘
  const maxWidth = W - 280
  const f1 = fitFont(line1, 128, maxWidth)
  const f2 = fitFont(line2, 92, maxWidth)
  const y1 = 176
  const y2 = y1 + Math.round(f1 * 0.34) + Math.round(f2 * 0.86)

  /** 一行的三层：阴影 / 轮廓 / 白字。outline 是最终可见的描边厚度。 */
  const line = (text: string, size: number, y: number) => {
    const outline = Math.max(8, Math.round(size * 0.11))
    const t = escapeXml(text)
    return [
      `<text x="${W / 2}" y="${y + Math.round(size * 0.08)}" font-family="${FONT_STACK}" font-size="${size}" font-weight="bold" text-anchor="middle" fill="#0b2545" fill-opacity="0.32" stroke="#0b2545" stroke-opacity="0.32" stroke-width="${outline * 2}" stroke-linejoin="round">${t}</text>`,
      `<text x="${W / 2}" y="${y}" font-family="${FONT_STACK}" font-size="${size}" font-weight="bold" text-anchor="middle" fill="#1b3f7a" stroke="#1b3f7a" stroke-width="${outline * 2}" stroke-linejoin="round">${t}</text>`,
      `<text x="${W / 2}" y="${y}" font-family="${FONT_STACK}" font-size="${size}" font-weight="bold" text-anchor="middle" fill="#ffffff" stroke="#ffffff" stroke-width="1">${t}</text>`,
    ].join("\n    ")
  }

  return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    ${line(line1, f1, y1)}
    ${line(line2, f2, y2)}
</svg>`
}

/**
 * 叠字：底图按 3:2 铺满，再叠标题。
 *
 * 顶部不加遮罩——参考图那种白字描边在明亮插画上依然清楚，
 * 加渐变会让整批图发灰，和「明快」的目标冲突。
 */
async function compose(base: Buffer, line1: string, line2: string): Promise<Buffer> {
  const scene = await sharp(base)
    .resize(W, H, { fit: "cover", position: "centre" })
    .toBuffer()
  return sharp(scene)
    .composite([{ input: Buffer.from(titleSvg(line1, line2)), top: 0, left: 0 }])
    .webp({ quality: 88 })
    .toBuffer()
}

// ─── 出图 ────────────────────────────────────────────────────────────────────

function zhipuKey(): string {
  const key = process.env.ZHIPU_API_KEY?.trim()
  if (!key) throw new Error("在 .env.local 里找不到 ZHIPU_API_KEY")
  return key
}

// ── PIXEL 生图平台（agent3.shyfai.cn，OpenAI 兼容线）────────────────────────
// keys/pic_api.txt 末尾的 JSON 里带 OPENAI_API_KEY（平台 Key）。
const PIXEL_BASE = (process.env.PIXEL_BASE ?? "https://agent3.shyfai.cn").replace(/\/+$/, "")
const PIXEL_MODEL = process.env.PIXEL_MODEL ?? "gpt-image-2"
// 平台实测可用尺寸不含 1440x960，用同为 3:2 的 1536x1024，compose 会等比铺进画布。
const PIXEL_SIZE = process.env.PIXEL_SIZE ?? "1536x1024"

function pixelKey(): string {
  const raw = fs.readFileSync(path.join(ROOT, "keys/pic_api.txt"), "utf8")
  const m = raw.match(/\{[^{}]*OPENAI_API_KEY[^{}]*\}/)
  if (!m) throw new Error("keys/pic_api.txt 里找不到 OPENAI_API_KEY JSON")
  const key = JSON.parse(m[0].replace(/,(?=\s*})/g, "")).OPENAI_API_KEY?.trim()
  if (!key) throw new Error("pic_api.txt JSON 里 OPENAI_API_KEY 为空")
  return key
}

/** PIXEL 平台不支持 negative_prompt 参数，负面词拼进提示词。 */
function pixelPrompt(s: Sample): string {
  return `${scenePrompt(s)} 画面中严禁出现：${NEGATIVE}。`
}

// COVER_CDN_KEY=1 → 用 keys/cdn_key.txt 的 key 走平台直传我们 CDN（交付慢 ~78s/张）；
// 不设 → 普通模式，平台返回自己的资产地址（快 ~25s/张）。
function coverCdnKey(): string | null {
  const v = process.env.COVER_CDN_KEY?.trim()
  if (!v) return null
  if (v !== "1") return v
  return fs.readFileSync(path.join(ROOT, "keys/cdn_key.txt"), "utf8").trim() || null
}

async function pixelPoll(statusUrl: string): Promise<string> {
  const auth = { Authorization: `Bearer ${pixelKey()}` }
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 6000))
    const res = await fetch(statusUrl, { headers: auth, signal: AbortSignal.timeout(20_000) })
    const json: any = await res.json().catch(() => null)
    const status = String(json?.status ?? "")
    if (status === "completed") {
      const url = json?.data?.[0]?.url ?? json?.url
      if (typeof url === "string" && url) return url
      throw new Error(`任务完成但无图：${JSON.stringify(json).slice(0, 160)}`)
    }
    if (status === "failed" || status === "cancelled") {
      throw new Error(`任务 ${status} ${JSON.stringify(json?.error ?? {}).slice(0, 140)}`)
    }
  }
  throw new Error("轮询超时（180s）任务未完成")
}

async function pixelGen(s: Sample): Promise<Buffer> {
  const cdnKey = coverCdnKey()
  const body: Record<string, unknown> = {
    model: PIXEL_MODEL,
    prompt: pixelPrompt(s),
    n: 1,
    size: PIXEL_SIZE,
    response_format: "url",
    client_reference: `cover-${hashOf(s.key + s.scene)}`,
  }
  if (cdnKey) body.cdn_key = cdnKey
  let lastErr: Error | null = null
  for (let attempt = 0; attempt < 3; attempt++) {
    const t0 = Date.now()
    try {
      const res = await fetch(`${PIXEL_BASE}/v1/images/generations`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${pixelKey()}`,
          "Content-Type": "application/json",
          // 幂等键 = 前缀 + 内容 hash：同内容重试/重跑平台复用原任务不重复计费
          "Idempotency-Key": `covgen-${hashOf(s.key + s.scene)}-${attempt ? "r" + attempt : "a"}`,
        },
        body: JSON.stringify(body),
        // cdn_key 交付模式实测 ~103s/张（生成 ~25s + 交付 ~78s），给足 240s
        signal: AbortSignal.timeout(cdnKey ? 240_000 : 150_000),
      })
      const text = await res.text()
      if (!res.ok) throw new Error(`HTTP ${res.status} ${text.slice(0, 160)}`)
      const json: any = JSON.parse(text)
      const status = String(json?.status ?? "")
      let url: string | undefined = json?.data?.[0]?.url
      if (status && status !== "completed") {
        // 202 / queued 受理态：用服务端原样给的 status_url 轮询
        const raw =
          (typeof json?.status_url === "string" && json.status_url) ||
          (typeof json?.poll_url === "string" && json.poll_url) ||
          (typeof json?.request_id === "string" && json.request_id ? `/v1/images/tasks/${json.request_id}` : "")
        if (!raw) throw new Error(`受理但缺 status_url：${text.slice(0, 160)}`)
        url = await pixelPoll(raw.startsWith("http") ? raw : `${PIXEL_BASE}${raw}`)
      }
      if (!url) throw new Error(`响应无图地址：${text.slice(0, 160)}`)
      const img = await fetch(url, { signal: AbortSignal.timeout(120_000) })
      if (!img.ok) throw new Error(`下载图片失败 HTTP ${img.status}`)
      return Buffer.from(await img.arrayBuffer())
    } catch (e) {
      // 平台偶发 477（上游失败/审核误伤）与超时：退避重试
      lastErr = e as Error
      console.log(`  pixel 重试 ${attempt + 1}/3（${((Date.now() - t0) / 1000).toFixed(0)}s）：${lastErr.message.slice(0, 120)}`)
      await new Promise((r) => setTimeout(r, 3000))
    }
  }
  throw lastErr ?? new Error("pixel 生成失败")
}

/** 场景描述交给模型前先去掉标题文字：「【人教版】…【2026版课本同步】」这种不能进画面。 */
function scenePrompt(s: Sample): string {
  return (
    `${STYLE}。画面内容：${s.scene}。${STAGE_SCENE[s.stage]}。` +
    `横向构图，主体占据画面中下部主要面积，画面上方留出较空的天光或背景区域（标题会叠在那里）。` +
    // 只写「上方留空」模型仍会把人物头顶顶到画面上沿，标题正好压在脸上（jj-yq5 就是脸被盖住）。
    // 所以这里给一条可度量的硬约束：上方三分之一禁止出现人脸和人物头部。
    `构图上，画面上方三分之一只放天空、墙面、窗帘、书架顶部这类平静背景，` +
    `人物的头部和脸部一律位于画面下半部分，任何头部都不许进入画面上沿三分之一。` +
    `${NO_TEXT}。`
  )
}

async function genScene(s: Sample): Promise<Buffer> {
  // COVER_IMAGE_PROVIDER=pixel 走生图平台；默认仍走智谱 glm-image
  if (process.env.COVER_IMAGE_PROVIDER === "pixel") return pixelGen(s)
  const res = await fetch(IMAGE_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${zhipuKey()}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: IMAGE_MODEL,
      prompt: scenePrompt(s),
      negative_prompt: NEGATIVE,
      size: `${W}x${H}`,
      watermark_enabled: false,
    }),
    signal: AbortSignal.timeout(180_000),
  })
  const json: any = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`HTTP ${res.status} ${JSON.stringify(json).slice(0, 200)}`)
  const url = json?.data?.[0]?.url
  if (!url) throw new Error(`响应无图地址：${JSON.stringify(json).slice(0, 200)}`)
  const img = await fetch(url, { signal: AbortSignal.timeout(120_000) })
  if (!img.ok) throw new Error(`下载图片失败 HTTP ${img.status}`)
  return Buffer.from(await img.arrayBuffer())
}

/**
 * 拼一张联系表（contact sheet）：把一批成品缩略排成网格，一眼看完整批的一致性。
 * 逐张点开看图太慢，批量审图必须先有这张总览。
 */
async function buildSheet(files: string[], outFile: string, cols = 4): Promise<number> {
  const cellW = 460
  const cellH = Math.round((cellW * H) / W)
  const rows = Math.ceil(files.length / cols)
  const gap = 16
  const tiles = await Promise.all(
    files.map(async (f) => ({
      input: await sharp(f).resize(cellW, cellH, { fit: "cover" }).toBuffer(),
      left: 0,
      top: 0,
    })),
  )
  tiles.forEach((t, i) => {
    t.left = gap + (i % cols) * (cellW + gap)
    t.top = gap + Math.floor(i / cols) * (cellH + gap)
  })
  await sharp({
    create: {
      width: gap + cols * (cellW + gap),
      height: gap + rows * (cellH + gap),
      channels: 3,
      background: { r: 244, g: 246, b: 249 },
    },
  })
    .composite(tiles)
    .webp({ quality: 88 })
    .toFile(outFile)
  return files.length
}

interface BatchItem {
  id: string
  title: string
  stage?: Stage
  scene?: string
}

async function main() {
  const argv = process.argv.slice(2)
  const TEXT_TEST = argv.includes("--text-test")
  const RETEXT = argv.includes("--retext")
  const SAMPLE = argv.includes("--sample")
  const FORCE = argv.includes("--force")
  const SHEET = argv.includes("--sheet")
  const BATCH = argv.find((a) => a.startsWith("--batch="))?.slice("--batch=".length)
  const ONLY = argv.find((a) => a.startsWith("--only="))?.slice("--only=".length)

  fs.mkdirSync(OUT_DIR, { recursive: true })

  if (SHEET) {
    // 和 --batch 一起用时只看这一批，否则把目录里所有成品拼进去（样张会混进来）。
    const batchIds = BATCH
      ? (JSON.parse(fs.readFileSync(path.resolve(ROOT, BATCH), "utf8")) as BatchItem[]).map((x) => x.id)
      : null
    const files = fs
      .readdirSync(OUT_DIR)
      .filter((f) => f.startsWith("cover-") && f.endsWith(".webp"))
      .filter((f) => !batchIds || batchIds.includes(f.slice("cover-".length, -".webp".length)))
      .sort((a, b) =>
        batchIds
          ? batchIds.indexOf(a.slice("cover-".length, -".webp".length)) -
            batchIds.indexOf(b.slice("cover-".length, -".webp".length))
          : a.localeCompare(b),
      )
      .map((f) => path.join(OUT_DIR, f))
    const out = path.join(OUT_DIR, batchIds ? "sheet-batch.webp" : "sheet.webp")
    const n = await buildSheet(files, out)
    console.log(`联系表 ${n} 张 → ${path.relative(ROOT, out)}`)
    return
  }

  // 批量：读一份 {id,title,stage?} 清单，逐门出图。清单来自线上接口导出，
  // 不再依赖数据库连接（本机 3306 不可达）。
  if (BATCH) {
    const items: BatchItem[] = JSON.parse(fs.readFileSync(path.resolve(ROOT, BATCH), "utf8"))
    const list = ONLY ? items.filter((x) => x.id === ONLY) : items
    console.log(`批量 ${list.length} 门（清单共 ${items.length}）`)
    if (argv.includes("--plan")) {
      // 出图前先把配文全列出来核对：错一个字，图就废一张。
      const planned = new Set<string>()
      for (const it of list) {
        const { line1, line2 } = titleLines(it.title)
        const stage: Stage = it.stage ?? "primary"
        const scene = it.scene ?? autoScene(it.title, stage, it.id, planned)
        console.log(`${line1} ｜ ${line2}\n    ← ${it.title}\n    ${scene.slice(0, 46)}…`)
      }
      return
    }
    let ok = 0
    const fails: string[] = []
    const planned = new Set<string>()
    // COVER_CONC>1 走并发池：pixel 平台实测 ≤200 socket 零失败（≥400 才连接重置）
    const conc = Math.max(1, Number(process.env.COVER_CONC ?? 1))
    const workOne = async (it: BatchItem, no: number) => {
      const { line1, line2 } = titleLines(it.title)
      const stage: Stage = it.stage ?? "primary"
      const scene = it.scene ?? autoScene(it.title, stage, it.id, planned)
      const sceneFile = path.join(OUT_DIR, `scene-${it.id}.webp`)
      const coverFile = path.join(OUT_DIR, `cover-${it.id}.webp`)
      try {
        if (!FORCE && fs.existsSync(coverFile)) {
          ok++
          console.log(`= [${no}] ${line1}｜${line2} 已有成品，跳过`)
          return
        }
        let sceneBuf: Buffer
        if (!FORCE && fs.existsSync(sceneFile)) {
          sceneBuf = fs.readFileSync(sceneFile)
        } else {
          const raw = await genScene({ key: it.id, title: it.title, scene, stage })
          sceneBuf = await sharp(raw).webp({ quality: 92 }).toBuffer()
          fs.writeFileSync(sceneFile, sceneBuf)
        }
        fs.writeFileSync(coverFile, await compose(sceneBuf, line1, line2))
        ok++
        console.log(`✓ [${no}/${list.length}] ${line1}｜${line2}`)
      } catch (e: any) {
        fails.push(`${it.title} ${e.message}`)
        console.error(`✗ [${no}/${list.length}] ${line1}｜${line2} ${e.message}`)
      }
    }
    if (conc === 1) {
      let no = 0
      for (const it of list) {
        await workOne(it, ++no)
        if (!fs.existsSync(path.join(OUT_DIR, `scene-${it.id}.webp`))) {
          // 串行模式下保留节流，避免打进限流窗口
          await new Promise((r) => setTimeout(r, Number(process.env.GEN_IMAGE_INTERVAL_MS ?? 8000)))
        }
      }
    } else {
      console.log(`并发 ${conc} 跑 ${list.length} 门`)
      let cursor = 0
      await Promise.all(
        Array.from({ length: Math.min(conc, list.length) }, async () => {
          while (true) {
            const i = cursor++
            if (i >= list.length) return
            await workOne(list[i], i + 1)
          }
        })
      )
    }
    console.log(`完成 ${ok}/${list.length}${fails.length ? `，失败 ${fails.length}` : ""}`)
    if (fails.length) console.log(fails.map((f) => `  - ${f}`).join("\n"))
    return
  }

  // 只重排版：复用已生成的无字场景图，不重新调图像 API。
  // 调字体、字号、位置时全靠这条路，避免每次改版都花钱重画。
  if (RETEXT) {
    for (const s of SAMPLES.filter((x) => !ONLY || x.key === ONLY)) {
      const sceneFile = path.join(OUT_DIR, `scene-${s.key}.webp`)
      if (!fs.existsSync(sceneFile)) {
        console.log(`- ${s.key} 无场景图，跳过（先跑 --sample）`)
        continue
      }
      const { line1, line2 } = titleLines(s.title)
      const out = await compose(fs.readFileSync(sceneFile), line1, line2)
      const file = path.join(OUT_DIR, `cover-${s.key}.webp`)
      fs.writeFileSync(file, out)
      console.log(`${s.key}: 「${line1}」/「${line2}」 → ${path.relative(ROOT, file)}`)
    }
    return
  }

  if (TEXT_TEST) {
    // 免费验证排版：拿本地已有的封面当底图，只看字的位置/字重/描边对不对。
    const dir = path.join(ROOT, "public", "images", "courses")
    const base = path.join(dir, fs.readdirSync(dir).filter((f) => f.endsWith(".webp"))[0])
    for (const s of SAMPLES.filter((x) => !ONLY || x.key === ONLY)) {
      const { line1, line2 } = titleLines(s.title)
      const out = await compose(fs.readFileSync(base), line1, line2)
      const file = path.join(OUT_DIR, `text-${s.key}.webp`)
      fs.writeFileSync(file, out)
      console.log(`${s.key}: 「${line1}」/「${line2}」 → ${path.relative(ROOT, file)}`)
    }
    return
  }

  if (!SAMPLE) {
    for (const s of SAMPLES) {
      const { line1, line2 } = titleLines(s.title)
      console.log(`\n${s.key}  ${s.title}\n  标题：${line1} ｜ ${line2}\n  场景：${scenePrompt(s).slice(0, 90)}…`)
    }
    console.log("\n加 --text-test 验排版（免费）；加 --sample 出真实样张（花钱）")
    return
  }

  for (const s of SAMPLES.filter((x) => !ONLY || x.key === ONLY)) {
    const { line1, line2 } = titleLines(s.title)
    try {
      const scene = await genScene(s)
      fs.writeFileSync(path.join(OUT_DIR, `scene-${s.key}.webp`), await sharp(scene).webp({ quality: 92 }).toBuffer())
      const out = await compose(scene, line1, line2)
      const file = path.join(OUT_DIR, `cover-${s.key}.webp`)
      fs.writeFileSync(file, out)
      console.log(`✓ ${s.key}  ${line1} ｜ ${line2}  → ${path.relative(ROOT, file)}`)
      // 出图有节流要求，避免打进 1302 惩罚窗口
      await new Promise((r) => setTimeout(r, Number(process.env.GEN_IMAGE_INTERVAL_MS ?? 8000)))
    } catch (e: any) {
      console.error(`✗ ${s.key} ${e.message}`)
    }
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
