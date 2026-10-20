/**
 * 逐课封面重做（glm-image + 烤中文标题 + OCR 校验）—— exam_prep / practical 共用。
 *
 * 背景：
 *   · 2026-10-13 用户要求重做应试考试里「油画风、模糊」的一批（成熟风、成年学习者）；
 *   · 2026-10-18 用户要求重做应试考试与实用英语里「不符合主题或内容」的封面。
 *     客观盘点：这两类 488 门课里，302 门的封面来自**免费模型 cogview-3-flash**
 *     （1248x832，脚本 gen-remaining-covers.ts 自己的注释都写「21 项里崩了 4 张」），
 *     另有 46 门干脆没有封面（显示渐变色卡）。所以这次按「来源」而不是靠肉眼挑：
 *     免费版 + 无封面 = 本次重做范围。
 *
 * 用法（--slot 决定分类，缺省 exam_prep，行为与旧版完全一致）：
 *   npx tsx scripts/gen-exam-covers.ts --slot=practical --step=state --ids=redo-ids.json
 *   npx tsx scripts/gen-exam-covers.ts --slot=practical --step=distill
 *   npx tsx scripts/gen-exam-covers.ts --slot=practical --step=images --limit=6   # 先小样验证再放量
 *   npx tsx scripts/gen-exam-covers.ts --slot=practical --step=report
 *   npx tsx scripts/gen-exam-covers.ts --slot=practical --step=compress --apply
 *   npx tsx scripts/gen-exam-covers.ts --slot=practical --step=apply --apply     # mysqldump 备份 + 写库
 *
 * 状态与 PNG 按槽位分开落盘（.covers-build/exam-covers-state.json / practical-covers-state.json），
 * 两个分类可以并行/先后跑而互不覆盖。
 *
 * OCR：/tmp/ocrtool/ocr（macOS Vision 版，源码见 docs/ops-cover-ocr.md）。
 * 输出格式必须是 `y=a..b h=h x=c..d w=w conf=k 文字`，与下方 parseOcr 一一对应。
 */

import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import { config as loadEnv } from "dotenv"
import { createConnection } from "mysql2/promise"
import { OTHER_VERSION_LABEL, versionLabel } from "@/lib/textbook-taxonomy"

const ROOT = path.join(__dirname, "..")
loadEnv({ path: path.join(ROOT, ".env.local") })

/** 由 --slot 决定本次处理哪个分类（缺省 exam_prep）。 */
const SLOT =
  process.argv.find((a) => a.startsWith("--slot="))?.slice("--slot=".length) ?? "exam_prep"
/** 不烤标题：只画场景。省掉 OCR 校验与返工，成本 = 课程数（每次 0.1 元）。 */
const NO_TITLE = process.argv.includes("--no-title")
/**
 * 每张之间的节流（毫秒）。默认 8s；遇到 1302「账户速率限制」时调大。
 * 2026-10-18 实测：两个进程并发跑会把账户打到 1302，之后单进程也会连续 429 ——
 * 所以节流必须可调，且**宁可慢也别把账户打进惩罚窗口**。
 */
const SLEEP_MS = Number(
  process.argv.find((a) => a.startsWith("--sleep-ms="))?.slice("--sleep-ms=".length) ?? 8000,
)
const SLOT_DIR = SLOT.replace(/_/g, "-")
const STATE_FILE = path.join(ROOT, ".covers-build", `${SLOT_DIR}-covers-state.json`)
const PNG_DIR = path.join(ROOT, ".covers-build", SLOT_DIR)
const WEB_DIR = path.join(ROOT, "public", "images", "courses")
const BACKUP_DIR = path.join(ROOT, "db-backup")

// sharp 走 next 的 optionalDependency 锚点（同 gen-course-covers.ts）
const cwdRequire = createRequire(path.join(ROOT, "scripts", ".resolve-anchor.cjs"))
const nextRequire = createRequire(cwdRequire.resolve("next/package.json"))
const sharpLib = nextRequire("sharp") as typeof import("sharp")

// ─── 模型与参数（与 school_sync / graded 同管线）─────────────────────────────
const IMAGE_URL = "https://open.bigmodel.cn/api/paas/v4/images/generations"
const IMAGE_MODEL = "glm-image"
const SIZE = "1440x960"
const OCR_TOOL = "/tmp/ocrtool/ocr"

/**
 * 槽位配置。
 *
 * 两类的**画面语言必须同源**（扁平矢量、平涂、铺满、无文字残留），差异只在
 * 人物与场景的真实语境：应试是图书馆/自习室，实用是咖啡馆/机场/会议室/街头。
 * 之前实用英语那批用的是免费模型 + 短提示词，风格与内容都飘了，所以这里
 * 显式写死「成年人在真实场景里用英语」。
 */
interface SlotConfig {
  label: string
  style: string
  leave: string
  tail: string
  distillSystem: string
  mains: Record<string, string>
  fallbackMain: string
  refine: [RegExp, string][]
  rescueScenes: string[]
  backupTag: string
  /** 按 sub_category_key 覆盖画面风格（实用英语「多风格但要切题」的落点）。 */
  stylesBySub?: Record<string, string>
  /**
   * 按 courseId 哈希在多个风格间轮换。
   *
   * 教材同步就是这么做的：现有 194 门课的封面本来就在 7 种风格间交替，
   * 同一屏列表看起来才有层次（`gen-textbook-covers.ts` 的原始设计）。
   * 新补的 228 张沿用同一套风格，才能「和教材封面保持一致」。
   */
  styleRotation?: string[]
  /**
   * 副标题取自教材版本（人教版/外研版…），不交给 DeepSeek 写内容词。
   * 教材封面的第二行本来就该是版本名，这是「和现有封面一致」的关键。
   */
  subFromVersion?: boolean
}

/** 应试考试：2026-10-13 定稿的「成熟风」，不要改动——已产出 104 张在用。 */
const EXAM_STYLE =
  "现代教育课程封面。扁平矢量插画风格，几何化造型，平涂上色，边缘干净利落。" +
  "配色明快而沉稳，以蓝、青、橙等中高饱和度色块搭配，画面饱满铺满整幅。" +
  "背景被具体的校园与学习场景元素填满：书架、课桌、台灯、云朵、树木、教学楼、几何装饰花纹铺满画面每个角落，" +
  "几乎没有大片纯色或白色空白。" +
  "主体人物是中学生、大学生或成年学习者，在图书馆、教室或书桌前专注学习，人物比例自然、造型大方，画面中不出现幼儿。"

/** 实用英语：成年人在真实生活/工作场景中使用英语。 */
const PRACTICAL_STYLE =
  "现代教育课程封面。扁平矢量插画风格，几何化造型，平涂上色，边缘干净利落。" +
  "配色明快温暖，以橙、青、蓝、绿等中高饱和度色块搭配，画面饱满铺满整幅。" +
  "背景被具体的生活与工作场景元素填满：咖啡馆吧台、行李箱、登机牌、会议桌、货架、地铁车厢、街角店铺、餐具、绿植、几何装饰花纹铺满画面每个角落，" +
  "几乎没有大片纯色或白色空白。" +
  "主体人物是成年学习者或职场人士，在真实场景里用英语交流（点单、登机、开会、购物、聊天），人物比例自然、造型大方，画面中不出现幼儿。"

/** 语法/词汇/经典教材这类「安静的学习场景」，不用生活场景的热闹构图。 */
const PRACTICAL_EDU_STYLE =
  "扁平矢量教育插画风格。几何化造型，平涂上色，边缘干净，配色沉稳明快（蓝、青、米白）。" +
  "场景是成年人的书桌、书架、自习室或咖啡馆一角，桌面有摊开的书本、笔记本、咖啡杯、绿植，画面铺满每个角落。" +
  "主体是成年学习者，姿态自然。画面中不出现任何文字。"

/**
 * 教材同步沿用的 7 种风格 —— 文案照抄 scripts/gen-textbook-covers.ts，
 * 因为现有 194 门课的封面就是这 7 种在轮换（用户要求「和教材封面保持一致」）。
 * 唯一调整：那边用 wanx 的负向词禁掉一切文字，这里要让模型**画上标题**，
 * 所以只保留「纸张/屏幕上的字必须是空白」这一条，标题另由 buildPrompt 指定。
 */
const TEXTBOOK_SCENE_HINT =
  "画面主体是中国的中小学生与老师在校园、教室或家里的日常学习场景，人物比例自然、造型大方。" +
  "画面中的纸张、书本、笔记本、试卷、白板、黑板、卡片、屏幕一律为空白，除标题外不出现其他文字。"

const TEXTBOOK_STYLES: string[] = [
  `扁平矢量插画风格，克制的几何形状，大面积纯色块，边缘干净利落，无描边、无渐变、无噪点。配色：深蓝灰作为主体底色，砖红与暖橙作为强调色，点缀少量米白。${TEXTBOOK_SCENE_HINT}`,
  `水彩手绘风格，湿画法水彩晕染，明显的粗纹水彩纸质感，笔触松弛，温暖治愈的绘本插画质感。配色：莫兰迪暖调，主色草木绿与米黄，暖砖红与淡粉点缀。${TEXTBOOK_SCENE_HINT}`,
  `美式漫画插画风格，清晰有力的黑色粗描边，平涂上色，干净的轮廓线，轻微的网点质感。配色：暖黄与青蓝的对比，米白背景。${TEXTBOOK_SCENE_HINT}`,
  `剪纸拼贴风格，多层纸片叠出立体层次，边缘有纸张裁切的手工感，表面有细微纸纹，投影清晰。配色：暖米黄纸底，砖红、芥末黄与深青的纸片。${TEXTBOOK_SCENE_HINT}`,
  `水粉厚涂插画风格，饱和而柔和的笔触，颜料叠加的厚重质感，边缘柔和不锐利，纸质底纹。配色：明亮的珊瑚橙、暖黄与湖蓝，深墨绿做暗部。${TEXTBOOK_SCENE_HINT}`,
  `双色调丝网印刷风格，只用两种专色叠印，粗颗粒质感，大面积负空间，图形化处理，极简而醒目。配色：深邃藏蓝与明亮橘黄双色。${TEXTBOOK_SCENE_HINT}`,
  `写实摄影风格，35mm 定焦镜头，柔和的自然光与浅景深，真实的材质与皮肤质感，低饱和度胶片色彩。画面干净、构图克制。人物为亚洲面孔的中国中小学生与老师。${TEXTBOOK_SCENE_HINT}`,
]

const SLOT_CONFIGS: Record<string, SlotConfig> = {
  exam_prep: {
    label: "应试考试",
    style: EXAM_STYLE,
    leave: "画面中为标题文字留出一片相对简洁开阔的区域，该区域内的背景元素较少。",
    tail: "除上述标题外，画面中不出现任何其他文字、字母或数字。",
    distillSystem: `你是英语应试课程封面的文案编辑。给定课程标题与考试类别，产出封面副标题（sub）和一句插画场景描述（scene）。主标题（main）已定，不要改。

要求：
- sub：0~10 个字，课程内容词，如「词汇精讲」「真题解析」「听力专项」「写作冲刺」「核心 1000 词」「冲分班」。课程就是整科综合课时返回空字符串。不要重复 main 的内容。
- scene：一句中文场景描述（30~60 字），用于应试英语课程封面插画。画面主体必须是中学生、大学生或成年学习者（绝不出现幼儿/小学生），在图书馆、自习室、教室或书桌前学习或思考，要包含人物动作，与课程内容呼应，各课程之间不同。绝对不能出现「书上的字」「黑板上的字」「写着字」；若出现书本/黑板/屏幕/试卷，必须明确说明是空白的。不要描述任何文字、字母、数字。

只输出 JSON 数组，每项 {"i": 序号, "sub": "...", "scene": "..."}，不要任何解释。`,
    /** 考试名主标题映射：sub_category_key → 封面主标题 */
    mains: {
      ielts_toefl: "雅思",
      cet_4_6: "四六级",
      pte: "PTE",
      gaokao: "高考英语",
      zhuan_sheng_ben: "专升本",
      zhongkao: "中考英语",
      postgraduate: "考研英语",
      degree_english: "学位英语",
      pet: "PET",
      tem_4_8: "专四专八",
      gre: "GRE",
      ket: "KET",
      toeic: "托业",
      fce: "FCE",
    },
    fallbackMain: "英语考试",
    /** 标题关键词优先级：比子类默认名更具体就用它 */
    refine: [
      [/托福/i, "托福"],
      [/雅思/i, "雅思"],
      [/六级/i, "六级"],
      [/四级|CET-?4/i, "四级"],
      [/考研/i, "考研英语"],
      [/专四专八|TEM/i, "专四专八"],
      [/学位英语/i, "学位英语"],
      [/专升本/i, "专升本"],
    ],
    rescueScenes: [
      "一名大学生在安静的图书馆长桌前翻阅摊开的书本，旁边放着背包和一杯饮品，周围是整齐的书架，光线柔和。",
      "一名中学生坐在明亮的窗边书桌前，双手捧着合上的书本思考，桌上放着笔袋和台灯，窗外是校园。",
      "两名成年学习者在自习室并肩复习，桌上摊着空白的笔记本，一人托腮思考，墙上挂着圆形挂钟。",
      "一名年轻人站在校园林荫道上，背着书包抬头看向远处的教学楼，手里抱着合上的书本，阳光透过树叶洒下。",
      "一名成年学习者坐在木质书桌前，双手交叠放在合上的书本上静静思考，桌上摆着一盏台灯和几只笔，室内光线温暖。",
    ],
    backupTag: "exam-glm",
  },
  practical: {
    label: "实用英语",
    style: PRACTICAL_STYLE,
    leave: "画面中为标题文字留出一片相对简洁开阔的区域，该区域内的背景元素较少。",
    tail: "除上述标题外，画面中不出现任何其他文字、字母或数字。",
    distillSystem: `你是英语实用口语/职场课程封面的文案编辑。给定课程标题与子类别，产出封面副标题（sub）和一句插画场景描述（scene）。主标题（main）已定，不要改。

要求：
- sub：0~10 个字，课程内容词，如「旅行应急」「点单会话」「职场邮件」「听力精练」「影视经典」「语法基础」。课程本身就是综合类时返回空字符串。不要重复 main 的内容。
- scene：一句中文场景描述（30~60 字），用于实用英语课程封面插画。画面主体必须是成年学习者或职场人士（绝不出现幼儿/小学生），在真实生活或工作场景中：咖啡馆点单、机场值机、会议室汇报、街头问路、超市购物、家中厨房、影院观影、旅行途中。要有具体动作与道具，与课程内容呼应，各课程之间不同。绝对不能出现「字幕」「屏幕上的字」「招牌上的字」「写着字」；若出现手机/菜单/招牌/屏幕，必须明确说明是空白的。不要描述任何文字、字母、数字。

只输出 JSON 数组，每项 {"i": 序号, "sub": "...", "scene": "..."}，不要任何解释。`,
    /** 子类 → 封面主标题。实用英语没有「考试名」，主标题就是内容方向。 */
    mains: {
      movies_stories: "影视英语",
      classic_textbooks: "经典教材",
      grammar_vocab: "语法词汇",
      listening_speaking: "听说训练",
      daily_oral: "日常口语",
      business_career: "商务职场",
      travel_english: "旅行英语",
    },
    fallbackMain: "实用英语",
    /** 实用英语不做「考试名替换」：主标题跟随子类，具体内容交给 sub。 */
    refine: [],
    stylesBySub: {
      // 影视类：电影感写实插画（青橙光影、剧照式构图），但必须原创绘制，不画已存在的影视角色/剧照
      movies_stories:
        "电影感写实插画风格。有明确方向的光影与冷暖对比（青橙调），构图像电影剧照，景深层次清楚，质感细腻。" +
        "主体是成年演员或角色化的成年人，处于剧情化的场景中（影院、夜晚街道、客厅、旅途），画面有故事感。" +
        "必须是原创插画，不出现任何已存在影视作品的角色、标志或剧照构图。",
      // 旅行类：旅行摄影质感
      travel_english:
        "旅行摄影质感插画。宽阔真实的风景与街景（机场、海边、古城街道、山脉、集市），自然明亮的光线，构图开阔，色彩通透。" +
        "人物是背包客或旅行中的成年人，比例自然。画面不出现任何招牌、路牌或屏幕上的文字。",
      // 商务职场：克制的扁平商务
      business_career:
        "现代扁平商务插画风格。几何化造型，平涂上色，配色以蓝、青、浅灰为主，克制干净。" +
        "办公元素：笔记本、图表、会议室、白板、咖啡杯，画面铺满但不杂乱。主体是职场人士。",
      // 语法/词汇/经典教材：安静的教育插画
      grammar_vocab: PRACTICAL_EDU_STYLE,
      classic_textbooks: PRACTICAL_EDU_STYLE,
    },
    rescueScenes: [
      "两名成年人在咖啡馆吧台前交谈，一人手持空白菜单，旁边放着咖啡杯与点心，背景是木质吧台和吊灯。",
      "一名职场人士拖着行李箱站在机场值机柜台前，手里拿着空白登机牌，身后是落地窗与起飞的飞机。",
      "三名成年人在明亮的会议室围坐讨论，桌面摊开空白文件与笔记本电脑，墙上是空白白板，窗外是城市天际线。",
      "一名成年人在街角花店前与店主交谈，手里提着购物袋，背景是店铺招牌与绿植，阳光明亮。",
      "一名成年人在家中厨房边做饭边朗读，台面上摆着空白食谱卡与餐具，窗外是傍晚的街景。",
    ],
    backupTag: "practical-glm",
  },
  /**
   * 教材同步（小学 1~6 / 初中 7~9 / 高中 / 中职）。
   *
   * 只做「没有封面的那批课」（228 门）。要求：与已有教材封面一致（7 种风格轮换）、
   * 且**图上要有标题**（一年级英语 / 人教版 这种两行式，与存量封面同一写法）。
   */
  school_sync: {
    label: "教材同步",
    style: TEXTBOOK_STYLES[0],
    styleRotation: TEXTBOOK_STYLES,
    leave: "画面中为标题文字留出一片相对简洁开阔的区域，该区域内的背景元素较少。",
    tail: "除上述标题外，画面中不出现任何其他文字、字母或数字。",
    subFromVersion: true,
    distillSystem: `你是中小学英语教材封面的插画编辑。给定课程标题与年级，产出一句插画场景描述（scene）。主标题与版本名已定，不要产出 sub，也不要改主标题。

要求：
- scene：一句中文场景描述（30~60 字），画面主体是中国的中小学生与老师，场景限定在校园、教室、家里书桌、操场等日常学习生活，构图要有具体动作与道具（如举手发言、朗读、翻书、指地图），与课程内容呼应，各课程之间不同。
- 绝对不能出现「书上的字」「黑板上的字」「屏幕上的字」「写着字」；若出现书本/黑板/屏幕/试卷，必须说明是空白的。
- 不要描述任何文字、字母、数字、教材封面元素。

只输出 JSON 数组，每项 {"i": 序号, "scene": "..."}，不要任何解释。`,
    /** 主标题：年级 + 英语 */
    mains: {
      grade_1: "一年级英语",
      grade_2: "二年级英语",
      grade_3: "三年级英语",
      grade_4: "四年级英语",
      grade_5: "五年级英语",
      grade_6: "六年级英语",
      grade_7: "七年级英语",
      grade_8: "八年级英语",
      grade_9: "九年级英语",
      high_school: "高中英语",
      vocational: "中职英语",
    },
    fallbackMain: "英语同步",
    refine: [],
    rescueScenes: [
      "两名小学生在明亮的教室里并肩朗读课本，桌上摊开空白的书本与铅笔盒，窗外是操场和树。",
      "一名老师在黑板前用手势讲解，黑板是空白的，几个学生举手回答，教室光线明亮温暖。",
      "一名中学生在家里书桌前写作业，台灯照亮桌面，桌上放着空白的本子和一杯牛奶，窗外是傍晚的楼群。",
      "三名小学生在校园长椅上一起看书讨论，其中一人指着摊开的空白书页，背景是教学楼与绿树。",
      "一名小学生背着书包走在校园小路上，抬头看向前方的教学楼，手里抱着一本合上的书，阳光透过树叶。",
    ],
    backupTag: "school-glm",
  },
}

function cfg(): SlotConfig {
  const c = SLOT_CONFIGS[SLOT]
  if (!c) {
    throw new Error(`未知 --slot=${SLOT}（可用: ${Object.keys(SLOT_CONFIGS).join(" | ")}）`)
  }
  return c
}

interface Item {
  courseId: string
  title: string
  subCategoryKey: string | null
  /** 教材版本（仅 school_sync 用）：pep / fltrp / yilin … */
  textbookVersion?: string | null
  slot: string
  main?: string
  sub?: string
  scene?: string
  gens?: number
  verdict?: string
  reason?: string
}

// ─── 工具函数 ──────────────────────────────────────────────────────────────

function zhipuKey(): string {
  const key = process.env.ZHIPU_API_KEY?.trim()
  if (!key) throw new Error("在 .env.local 里找不到 ZHIPU_API_KEY")
  return key
}

function deepseekKey(): string {
  const key = process.env.DEEPSEEK_API_KEY?.trim()
  if (!key) throw new Error("在 .env.local 里找不到 DEEPSEEK_API_KEY")
  return key
}

async function dbUrl(): Promise<string> {
  const m = fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").match(/^DATABASE_URL=(.+)$/m)
  if (!m) throw new Error("在 .env.local 里找不到 DATABASE_URL")
  // .env.local 里这一行是**带引号**的（DATABASE_URL="mysql://…"）。这里手工读文件而不是
  // 走 dotenv，所以必须自己去掉引号 —— 否则 new URL('"mysql://…"') 直接抛 Invalid URL，
  // 而报错位置在 mysql2 内部，看起来像连接配置问题（2026-10-18 踩过）。
  return m[1].trim().replace(/^["']|["']$/g, "")
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** FNV-1a 32 位哈希，按 courseId 稳定选取版式/配色 */
function h(cid: string, salt: string, n: number): number {
  let x = 0x811c9dc5
  for (let i = 0; i < cid.length; i++) x = Math.imul(x ^ cid.charCodeAt(i), 0x01000193) >>> 0
  for (let i = 0; i < salt.length; i++) x = Math.imul(x ^ salt.charCodeAt(i), 0x01000193) >>> 0
  return x % n
}

function seedMain(title: string, sub: string | null): string {
  for (const [re, name] of cfg().refine) if (re.test(title)) return name
  return (sub && cfg().mains[sub]) || cfg().fallbackMain
}

/** 版本名过滤：认不出（other）时返回空，宁可只写一行标题。 */
function cleanVersionLabel(key: string | null): string {
  const label = versionLabel(key)
  return label === OTHER_VERSION_LABEL ? "" : label
}

/** 按子类挑风格，缺省用槽位默认风格。 */
function styleFor(x: Item): string {
  const c = cfg()
  if (c.stylesBySub && x.subCategoryKey && c.stylesBySub[x.subCategoryKey]) {
    return c.stylesBySub[x.subCategoryKey]
  }
  if (c.styleRotation?.length) {
    return c.styleRotation[h(x.courseId, "STY", c.styleRotation.length)]
  }
  return c.style
}

function buildPrompt(x: Item): string {
  if (NO_TITLE) {
    // 不烤标题：只有「风格 + 场景 + 铺满 + 不要文字」四段。
    // 提示词越短越稳（gen-remaining-covers.ts 的实测结论），也省掉 OCR 返工。
    return `${styleFor(x)}主体：${x.scene}画面铺满全幅，主体占画面大部分。画面中不出现任何文字、字母、数字或标识。`
  }
  const main = x.main ?? ""
  const sub = x.sub ?? ""
  const label = sub ? `${main} ${sub}` : main

  const t = h(x.courseId, "T", 5)
  const c = h(x.courseId, "C", 5)
  const tilt = h(x.courseId, "R", 100) < 12

  let pos: string
  if (t === 0) {
    pos = `画面顶部（从上边缘往下约 3% 处）有一行醒目的大号中文标题「${label}」，字高约占画面高度的 19%，几乎横跨整幅、水平居中`
  } else if (t === 1 && sub) {
    pos = `画面上部有两行中文标题：第一行「${main}」字高约占画面高度的 18%，第二行「${sub}」字高约占画面高度的 12%，两行都水平居中，第二行整体比第一行略窄`
  } else if (t === 1) {
    pos = `画面上部（从上边缘往下约 15% 处）有一行中文标题「${label}」，字高约占画面高度的 18%，水平居中`
  } else if (t === 2) {
    pos = `画面中部偏上（从上边缘往下约 28% 处）有一行中文标题「${label}」，字高约占画面高度的 16%，水平居中`
  } else if (t === 3 && sub) {
    pos = `画面上部有错落排列的中文标题：「${main}」字高约占画面高度的 20%、「${sub}」约占 13%，整体靠左对齐，占据画面左侧约 45% 宽度`
  } else {
    pos = `画面上部（从上边缘往下约 15% 处）有一行中文标题「${label}」，字高约占画面高度的 18%，水平居中`
  }

  const cols = [
    "圆润粗体，纯白色，配深蓝色粗描边和轻微阴影",
    sub ? "圆润粗体，第一行用亮橙色、第二行用浅蓝色，都配深蓝色粗描边" : "圆润粗体，亮橙色配深蓝色粗描边",
    "圆润粗体，深蓝色纯色平涂，不加描边",
    "圆润粗体，亮橙色配深绿色粗描边",
    "圆润粗体，深蓝色字配白色粗描边",
  ][c]
  const tl = tilt ? "，整行文字带约 6 度的轻微倾斜" : ""
  return `${styleFor(x)}主体：${x.scene}${cfg().leave}${pos}，${cols}${tl}。${cfg().tail}`
}

/** glm-image 出图，返回 PNG Buffer（0.1 元/次） */
async function genImage(x: Item): Promise<Buffer> {
  const prompt = buildPrompt(x)
  /**
   * 必须带超时：`fetch` 默认没有超时，连接卡住时会**永久挂住** —— 2026-10-18 实测
   * 单张卡了 35 分钟（进程活着、日志不动、也不报错），看起来像"接口限流/变慢"，
   * 实际是一条 TCP 连接僵死。加超时后这类请求会在 3 分钟内失败并进入下一轮重试。
   */
  const res = await fetch(IMAGE_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${zhipuKey()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: IMAGE_MODEL, prompt, size: SIZE, watermark_enabled: false }),
    signal: AbortSignal.timeout(180_000),
  })
  const json: any = await res.json().catch(() => null)
  if (!res.ok) {
    // code 1301 = 内容审核拒绝：重试永远不会成功，必须改写 scene（school_sync 的教训）
    const code = json?.error?.code
    const msg = json?.error?.message ?? ""
    if (code === "1301") throw new Error(`CONTENT_FILTER: ${msg.slice(0, 120)}`)
    if (res.status === 429) throw new Error(`RATE_LIMIT`)
    throw new Error(`HTTP ${res.status} ${JSON.stringify(json).slice(0, 200)}`)
  }
  const url = json?.data?.[0]?.url
  if (!url) throw new Error(`响应无图片：${JSON.stringify(json).slice(0, 200)}`)
  const imgRes = await fetch(url, { signal: AbortSignal.timeout(120_000) })
  if (!imgRes.ok) throw new Error(`下载图片失败 HTTP ${imgRes.status}`)
  return Buffer.from(await imgRes.arrayBuffer())
}

// ─── OCR 校验（与 school_sync / graded 同规则）──────────────────────────────
function norm(s: string): string {
  return s.replace(/[\s：:·•、,，。.！!？?\-—()（）\[\]【】《》"'“”]/g, "")
}

interface OcrLine {
  y0: number
  y1: number
  h: number
  x0: number
  x1: number
  conf: number
  text: string
}

function parseOcr(raw: string): OcrLine[] {
  const out: OcrLine[] = []
  for (const ln of raw.split("\n")) {
    const m = ln.match(
      /y=([\d.]+)\.\.([\d.]+) h=([\d.]+) x=([\d.]+)\.\.([\d.]+) w=([\d.]+)\s+conf=([\d.]+)\s+(.*)/,
    )
    if (m) {
      out.push({
        y0: parseFloat(m[1]), y1: parseFloat(m[2]), h: parseFloat(m[3]),
        x0: parseFloat(m[4]), x1: parseFloat(m[5]), conf: parseFloat(m[7]), text: m[8].trim(),
      })
    }
  }
  return out
}

function ocrLines(p: string): OcrLine[] {
  const raw = execFileSync(OCR_TOOL, [p], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
  return parseOcr(raw)
}

/** 把上半部分放大后重新 OCR（school_sync 验证过的抗误读手段） */
async function ocrLinesZoom(p: string, scale = 2, top = 0.62): Promise<OcrLine[]> {
  const tmp = p.replace(/\.png$/, `_z${scale}.png`)
  await sharpLib(p)
    .rotate()
    .extract({ left: 0, top: 0, width: 1440, height: Math.round(960 * top) })
    .resize({ width: Math.round(1440 * scale), height: Math.round(960 * top * scale) })
    .png()
    .toFile(tmp)
  const raw = execFileSync(OCR_TOOL, [tmp], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
  try { fs.unlinkSync(tmp) } catch { /* ignore */ }
  const lines = parseOcr(raw)
  for (const l of lines) {
    l.y0 = l.y0 * top
    l.y1 = l.y1 * top
    l.h = l.h * top
  }
  return lines
}

async function check(x: Item, png: string): Promise<{ verdict: string; reason: string; detail?: string }> {
  if (!fs.existsSync(png)) return { verdict: "fail", reason: "no_file" }
  /**
   * 不烤标题时不再做标题校验，也**不做 OCR 返工**：这样每门课恰好消耗 1 张额度
   * （2026-10-18 用户只剩 282 张，成本必须可预测）。画面上是否有多余文字，
   * 留给人工抽查 —— 反正标题不再要求出现在图里。
   */
  if (NO_TITLE) return { verdict: "pass", reason: "no_title" }
  const exp = norm(x.main! + (x.sub ?? ""))
  const alt = norm((x.sub ?? "") + x.main!)
  const judge = (lines: OcrLine[], tag = ""): { verdict: string; reason: string; detail?: string } => {
    const fl = lines.filter((l) => l.h >= 0.06 && norm(l.text).length >= 1)
    if (!fl.length) return { verdict: "fail", reason: "no_text" }
    const full = fl.map((l) => norm(l.text)).join("")
    if (!full.includes(exp) && !full.includes(alt)) {
      return { verdict: "fail", reason: "title_mismatch", detail: full.slice(0, 60) }
    }
    // 标题常被 OCR 拆成多行，判断方向是「行 ⊂ 标题」而非「标题 ⊂ 行」
    // （2026-10-13 graded 首跑踩坑：反着写会把两行式标题的每一行都判成杂字）
    const extra = fl.filter((l) => {
      const t = norm(l.text)
      return l.h >= 0.10 && t.length >= 2 && !exp.includes(t) && !alt.includes(t)
    })
    if (extra.length) return { verdict: "fail", reason: "stray_text", detail: extra.map((l) => l.text).join("|") }
    return { verdict: "pass", reason: tag }
  }
  const r = judge(ocrLines(png))
  if (r.verdict === "pass") return r
  try {
    const r2 = judge(await ocrLinesZoom(png, 2), "z2")
    if (r2.verdict === "pass") return r2
    const r3 = judge(await ocrLinesZoom(png, 3), "z3")
    return r3.verdict === "pass" ? r3 : r2
  } catch {
    return r
  }
}

// ─── 步骤 1：按名单拉取课程 ────────────────────────────────────────────────
function argValue(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : undefined
}

async function stepState() {
  const idsArg = argValue("ids")
  let onlyIds: Set<string> | null = null
  if (idsArg) {
    const raw = JSON.parse(fs.readFileSync(path.resolve(idsArg), "utf8"))
    onlyIds = new Set(Array.isArray(raw) ? raw : raw.ids)
    console.log(`[state] 名单 ${onlyIds.size} 门`)
  }
  const conn = await createConnection(await dbUrl())
  const [rows] = await conn.execute(
    `SELECT id, title, sub_category_key, textbook_version FROM courses
      WHERE is_published = 1 AND category_key = ?
      ORDER BY sub_category_key IS NULL, sub_category_key, learner_count DESC`,
    [SLOT],
  )
  await conn.end()
  let list = rows as {
    id: string
    title: string
    sub_category_key: string | null
    textbook_version: string | null
  }[]
  if (onlyIds) {
    const missing = [...onlyIds].filter((id) => !list.some((r) => r.id === id))
    if (missing.length) throw new Error(`名单里有 ${missing.length} 门不在架/不属于 ${SLOT}: ${missing.slice(0, 3).join(",")}`)
    list = list.filter((r) => onlyIds!.has(r.id))
  }

  let items: Item[] = list.map((c) => ({
    courseId: c.id,
    title: c.title.trim(),
    subCategoryKey: c.sub_category_key,
    slot: `${SLOT}__${c.sub_category_key ?? "general"}`,
    main: seedMain(c.title.trim(), c.sub_category_key),
    textbookVersion: c.textbook_version ?? null,
    // 教材封面第二行写版本名（人教版/外研版…），由配置决定；其它槽位交给蒸馏写内容词
    // 认不出版本的课不写第二行（否则封面会出现「其他版本」这种废话）
    sub: cfg().subFromVersion ? cleanVersionLabel(c.textbook_version ?? null) : undefined,
  }))

  // 保留已有 sub/scene/校验结果（脚本可反复跑，不重复烧钱）
  if (fs.existsSync(STATE_FILE)) {
    const old: Item[] = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"))
    const byId = new Map(old.map((o) => [o.courseId, o]))
    items = items.map((it) => {
      const o = byId.get(it.courseId)
      // sub 以本次 state 计算为准（教材槽位的版本名是推导出来的，不能被旧值粘住）；
      // 其它槽位 it.sub 为 undefined，仍沿用旧蒸馏结果，避免重复花钱
      return o
        ? { ...o, ...it, main: it.main || o.main, sub: it.sub !== undefined ? it.sub : o.sub, scene: o.scene ?? it.scene }
        : it
    })
  }

  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true })
  fs.writeFileSync(STATE_FILE, JSON.stringify(items, null, 2))
  console.log(`[state] ${cfg().label}本次处理 ${items.length} 门`)
  const dist = new Map<string, number>()
  for (const it of items) dist.set(it.main!, (dist.get(it.main!) ?? 0) + 1)
  console.log(`  主标题分布: ${[...dist.entries()].map(([k, v]) => `${k}=${v}`).join("  ")}`)
}

// ─── 步骤 2：DeepSeek 蒸馏副标题与场景 ──────────────────────────────────────
async function distillBatch(batch: { i: number; item: Item }[]): Promise<Map<string, { sub: string; scene: string }>> {
  const items = batch.map((b) => ({
    i: b.i,
    title: b.item.title,
    exam: b.item.subCategoryKey,
    main_hint: b.item.main,
  }))
  const res = await fetch("https://api.deepseek.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${deepseekKey()}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "deepseek-flash",
      temperature: 0.8,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: cfg().distillSystem },
        { role: "user", content: JSON.stringify(items) },
      ],
    }),
  })
  const json: any = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`DeepSeek HTTP ${res.status}: ${JSON.stringify(json).slice(0, 200)}`)
  const text: string = json?.choices?.[0]?.message?.content ?? ""
  const m = text.match(/\[[\s\S]*\]/)
  if (!m) throw new Error(`DeepSeek 未返回数组: ${text.slice(0, 120)}`)
  const arr = JSON.parse(m[0]) as { i: number; sub?: string; scene?: string }[]
  const out = new Map<string, { sub: string; scene: string }>()
  for (const g of arr) {
    const hit = batch.find((b) => b.i === g.i)
    if (!hit || !g.scene?.trim()) continue
    out.set(hit.item.courseId, { sub: (g.sub ?? "").trim(), scene: g.scene.trim() })
  }
  return out
}

async function stepDistill() {
  const items: Item[] = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"))
  const todo = items.filter((i) => !i.scene)
  console.log(`[distill] 需要蒸馏 ${todo.length} 条`)
  const BATCH = 10
  let done = 0
  for (let s = 0; s < todo.length; s += BATCH) {
    const batch = todo.slice(s, s + BATCH).map((item, k) => ({ i: s + k, item }))
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const map = await distillBatch(batch)
        for (const b of batch) {
          const g = map.get(b.item.courseId)
          // 教材槽位的 sub 是版本名，不能被模型写的内容词覆盖
          if (g) Object.assign(b.item, cfg().subFromVersion ? { scene: g.scene } : g)
        }
        break
      } catch (err) {
        if (attempt === 3) console.log(`  ✗ 第 ${s / BATCH + 1} 批放弃: ${(err as Error).message}`)
        else await sleep(3000)
      }
    }
    done += batch.length
    fs.writeFileSync(STATE_FILE, JSON.stringify(items, null, 2))
    process.stdout.write(`\r  进度 ${Math.min(done, todo.length)}/${todo.length}`)
  }
  console.log()
  const missing = items.filter((i) => !i.scene)
  console.log(`[distill] 就绪 scene: ${items.length - missing.length}/${items.length}`)
  if (missing.length) console.log(`  仍缺: ${missing.map((m) => m.title.slice(0, 18)).join(", ")}`)
}

// ─── 步骤 3：出图 + OCR 校验（≤3 轮）──────────────────────────────────────
async function stepImages() {
  fs.mkdirSync(PNG_DIR, { recursive: true })
  const items: Item[] = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"))
  const missing = items.filter((i) => !i.main || !i.scene)
  if (missing.length) throw new Error(`还有 ${missing.length} 门没有 main/scene，先跑 --step=distill`)
  const limit = Number(argValue("limit") ?? 0)
  /**
   * 只处理名单内的课程（用于「先出几张样图给用户确认」和「用户点名重跑某几张」）。
   * 与 --limit 的区别：limit 是按状态文件顺序截断，only-ids 是精确点名。
   */
  const onlyIdsArg = argValue("only-ids")
  const onlyIds = onlyIdsArg
    ? new Set<string>(JSON.parse(fs.readFileSync(path.resolve(onlyIdsArg), "utf8")))
    : null

  for (const it of items) {
    const png = path.join(PNG_DIR, `${it.courseId}.png`)
    if (it.verdict === "pass" && fs.existsSync(png)) it.verdict = "reuse"
  }

  // 上轮判失败的图先免费复检（OCR 是本地跑的，重生成要 0.1 元/张）
  let rechecked = 0
  for (const it of items) {
    if (it.verdict === "pass" || it.verdict === "reuse") continue
    const png = path.join(PNG_DIR, `${it.courseId}.png`)
    if (!fs.existsSync(png)) continue
    const v = await check(it, png)
    if (v.verdict === "pass") {
      it.verdict = "reuse"
      it.reason = `recheck:${v.reason}`
      rechecked++
      console.log(`  复检通过 ${it.title.slice(0, 24)}`)
    }
  }
  if (rechecked) fs.writeFileSync(STATE_FILE, JSON.stringify(items, null, 2))

  let used = items.reduce((s, i) => s + (i.gens ?? 0), 0)
  for (let rnd = 1; rnd <= 3; rnd++) {
    let pending = items.filter((i) => i.verdict !== "pass" && i.verdict !== "reuse")
    if (onlyIds) pending = pending.filter((i) => onlyIds.has(i.courseId))
    if (limit && pending.length > limit) pending = pending.slice(0, limit)
    if (!pending.length) { console.log(`=== 第 ${rnd} 轮：全部通过 ===`); break }
    console.log(`\n=== 第 ${rnd} 轮：${pending.length} 张待处理（已用 ${used} 张）===`)
    for (let i = 0; i < pending.length; i++) {
      const it = pending[i]
      const png = path.join(PNG_DIR, `${it.courseId}.png`)
      const t0 = Date.now()
      try {
        const buf = await genImage(it)
        fs.writeFileSync(png, buf)
        it.gens = (it.gens ?? 0) + 1
        used++
        await sleep(SLEEP_MS) // 串行节流（--sleep-ms 可调）
        const v = await check(it, png)
        it.verdict = v.verdict
        it.reason = v.reason
        console.log(`  ${i + 1}/${pending.length} ${v.verdict === "pass" ? "✓" : "✗"} ${it.title.slice(0, 22)} ${v.reason} ${((Date.now() - t0) / 1000).toFixed(0)}s`)
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        console.log(`  ${i + 1}/${pending.length} ✗ ${it.title.slice(0, 22)}: ${msg.slice(0, 80)}`)
        it.verdict = "fail"
        it.reason = msg.slice(0, 120)
        if (msg.includes("CONTENT_FILTER")) {
          it.scene = rewriteScene(it)
          console.log(`     场景已改写: ${it.scene}`)
        }
        if (msg.includes("RATE_LIMIT")) {
          console.log("    限流，等待 60s")
          await sleep(60_000)
        }
      }
      fs.writeFileSync(STATE_FILE, JSON.stringify(items, null, 2))
    }
    if (limit) break
  }

  const pass = items.filter((i) => i.verdict === "pass" || i.verdict === "reuse").length
  console.log(`\n[images] 通过 ${pass}/${items.length}，累计生成 ${used} 张`)
}

/** 内容审核被拒时改写 scene（school_sync 的教训：1301 重试无效，必须改写文案）
 *  按 courseId 起始位置轮转，并跳过与当前 scene 相同的那句，保证每次重试都换新文案。 */
function rewriteScene(it: Item): string {
  const candidates = cfg().rescueScenes
  const start = Math.abs(h(it.courseId, "S", candidates.length))
  for (let k = 1; k <= candidates.length; k++) {
    const c = candidates[(start + k) % candidates.length]
    if (c !== it.scene) return c
  }
  return candidates[start]
}

// ─── 步骤 4：转码落盘 ─────────────────────────────────────────────────────
async function stepCompress(apply: boolean) {
  fs.mkdirSync(WEB_DIR, { recursive: true })
  const items: Item[] = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"))
  let ok = 0, bytesIn = 0, bytesOut = 0
  const rows: { id: string; title: string; file: string; kb: number }[] = []
  for (const it of items) {
    if (it.verdict !== "pass" && it.verdict !== "reuse") continue
    const png = path.join(PNG_DIR, `${it.courseId}.png`)
    if (!fs.existsSync(png)) continue
    const buf = await sharpLib(png).webp({ quality: 80, effort: 5 }).toBuffer()
    bytesIn += fs.statSync(png).size
    bytesOut += buf.length
    ok++
    const file = `/images/courses/${it.courseId}.webp`
    if (apply) fs.writeFileSync(path.join(WEB_DIR, path.basename(file)), buf)
    rows.push({ id: it.courseId, title: it.title, file, kb: Math.round(buf.length / 1024) })
  }
  console.log(`[compress] ${apply ? "已写入" : "dry-run"} ${ok} 张  ${(bytesIn / 1048576).toFixed(1)}MB → ${(bytesOut / 1048576).toFixed(1)}MB`)
  if (!apply) {
    for (const r of rows.slice(0, 5)) console.log(`  ${r.title.slice(0, 20).padEnd(22)} -> ${r.file} (${r.kb}KB)`)
    console.log("\n加 --apply 落盘并写库（会先 mysqldump 备份）")
  }
}

// ─── 步骤 5：备份 + 写库 ───────────────────────────────────────────────────
async function stepApply() {
  const items: Item[] = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"))
  const rows: { id: string; file: string }[] = []
  for (const it of items) {
    if (it.verdict !== "pass" && it.verdict !== "reuse") continue
    const p = path.join(WEB_DIR, `${it.courseId}.webp`)
    if (!fs.existsSync(p)) throw new Error(`WebP 不存在: ${p}，先跑 --step=compress --apply`)
    rows.push({ id: it.courseId, file: `/images/courses/${it.courseId}.webp` })
  }
  if (!rows.length) throw new Error("没有通过的图，先跑 --step=images")

  const url = new URL(await dbUrl())
  const conn = await createConnection({
    host: url.hostname, port: Number(url.port || 3306),
    user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ""),
  })

  fs.mkdirSync(BACKUP_DIR, { recursive: true })
  /**
   * 本机没有 mysqldump（macOS 上只装了 mysql2 驱动），因此允许跳过 dump ——
   * 但此时**备份必须在别处做过**（例如 ssh 到服务器 mysqldump courses）。
   * 名字刻意叫 --skip-dump 而不是 --no-backup：跳过的只是「本机这一条命令」。
   */
  const skipDump = process.argv.includes("--skip-dump")
  if (skipDump) console.log("[backup] --skip-dump：跳过本机 mysqldump（调用方须已另行备份）")
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 15)
  const backup = path.join(BACKUP_DIR, `courses-before-${cfg().backupTag}-${stamp}.sql`)
  console.log(`[backup] mysqldump -> ${path.relative(ROOT, backup)}`)
  const dump = skipDump ? null : execFileSync("mysqldump", [
    "-h", url.hostname, "-P", url.port || "3306",
    "-u", decodeURIComponent(url.username), `-p${decodeURIComponent(url.password)}`,
    "--single-transaction", "--no-tablespaces", "--skip-add-locks",
    url.pathname.replace(/^\//, ""), "courses",
  ], { stdio: ["ignore", "pipe", "ignore"], maxBuffer: 512 * 1024 * 1024 })
  const [[cnt]] = await conn.query("SELECT COUNT(*) n FROM courses") as any
  if (dump) {
    fs.writeFileSync(backup, dump)
    const backedUp = (dump.toString("utf8").match(/\),\(/g) ?? []).length + 1
    console.log(`[backup] ${(dump.length / 1024).toFixed(0)}KB，表内 ${cnt.n} 行，备份中约 ${backedUp} 行`)
    if (dump.length < 10_000) throw new Error("备份过小，中止")
    if (backedUp < cnt.n) throw new Error(`备份行数 ${backedUp} < 表行数 ${cnt.n}，疑似残缺，中止`)
  } else {
    console.log(`[backup] 跳过本机 dump；表内 ${cnt.n} 行。请确认已在服务器备份过 courses 表。`)
  }

  console.log(`[apply] 事务写入 ${rows.length} 行 cover_url…`)
  await conn.beginTransaction()
  try {
    for (const r of rows) {
      await conn.execute("UPDATE courses SET cover_url = ? WHERE id = ?", [r.file, r.id])
    }
    await conn.commit()
    console.log("[apply] 提交完成")
  } catch (e) {
    await conn.rollback()
    throw e
  }
  await conn.end()
}

// ─── 入口 ──────────────────────────────────────────────────────────────────
async function main() {
  const step = argValue("step") ?? "report"
  const apply = process.argv.includes("--apply")
  switch (step) {
    case "state": await stepState(); break
    case "distill": await stepDistill(); break
    case "images": await stepImages(); break
    case "compress": await stepCompress(apply); break
    case "apply": await stepApply(); break
    case "report": {
      const items: Item[] = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"))
      const pass = items.filter((i) => i.verdict === "pass" || i.verdict === "reuse").length
      console.log(`[report] ${items.length} 门，通过 ${pass}，已生成 ${items.reduce((s, i) => s + (i.gens ?? 0), 0)} 张`)
      const bad = items.filter((i) => i.verdict && i.verdict !== "pass" && i.verdict !== "reuse")
      for (const b of bad) console.log(`  ✗ ${b.verdict} ${(b.reason ?? "").slice(0, 40)} | ${b.title.slice(0, 24)}`)
      break
    }
    default:
      console.error(`未知 --step=${step}（可用: state | distill | images | compress | apply | report）`)
      process.exit(1)
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.stack : e)
  process.exit(1)
})
