/**
 * 音标详情数据（第二期）—— 在 `phonetics.ts` 的「音标 / 助记名 / 一句话要点 / 例词」
 * 之上，补齐「能分类、能看口型、能拼读、能听辨、能练」所需的全部结构化字段。
 *
 * 为什么不合并进 `phonetics.ts`：
 *   · `phonetics.ts` 是第一期的成品内容（家长看到的谐音助记和一句话要点都在里面），
 *     那份文件的职责是「48 个音标是什么」，本文件是「每个音标怎么教」；
 *   · 两份数据用 `ipa` 对齐，本文件缺项时详情页降级只显示第一期内容，不会白屏。
 *   两边的 `ipa` 必须完全一致 —— `src/__tests__/phonetics-detail.test.ts` 会守。
 *
 * 字段口径：
 *   · 分类（manner/place/voiced）按国内教材的辅音表：爆破、摩擦、破擦、鼻音、舌侧音、半元音。
 *     其中 /r/ 归「半元音（近音）」而非摩擦音 —— 语音学上 r 是近音，把它算进摩擦音
 *     是竞品小程序犯过的错（`docs/competitor-miniprogram-phonetics-teardown.md` 硬伤 5）。
 *   · 元音分前/中/后（单元音）和开合/集中（双元音），与人教版单元音表一致：
 *     前 iː ɪ e æ｜中 ɜː ə ʌ｜后 ɑː ɒ ɔː ʊ uː。
 *   · `mouth` 是给 `MouthDiagram` 画侧视图用的量化参数，`mouthText` 是给家长看的话术；
 *     两者必须说的是同一件事，改一处要改另一处。
 *   · `minimalPairs` 的最小对立对（ship/sheep）是听辨练习的题库来源，
 *     `against` 必须是真实存在的英文单词，`src/__tests__/phonetics-detail.test.ts` 会校验非空。
 */

export type Manner =
  | "plosive"
  | "fricative"
  | "affricate"
  | "nasal"
  | "lateral"
  | "approximant"

export type Place =
  | "bilabial"
  | "labiodental"
  | "dental"
  | "alveolar"
  | "postalveolar"
  | "palatal"
  | "velar"
  | "glottal"
  | "labiovelar"

/** 单元音：前 / 中 / 后；双元音：开合 / 集中 */
export type VowelPos = "front" | "central" | "back" | "closing" | "centring"

export type VowelHeight =
  | "close"
  | "nearClose"
  | "closeMid"
  | "mid"
  | "openMid"
  | "nearOpen"
  | "open"

/** 口型侧视图的量化参数，供 `MouthDiagram` 渲染 */
export interface MouthShape {
  /** 张口度 0 闭合 / 1 微开 / 2 半开 / 3 大开 */
  jaw: 0 | 1 | 2 | 3
  /** 唇形：闭合 / 收圆前突 / 向两边展开 / 自然放松 */
  lips: "closed" | "round" | "spread" | "neutral"
  /** 舌位前后 0 前 / 1 中 / 2 后 */
  tongueX: 0 | 1 | 2
  /** 舌位高低 0 高 / 1 中 / 2 低 */
  tongueY: 0 | 1 | 2
  /** 声带是否振动 */
  voiced: boolean
  /** 气流是否走鼻腔 */
  nasal: boolean
}

export interface MinimalPair {
  word: string
  zh: string
  /** 对照词：与 word 只差一个音 */
  against: string
  againstZh: string
}

export interface PhonemeDetail {
  ipa: string
  /** 代表这个音的 emoji，用于「图标」视图 */
  emoji: string
  /** 辅音：发音方式；元音为 null */
  manner: Manner | null
  /** 辅音：发音部位；元音为 null */
  place: Place | null
  /** 元音：前/中/后 或 开合/集中 */
  vowelPos: VowelPos | null
  /** 元音：舌位高低 */
  height: VowelHeight | null
  /** 辅音：清浊 */
  voiced: boolean
  /** 双元音的两个成分 */
  glide: [string, string] | null
  mouth: MouthShape
  /** 给家长看的三段式口型说明（唇 / 舌 / 声带） */
  mouthText: { lips: string; tongue: string; voice: string }
  /** 常见拼写形式，如 "ee · see / tree" */
  letterPatterns: string[]
  /** 中国孩子最常见的错误 */
  commonErrors: string[]
  /** 最小对立对，听辨题库 */
  minimalPairs: MinimalPair[]
  /** 7 天营的第几天（1-6，第 7 天结业测评） */
  stage: 1 | 2 | 3 | 4 | 5 | 6
  /** 这个音为什么难，一句话给家长 */
  whyHard: string
}

/**
 * 录入时的形状：元音不写 manner/place，辅音不写 vowelPos/height，
 * 双元音不写 height。缺的字段在 `PHONEME_DETAILS` 里统一补成 `null`，
 * 这样消费方拿到的永远是完整结构，不用到处判 `"manner" in detail`。
 */
interface PhonemeDetailInput {
  emoji: string
  manner?: Manner
  place?: Place
  vowelPos?: VowelPos
  /** 双元音没有单一舌位高度，显式写 null */
  height?: VowelHeight | null
  voiced?: boolean
  glide?: [string, string]
  mouth: MouthShape
  mouthText: { lips: string; tongue: string; voice: string }
  letterPatterns: string[]
  commonErrors: string[]
  minimalPairs: MinimalPair[]
  stage: 1 | 2 | 3 | 4 | 5 | 6
  whyHard: string
}

const V: Record<string, PhonemeDetailInput> = {
  iː: {
    emoji: "🐝",
    vowelPos: "front",
    height: "close",
    mouth: { jaw: 0, lips: "spread", tongueX: 0, tongueY: 0, voiced: true, nasal: false },
    mouthText: {
      lips: "嘴角向两侧拉开，像微笑",
      tongue: "舌尖抵下齿，舌前部抬到最高",
      voice: "声带振动，音要拉长",
    },
    letterPatterns: ["ee · see / tree", "ea · eat / read", "e · he / me", "ie · field", "ey · key"],
    commonErrors: ["读成短促的「衣」，和 /ɪ/ 分不开", "词尾不拉长，sheep 读成 ship"],
    minimalPairs: [
      { word: "sheep", zh: "羊", against: "ship", againstZh: "船" },
      { word: "feet", zh: "脚", against: "fit", againstZh: "合适" },
      { word: "feel", zh: "感觉", against: "fill", againstZh: "装满" },
    ],
    stage: 1 as const,
    whyHard: "中文没有长音，孩子习惯把每个音都读短，sheep 和 ship 就撞在一起了。",
  },
  ɪ: {
    emoji: "🐷",
    vowelPos: "front",
    height: "nearClose",
    mouth: { jaw: 1, lips: "neutral", tongueX: 0, tongueY: 1, voiced: true, nasal: false },
    mouthText: {
      lips: "嘴唇微开，自然放松，不要拉紧",
      tongue: "舌尖抵下齿，舌前部略抬但不紧张",
      voice: "声带振动，短促收尾",
    },
    letterPatterns: ["i · big / sit", "y · city / gym", "ui · build / quick", "e · pretty"],
    commonErrors: ["读成 /iː/，「吃得太饱」", "开口过大滑向 /e/"],
    minimalPairs: [
      { word: "ship", zh: "船", against: "sheep", againstZh: "羊" },
      { word: "sit", zh: "坐", against: "seat", againstZh: "座位" },
      { word: "live", zh: "住", against: "leave", againstZh: "离开" },
    ],
    stage: 1 as const,
    whyHard: "短音要「松」，孩子一紧张就拉长成 /iː/。",
  },
  e: {
    emoji: "🛏️",
    vowelPos: "front",
    height: "closeMid",
    mouth: { jaw: 2, lips: "spread", tongueX: 0, tongueY: 1, voiced: true, nasal: false },
    mouthText: {
      lips: "嘴唇向两边稍拉，不要收圆",
      tongue: "舌尖抵下齿，舌前部抬到半高",
      voice: "声带振动，短而干脆",
    },
    letterPatterns: ["e · bed / pen", "ea · head / bread", "ai · said / again", "a · many"],
    commonErrors: ["和 /æ/ 混淆，bed 读成 bad", "读成双元音 /eɪ/"],
    minimalPairs: [
      { word: "bed", zh: "床", against: "bad", againstZh: "坏的" },
      { word: "pen", zh: "钢笔", against: "pan", againstZh: "平底锅" },
      { word: "men", zh: "男人（复数）", against: "man", againstZh: "男人" },
    ],
    stage: 1 as const,
    whyHard: "和 /æ/ 只差开口大小，孩子听不出，也做不出。",
  },
  æ: {
    emoji: "🎾",
    vowelPos: "front",
    height: "nearOpen",
    mouth: { jaw: 3, lips: "spread", tongueX: 0, tongueY: 2, voiced: true, nasal: false },
    mouthText: {
      lips: "嘴张大，嘴角向两边拉成扁平",
      tongue: "舌尖抵下齿，舌前部压低",
      voice: "声带振动，短促",
    },
    letterPatterns: ["a · cat / bad", "a · apple / hand", "au · laugh"],
    commonErrors: ["开口不够，读成 /e/", "读成中文「阿」"],
    minimalPairs: [
      { word: "bad", zh: "坏的", against: "bed", againstZh: "床" },
      { word: "cat", zh: "猫", against: "cut", againstZh: "切" },
      { word: "man", zh: "男人", against: "men", againstZh: "男人（复数）" },
    ],
    stage: 1 as const,
    whyHard: "中文「啊」和「哎」之间没有这个位置，孩子容易两头跑。",
  },
  "ɜː": {
    emoji: "🐦",
    vowelPos: "central",
    height: "openMid",
    mouth: { jaw: 2, lips: "neutral", tongueX: 1, tongueY: 1, voiced: true, nasal: false },
    mouthText: {
      lips: "嘴唇放松，微微张开",
      tongue: "舌身平放，舌中部稍抬起",
      voice: "声带振动，音要拉长",
    },
    letterPatterns: ["ir · bird / girl", "er · her / term", "ur · nurse / turn", "ear · learn", "or · work"],
    commonErrors: ["卷舌过头，读成美式儿化", "读成短音 /ə/"],
    minimalPairs: [
      { word: "bird", zh: "鸟", against: "bed", againstZh: "床" },
      { word: "fur", zh: "毛", against: "far", againstZh: "远的" },
      { word: "hurt", zh: "受伤", against: "hat", againstZh: "帽子" },
    ],
    stage: 1 as const,
    whyHard: "中文没有这个舌位，家长自己也读不准，教不了。",
  },
  ə: {
    emoji: "📏",
    vowelPos: "central",
    height: "mid",
    mouth: { jaw: 1, lips: "neutral", tongueX: 1, tongueY: 1, voiced: true, nasal: false },
    mouthText: {
      lips: "嘴唇完全放松，轻轻张开",
      tongue: "舌身平放，舌中部微微抬起",
      voice: "声带振动，又轻又短",
    },
    letterPatterns: ["a · about / sofa", "er · teacher", "o · today / carrot", "u · support"],
    commonErrors: ["重读成 /ʌ/，about 读成「阿包特」", "干脆吞掉不读"],
    minimalPairs: [
      { word: "about", zh: "关于", against: "a boat", againstZh: "一条船" },
      { word: "teacher", zh: "老师", against: "teach", againstZh: "教" },
    ],
    stage: 1 as const,
    whyHard: "弱读是英语的节奏，中文每个字都重读，孩子不会「轻」。",
  },
  ʌ: {
    emoji: "☀️",
    vowelPos: "central",
    height: "openMid",
    mouth: { jaw: 2, lips: "neutral", tongueX: 2, tongueY: 1, voiced: true, nasal: false },
    mouthText: {
      lips: "嘴唇自然张开，不圆也不扁",
      tongue: "舌中部抬起，舌尖离开下齿",
      voice: "声带振动，短促",
    },
    letterPatterns: ["u · sun / cup", "o · come / love", "ou · young", "oo · blood"],
    commonErrors: ["读成 /æ/ 或 /ɑː/", "读成中文「阿」"],
    minimalPairs: [
      { word: "cup", zh: "杯子", against: "cap", againstZh: "帽子" },
      { word: "bus", zh: "公交车", against: "boss", againstZh: "老板" },
      { word: "cut", zh: "切", against: "cat", againstZh: "猫" },
    ],
    stage: 2 as const,
    whyHard: "拼写和读音差得远（sun / come / blood），孩子靠拼写猜不出来。",
  },
  "ɔː": {
    emoji: "🚪",
    vowelPos: "back",
    height: "openMid",
    mouth: { jaw: 2, lips: "round", tongueX: 2, tongueY: 1, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇收圆并向前突出",
      tongue: "舌身往后缩，舌后部抬起",
      voice: "声带振动，音要拉长",
    },
    letterPatterns: ["or · door / short", "aw · saw / draw", "au · autumn", "oor · floor", "our · four"],
    commonErrors: ["不圆唇，读成 /ɑː/", "长度不够"],
    minimalPairs: [
      { word: "door", zh: "门", against: "doll", againstZh: "娃娃" },
      { word: "walk", zh: "走", against: "wok", againstZh: "锅" },
    ],
    stage: 2 as const,
    whyHard: "中文「哦」既不拉长也不前突，孩子圆唇不到位。",
  },
  ɒ: {
    emoji: "🕐",
    vowelPos: "back",
    height: "open",
    mouth: { jaw: 2, lips: "round", tongueX: 2, tongueY: 2, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇稍收圆，不突出",
      tongue: "舌身后缩，舌后部压低",
      voice: "声带振动，短促",
    },
    letterPatterns: ["o · hot / dog", "a · want / watch", "ou · cough"],
    commonErrors: ["读成 /ɔː/（长度错）", "读成 /ʌ/"],
    minimalPairs: [
      { word: "hot", zh: "热", against: "hat", againstZh: "帽子" },
      { word: "dog", zh: "狗", against: "dug", againstZh: "挖（过去式）" },
      { word: "cot", zh: "小床", against: "cut", againstZh: "切" },
    ],
    stage: 2 as const,
    whyHard: "英式短 /ɒ/ 在美音里常变 /ɑː/，家长按美音教就对不上教材。",
  },
  "ɑː": {
    emoji: "⭐",
    vowelPos: "back",
    height: "open",
    mouth: { jaw: 3, lips: "neutral", tongueX: 2, tongueY: 2, voiced: true, nasal: false },
    mouthText: {
      lips: "嘴张大，双唇自然不圆",
      tongue: "舌身平放后缩，舌尖不抵下齿",
      voice: "声带振动，音要拉长",
    },
    letterPatterns: ["ar · car / star", "a · father / bath", "al · half", "ear · heart"],
    commonErrors: ["开口不够，读成 /ʌ/", "英音里把 r 也读出来"],
    minimalPairs: [
      { word: "cart", zh: "手推车", against: "cat", againstZh: "猫" },
      { word: "heart", zh: "心", against: "hat", againstZh: "帽子" },
    ],
    stage: 2 as const,
    whyHard: "英音不卷舌、美音卷舌，同一页面上两种读法会打架。",
  },
  ʊ: {
    emoji: "📚",
    vowelPos: "back",
    height: "nearClose",
    mouth: { jaw: 1, lips: "round", tongueX: 2, tongueY: 0, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇稍收圆，不要突出太多",
      tongue: "舌后部抬起靠近软腭，但不接触",
      voice: "声带振动，短促放松",
    },
    letterPatterns: ["oo · book / look", "u · put / push", "ou · could / should", "o · woman"],
    commonErrors: ["读成 /uː/，太长太紧", "不圆唇读成 /ə/"],
    minimalPairs: [
      { word: "full", zh: "满的", against: "fool", againstZh: "傻瓜" },
      { word: "pull", zh: "拉", against: "pool", againstZh: "水池" },
    ],
    stage: 2 as const,
    whyHard: "和 /uː/ 只差松紧和长度，孩子听不出 book 和 fool 的区别。",
  },
  "uː": {
    emoji: "🍜",
    vowelPos: "back",
    height: "close",
    mouth: { jaw: 0, lips: "round", tongueX: 2, tongueY: 0, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇收圆并向前突出，像吹口哨",
      tongue: "舌后部抬到最高",
      voice: "声带振动，音要拉长",
    },
    letterPatterns: ["oo · food / moon", "u · rule / June", "ou · group", "ue · blue", "ew · new"],
    commonErrors: ["圆唇不够，读成中文「乌」", "长度不够"],
    minimalPairs: [
      { word: "fool", zh: "傻瓜", against: "full", againstZh: "满的" },
      { word: "pool", zh: "水池", against: "pull", againstZh: "拉" },
    ],
    stage: 2 as const,
    whyHard: "中文「乌」圆唇但短，孩子不会拉长。",
  },
  eɪ: {
    emoji: "🎂",
    vowelPos: "closing",
    height: null,
    glide: ["e", "ɪ"],
    mouth: { jaw: 1, lips: "spread", tongueX: 0, tongueY: 1, voiced: true, nasal: false },
    mouthText: {
      lips: "嘴角向两边拉开，口形由半开变合",
      tongue: "由 [e] 滑向 [ɪ]，前重后轻、前长后短",
      voice: "声带振动",
    },
    letterPatterns: ["a · cake / late", "ai · rain / wait", "ay · day / play", "ea · great", "ey · they"],
    commonErrors: ["读成单元音 /e/，不滑动", "后半段 /ɪ/ 太重"],
    minimalPairs: [
      { word: "late", zh: "晚的", against: "let", againstZh: "让" },
      { word: "pain", zh: "疼痛", against: "pen", againstZh: "钢笔" },
      { word: "bake", zh: "烤", against: "bike", againstZh: "自行车" },
    ],
    stage: 3 as const,
    whyHard: "中文没有「滑动」的音，孩子容易读成一个不动的音。",
  },
  aɪ: {
    emoji: "👁️",
    vowelPos: "closing",
    height: null,
    glide: ["a", "ɪ"],
    mouth: { jaw: 2, lips: "spread", tongueX: 0, tongueY: 2, voiced: true, nasal: false },
    mouthText: {
      lips: "嘴由大开变窄，嘴角拉开",
      tongue: "由 [a] 滑向 [ɪ]，下巴明显收上去",
      voice: "声带振动",
    },
    letterPatterns: ["i · bike / like", "y · my / fly", "igh · night / light", "ie · pie", "uy · buy"],
    commonErrors: ["读成中文「爱」的短音，不滑动", "起点不够低"],
    minimalPairs: [
      { word: "like", zh: "喜欢", against: "lake", againstZh: "湖" },
      { word: "bike", zh: "自行车", against: "bake", againstZh: "烤" },
      { word: "my", zh: "我的", against: "may", againstZh: "可能" },
    ],
    stage: 3 as const,
    whyHard: "起点 [a] 要张得够大，孩子直接读成「爱」就丢了滑动过程。",
  },
  ɔɪ: {
    emoji: "👦",
    vowelPos: "closing",
    height: null,
    glide: ["ɔ", "ɪ"],
    mouth: { jaw: 2, lips: "round", tongueX: 2, tongueY: 1, voiced: true, nasal: false },
    mouthText: {
      lips: "唇由圆变扁，由开到合",
      tongue: "由 [ɔ] 滑向 [ɪ]，前重后轻",
      voice: "声带振动",
    },
    letterPatterns: ["oi · boy / coin", "oy · toy / enjoy"],
    commonErrors: ["圆唇不足，读成 /aɪ/", "后半段不滑"],
    minimalPairs: [
      { word: "boy", zh: "男孩", against: "buy", againstZh: "买" },
      { word: "toy", zh: "玩具", against: "tie", againstZh: "领带" },
    ],
    stage: 3 as const,
    whyHard: "起点要圆唇，孩子不圆就变成 /aɪ/。",
  },
  aʊ: {
    emoji: "☁️",
    vowelPos: "closing",
    height: null,
    glide: ["a", "ʊ"],
    mouth: { jaw: 3, lips: "neutral", tongueX: 0, tongueY: 2, voiced: true, nasal: false },
    mouthText: {
      lips: "口形由大变小，末端收圆",
      tongue: "由 [a] 滑向 [ʊ]，下巴收起",
      voice: "声带振动",
    },
    letterPatterns: ["ou · house / out", "ow · now / cow"],
    commonErrors: ["读成 /ɔː/，不滑动", "后半段不圆唇"],
    minimalPairs: [
      { word: "now", zh: "现在", against: "no", againstZh: "不" },
      { word: "found", zh: "找到", against: "fond", againstZh: "喜欢的" },
      { word: "cow", zh: "奶牛", against: "core", againstZh: "核心" },
    ],
    stage: 3 as const,
    whyHard: "中文「奥」是单元音，孩子会把 house 读成「豪斯」不滑动。",
  },
  əʊ: {
    emoji: "🌹",
    vowelPos: "closing",
    height: null,
    glide: ["ə", "ʊ"],
    mouth: { jaw: 1, lips: "neutral", tongueX: 1, tongueY: 1, voiced: true, nasal: false },
    mouthText: {
      lips: "由自然放松慢慢收圆",
      tongue: "由 [ə] 滑向 [ʊ]，前轻后重",
      voice: "声带振动",
    },
    letterPatterns: ["o · go / home", "oa · boat / coat", "ow · know / slow", "ew · sew"],
    commonErrors: ["起点太靠后，读成 /ɔː/", "按美音读成 /oʊ/，和教材标注对不上"],
    minimalPairs: [
      { word: "coat", zh: "外套", against: "cot", againstZh: "小床" },
      { word: "hope", zh: "希望", against: "hop", againstZh: "单脚跳" },
    ],
    stage: 3 as const,
    whyHard: "起点是「懒散的」/ə/，孩子一上来就读成很重的「欧」。",
  },
  "ɪə": {
    emoji: "👂",
    vowelPos: "centring",
    height: null,
    glide: ["ɪ", "ə"],
    mouth: { jaw: 1, lips: "neutral", tongueX: 0, tongueY: 0, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇始终半开，不要收圆",
      tongue: "由 [ɪ] 滑向 [ə]，前重后轻",
      voice: "声带振动",
    },
    letterPatterns: ["ear · ear / hear", "eer · deer / beer", "ere · here", "ier · cashier"],
    commonErrors: ["卷舌过头变成儿化", "读成单元音 /iː/"],
    minimalPairs: [
      { word: "here", zh: "这里", against: "hair", againstZh: "头发" },
      { word: "beer", zh: "啤酒", against: "bear", againstZh: "熊" },
    ],
    stage: 3 as const,
    whyHard: "英音不卷舌、美音卷舌，孩子听美音多，容易加 r。",
  },
  eə: {
    emoji: "🍐",
    vowelPos: "centring",
    height: null,
    glide: ["e", "ə"],
    mouth: { jaw: 2, lips: "neutral", tongueX: 0, tongueY: 1, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇半开，由扁变松",
      tongue: "由 [e] 滑向 [ə]，前重后轻",
      voice: "声带振动",
    },
    letterPatterns: ["air · hair / chair", "are · care / share", "ear · bear / wear", "ere · there"],
    commonErrors: ["和 /ɪə/ 混淆，hair 读成 here", "卷舌"],
    minimalPairs: [
      { word: "hair", zh: "头发", against: "here", againstZh: "这里" },
      { word: "bear", zh: "熊", against: "beer", againstZh: "啤酒" },
      { word: "chair", zh: "椅子", against: "cheer", againstZh: "欢呼" },
    ],
    stage: 3 as const,
    whyHard: "起点 /e/ 和 /ɪ/ 都是前元音，孩子分不清 hair 和 here。",
  },
  ʊə: {
    emoji: "🧳",
    vowelPos: "centring",
    height: null,
    glide: ["ʊ", "ə"],
    mouth: { jaw: 1, lips: "round", tongueX: 2, tongueY: 0, voiced: true, nasal: false },
    mouthText: {
      lips: "由收圆变放松半开",
      tongue: "由 [ʊ] 滑向 [ə]，前重后轻",
      voice: "声带振动",
    },
    letterPatterns: ["oor · poor", "our · tour", "ure · sure / cure"],
    commonErrors: ["读成 /ɔː/，poor 读成 paw", "整个音吞掉"],
    minimalPairs: [
      { word: "poor", zh: "穷的", against: "pour", againstZh: "倒" },
      { word: "tour", zh: "旅行", against: "tore", againstZh: "撕（过去式）" },
    ],
    stage: 3 as const,
    whyHard: "现代英音里这个音正在消失，很多教材自己也读成 /ɔː/。",
  },
  p: {
    emoji: "✒️",
    manner: "plosive",
    place: "bilabial",
    voiced: false,
    mouth: { jaw: 0, lips: "closed", tongueX: 1, tongueY: 1, voiced: false, nasal: false },
    mouthText: {
      lips: "双唇紧闭，然后突然张开",
      tongue: "舌自然平放，不参与",
      voice: "声带不振动，只送气",
    },
    letterPatterns: ["p · pen / pig", "pp · apple / happy"],
    commonErrors: ["送气过强，变成中文「泼」", "词尾加元音，pen 读成「喷」"],
    minimalPairs: [
      { word: "pin", zh: "别针", against: "bin", againstZh: "垃圾桶" },
      { word: "pack", zh: "打包", against: "back", againstZh: "背部" },
    ],
    stage: 4 as const,
    whyHard: "中文 p 送气很重，孩子会把 pen 读成送气过头的「盆」。",
  },
  b: {
    emoji: "🏀",
    manner: "plosive",
    place: "bilabial",
    voiced: true,
    mouth: { jaw: 0, lips: "closed", tongueX: 1, tongueY: 1, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇紧闭，然后突然张开",
      tongue: "舌自然平放，不参与",
      voice: "声带振动，送气很弱",
    },
    letterPatterns: ["b · big / bed", "bb · rabbit / bubble"],
    commonErrors: ["词尾清化读成 /p/", "送气太强"],
    minimalPairs: [
      { word: "big", zh: "大的", against: "pig", againstZh: "猪" },
      { word: "back", zh: "背部", against: "pack", againstZh: "打包" },
    ],
    stage: 4 as const,
    whyHard: "中文只有不送气的 b，但英语词尾的 b 要「憋住」，孩子会读成 p。",
  },
  t: {
    emoji: "🚜",
    manner: "plosive",
    place: "alveolar",
    voiced: false,
    mouth: { jaw: 1, lips: "neutral", tongueX: 0, tongueY: 0, voiced: false, nasal: false },
    mouthText: {
      lips: "双唇自然张开",
      tongue: "舌尖抵住上齿龈，然后弹开",
      voice: "声带不振动，只送气",
    },
    letterPatterns: ["t · ten / top", "tt · letter", "th · Thomas"],
    commonErrors: ["读成中文「特」", "美音在元音间浊化成 /d/（water）"],
    minimalPairs: [
      { word: "ten", zh: "十", against: "den", againstZh: "兽穴" },
      { word: "tie", zh: "领带", against: "die", againstZh: "死" },
    ],
    stage: 4 as const,
    whyHard: "中文 t 送气强，英语词尾 t 几乎不送气，孩子会加一个「特」。",
  },
  d: {
    emoji: "🐕",
    manner: "plosive",
    place: "alveolar",
    voiced: true,
    mouth: { jaw: 1, lips: "neutral", tongueX: 0, tongueY: 0, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇自然张开",
      tongue: "舌尖抵住上齿龈，然后弹开",
      voice: "声带振动，送气很弱",
    },
    letterPatterns: ["d · dog / day", "dd · ladder"],
    commonErrors: ["词尾清化读成 /t/", "读成中文「得」"],
    minimalPairs: [
      { word: "die", zh: "死", against: "tie", againstZh: "领带" },
      { word: "den", zh: "兽穴", against: "ten", againstZh: "十" },
    ],
    stage: 4 as const,
    whyHard: "词尾的 d 只「点一下」，孩子会拖成「的」。",
  },
  k: {
    emoji: "🚗",
    manner: "plosive",
    place: "velar",
    voiced: false,
    mouth: { jaw: 1, lips: "neutral", tongueX: 2, tongueY: 0, voiced: false, nasal: false },
    mouthText: {
      lips: "双唇自然张开",
      tongue: "舌后部抵住软腭，然后弹开",
      voice: "声带不振动，只送气",
    },
    letterPatterns: ["k · key / kit", "c · cat / cold", "ck · duck / back", "ch · school"],
    commonErrors: ["读成中文「科」", "在 n 后面多加一个 /g/（think）"],
    minimalPairs: [
      { word: "cap", zh: "帽子", against: "gap", againstZh: "缝隙" },
      { word: "coat", zh: "外套", against: "goat", againstZh: "山羊" },
    ],
    stage: 4 as const,
    whyHard: "汉语拼音的 k 和 c 是两个音，孩子不知道英语里是同一个。",
  },
  g: {
    emoji: "🎸",
    manner: "plosive",
    place: "velar",
    voiced: true,
    mouth: { jaw: 1, lips: "neutral", tongueX: 2, tongueY: 0, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇自然张开",
      tongue: "舌后部抵住软腭，然后弹开",
      voice: "声带振动，送气很弱",
    },
    letterPatterns: ["g · girl / good", "gg · egg / bigger", "gh · ghost"],
    commonErrors: ["词尾清化读成 /k/", "读成中文「哥」"],
    minimalPairs: [
      { word: "gap", zh: "缝隙", against: "cap", againstZh: "帽子" },
      { word: "goat", zh: "山羊", against: "coat", againstZh: "外套" },
    ],
    stage: 4 as const,
    whyHard: "词尾的 g 只「轻轻一顿」，孩子会读成 k 或拖长。",
  },
  f: {
    emoji: "🪶",
    manner: "fricative",
    place: "labiodental",
    voiced: false,
    mouth: { jaw: 1, lips: "neutral", tongueX: 1, tongueY: 1, voiced: false, nasal: false },
    mouthText: {
      lips: "上齿轻触下唇",
      tongue: "舌自然平放，不参与",
      voice: "声带不振动，气流从唇齿间摩擦出去",
    },
    letterPatterns: ["f · fish / five", "ff · off / coffee", "ph · phone", "gh · laugh"],
    commonErrors: ["读成 /h/ 或 /w/", "上齿没碰上唇"],
    minimalPairs: [
      { word: "fan", zh: "风扇", against: "van", againstZh: "货车" },
      { word: "fine", zh: "好的", against: "vine", againstZh: "藤" },
    ],
    stage: 4 as const,
    whyHard: "中文没有唇齿音，孩子会把 f 读成「呼」。",
  },
  v: {
    emoji: "🎻",
    manner: "fricative",
    place: "labiodental",
    voiced: true,
    mouth: { jaw: 1, lips: "neutral", tongueX: 1, tongueY: 1, voiced: true, nasal: false },
    mouthText: {
      lips: "上齿轻触下唇",
      tongue: "舌自然平放，不参与",
      voice: "声带振动，气流从唇齿间摩擦出去",
    },
    letterPatterns: ["v · very / van", "vv · river"],
    commonErrors: ["读成 /w/，very 读成 wery", "词尾清化成 /f/"],
    minimalPairs: [
      { word: "van", zh: "货车", against: "fan", againstZh: "风扇" },
      { word: "vine", zh: "藤", against: "fine", againstZh: "好的" },
    ],
    stage: 4 as const,
    whyHard: "中文没有唇齿浊音，孩子最常把 very 读成 wery。",
  },
  θ: {
    emoji: "🧵",
    manner: "fricative",
    place: "dental",
    voiced: false,
    mouth: { jaw: 1, lips: "neutral", tongueX: 0, tongueY: 0, voiced: false, nasal: false },
    mouthText: {
      lips: "双唇自然张开",
      tongue: "舌尖轻放在上下齿之间",
      voice: "声带不振动，气流从舌尖与上齿间摩擦",
    },
    letterPatterns: ["th · think / three", "th · bath / month"],
    commonErrors: ["读成 /s/，think 读成 sink", "读成 /f/，three 读成 free"],
    minimalPairs: [
      { word: "think", zh: "想", against: "sink", againstZh: "水槽" },
      { word: "three", zh: "三", against: "tree", againstZh: "树" },
    ],
    stage: 4 as const,
    whyHard: "中文没有咬舌音，孩子怕被笑，干脆不伸舌头。",
  },
  ð: {
    emoji: "👉",
    manner: "fricative",
    place: "dental",
    voiced: true,
    mouth: { jaw: 1, lips: "neutral", tongueX: 0, tongueY: 0, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇自然张开",
      tongue: "舌尖轻放在上下齿之间",
      voice: "声带振动，气流从舌尖与上齿间摩擦",
    },
    letterPatterns: ["th · this / that", "th · they / them", "the · the"],
    commonErrors: ["读成 /z/，this 读成 zis", "读成 /d/，the 读成 de"],
    minimalPairs: [
      { word: "they", zh: "他们", against: "day", againstZh: "天" },
      { word: "then", zh: "然后", against: "den", againstZh: "兽穴" },
    ],
    stage: 4 as const,
    whyHard: "the / this / that 是最高频的词，读错就会被听出来。",
  },
  s: {
    emoji: "🐍",
    manner: "fricative",
    place: "alveolar",
    voiced: false,
    mouth: { jaw: 1, lips: "spread", tongueX: 0, tongueY: 0, voiced: false, nasal: false },
    mouthText: {
      lips: "双唇微微张开，嘴角略拉",
      tongue: "舌尖靠近上齿龈，留一条窄缝",
      voice: "声带不振动，气流从齿龈缝里挤出",
    },
    letterPatterns: ["s · sun / see", "ss · class / kiss", "c · city / face", "sc · science"],
    commonErrors: ["读成中文「思」太长", "词尾 s 该读 /z/ 时读成 /s/"],
    minimalPairs: [
      { word: "sip", zh: "小口喝", against: "zip", againstZh: "拉链" },
      { word: "bus", zh: "公交车", against: "buzz", againstZh: "嗡嗡声" },
    ],
    stage: 4 as const,
    whyHard: "复数词尾什么时候读 /s/、什么时候读 /z/，靠的是前一个音的清浊。",
  },
  z: {
    emoji: "🦓",
    manner: "fricative",
    place: "alveolar",
    voiced: true,
    mouth: { jaw: 1, lips: "spread", tongueX: 0, tongueY: 0, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇微微张开，嘴角略拉",
      tongue: "舌尖靠近上齿龈，留一条窄缝",
      voice: "声带振动，像蜜蜂嗡嗡",
    },
    letterPatterns: ["z · zoo / zero", "zz · buzz", "s · is / dogs", "se · these"],
    commonErrors: ["读成 /s/，zoo 读成 sue", "词尾的 /z/ 被清化"],
    minimalPairs: [
      { word: "zip", zh: "拉链", against: "sip", againstZh: "小口喝" },
      { word: "buzz", zh: "嗡嗡声", against: "bus", againstZh: "公交车" },
    ],
    stage: 4 as const,
    whyHard: "中文只有清音 s，没有 z，孩子会把 dogs 读成「多克斯」。",
  },
  ʃ: {
    emoji: "🐑",
    manner: "fricative",
    place: "postalveolar",
    voiced: false,
    mouth: { jaw: 1, lips: "round", tongueX: 0, tongueY: 0, voiced: false, nasal: false },
    mouthText: {
      lips: "双唇稍收圆并向前突出",
      tongue: "舌尖抬向上齿龈后方，但不接触",
      voice: "声带不振动，气流摩擦",
    },
    letterPatterns: ["sh · ship / shop", "s · sure / sugar", "ti · station", "ci · special"],
    commonErrors: ["读成 /s/，ship 读成 sip", "读成中文「西」"],
    minimalPairs: [
      { word: "ship", zh: "船", against: "sip", againstZh: "小口喝" },
      { word: "she", zh: "她", against: "see", againstZh: "看见" },
    ],
    stage: 4 as const,
    whyHard: "汉语拼音的 x 接近但唇形不同，孩子会把 ship 读成「西普」。",
  },
  ʒ: {
    emoji: "📺",
    manner: "fricative",
    place: "postalveolar",
    voiced: true,
    mouth: { jaw: 1, lips: "round", tongueX: 0, tongueY: 0, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇稍收圆并向前突出",
      tongue: "舌尖抬向上齿龈后方，但不接触",
      voice: "声带振动，气流摩擦",
    },
    letterPatterns: ["s · vision / measure", "s · usual / pleasure", "ge · rouge"],
    commonErrors: ["读成 /ʃ/，vision 读成 vishion", "读成 /dʒ/"],
    minimalPairs: [
      { word: "pleasure", zh: "愉快", against: "pressure", againstZh: "压力" },
      { word: "vision", zh: "视力", against: "fashion", againstZh: "时尚" },
    ],
    stage: 4 as const,
    whyHard: "这个词几乎只出现在词中间，还多来自法语借词，靠拼写猜不出来。",
  },
  h: {
    emoji: "🎩",
    manner: "fricative",
    place: "glottal",
    voiced: false,
    mouth: { jaw: 2, lips: "neutral", tongueX: 1, tongueY: 1, voiced: false, nasal: false },
    mouthText: {
      lips: "双唇自然张开",
      tongue: "舌自然平放，声门打开",
      voice: "声带不振动，只是轻轻呼气",
    },
    letterPatterns: ["h · hat / hot", "wh · who"],
    commonErrors: ["读成中文「喝」，摩擦太重", "该发时不发（hour 反而真不发）"],
    minimalPairs: [
      { word: "hat", zh: "帽子", against: "at", againstZh: "在" },
      { word: "heat", zh: "热", against: "eat", againstZh: "吃" },
    ],
    stage: 6 as const,
    whyHard: "中文 h 摩擦很重，英语 h 只是一口气；家长常把 hat 读成「哈特」。",
  },
  tʃ: {
    emoji: "🪑",
    manner: "affricate",
    place: "postalveolar",
    voiced: false,
    mouth: { jaw: 1, lips: "round", tongueX: 0, tongueY: 0, voiced: false, nasal: false },
    mouthText: {
      lips: "双唇稍张开并向前突出",
      tongue: "舌尖抵住上齿龈，用力吐气",
      voice: "声带不振动",
    },
    letterPatterns: ["ch · chair / cheap", "tch · watch / catch", "t · picture"],
    commonErrors: ["读成 /tr/，chair 读成「缺儿」", "读成中文「吃」"],
    minimalPairs: [
      { word: "chair", zh: "椅子", against: "share", againstZh: "分享" },
      { word: "cheap", zh: "便宜", against: "jeep", againstZh: "吉普车" },
    ],
    stage: 5 as const,
    whyHard: "汉语拼音 ch 是卷舌音，英语 /tʃ/ 不卷舌，孩子会带口音。",
  },
  dʒ: {
    emoji: "🧃",
    manner: "affricate",
    place: "postalveolar",
    voiced: true,
    mouth: { jaw: 1, lips: "round", tongueX: 0, tongueY: 0, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇稍张开并向前突出",
      tongue: "舌尖抵住上齿龈，用力吐出，声带同时振动",
      voice: "声带振动",
    },
    letterPatterns: ["j · juice / jump", "g · age / giant", "dge · bridge", "dg · judge"],
    commonErrors: ["读成 /tʃ/，jeep 读成 cheap", "读成中文「知」"],
    minimalPairs: [
      { word: "jeep", zh: "吉普车", against: "cheap", againstZh: "便宜" },
      { word: "joke", zh: "玩笑", against: "choke", againstZh: "窒息" },
    ],
    stage: 5 as const,
    whyHard: "汉语拼音 zh 是卷舌浊塞擦音，位置和后接元音都不一样。",
  },
  tr: {
    emoji: "🚂",
    manner: "affricate",
    place: "postalveolar",
    voiced: false,
    mouth: { jaw: 1, lips: "round", tongueX: 0, tongueY: 0, voiced: false, nasal: false },
    mouthText: {
      lips: "双唇收圆并向前突出",
      tongue: "舌尖上翘抵住上齿龈，摆出 [r] 的姿势，声带不振动",
      voice: "声带不振动",
    },
    letterPatterns: ["tr · tree / train", "tr · try / street"],
    commonErrors: ["读成 /tʃr/，tree 读成「缺瑞」", "读成中文「戳」"],
    minimalPairs: [
      { word: "tree", zh: "树", against: "three", againstZh: "三" },
      { word: "train", zh: "火车", against: "drain", againstZh: "排水" },
    ],
    stage: 5 as const,
    whyHard: "汉语拼音有 ch 没有 tr，孩子会把 tree 读成「戳瑞」。",
  },
  dr: {
    emoji: "🐉",
    manner: "affricate",
    place: "postalveolar",
    voiced: true,
    mouth: { jaw: 1, lips: "round", tongueX: 0, tongueY: 0, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇收圆并向前突出",
      tongue: "舌尖上翘抵住上齿龈，摆出 [r] 的姿势，声带振动",
      voice: "声带振动",
    },
    letterPatterns: ["dr · dress / drink", "dr · dream / drive"],
    commonErrors: ["读成 /dʒr/", "读成中文「桌」"],
    minimalPairs: [
      { word: "drain", zh: "排水", against: "train", againstZh: "火车" },
      { word: "dream", zh: "梦", against: "gleam", againstZh: "微光" },
    ],
    stage: 5 as const,
    whyHard: "和 tr 是清浊一对，孩子只会读清的那个。",
  },
  ts: {
    emoji: "🐈",
    manner: "affricate",
    place: "alveolar",
    voiced: false,
    mouth: { jaw: 1, lips: "spread", tongueX: 0, tongueY: 0, voiced: false, nasal: false },
    mouthText: {
      lips: "双唇自然张开",
      tongue: "舌尖先抵住上齿，气流从舌尖和齿龈间送出来",
      voice: "声带不振动",
    },
    letterPatterns: ["ts · cats / hats", "tes · cakes / notes"],
    commonErrors: ["拆成 /t/ + /s/ 两个音", "读成中文「次」"],
    minimalPairs: [
      { word: "cats", zh: "猫（复数）", against: "caps", againstZh: "帽子（复数）" },
      { word: "bets", zh: "打赌", against: "beds", againstZh: "床（复数）" },
    ],
    stage: 5 as const,
    whyHard: "它是 /t/ 和 /s/ 融成一个音，孩子会拆成两拍读。",
  },
  dz: {
    emoji: "🃏",
    manner: "affricate",
    place: "alveolar",
    voiced: true,
    mouth: { jaw: 1, lips: "spread", tongueX: 0, tongueY: 0, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇自然张开",
      tongue: "舌尖先抵住上齿，气流从舌尖和齿龈间送出来",
      voice: "声带振动",
    },
    letterPatterns: ["ds · beds / cards", "des · words / friends"],
    commonErrors: ["读成 /ts/，beds 读成 bets", "拆成 /d/ + /z/ 两个音"],
    minimalPairs: [
      { word: "beds", zh: "床（复数）", against: "bets", againstZh: "打赌" },
      { word: "cards", zh: "卡片（复数）", against: "carts", againstZh: "手推车（复数）" },
    ],
    stage: 5 as const,
    whyHard: "复数词尾 -ds 是最高频的读错点，孩子一律读成清音 /ts/。",
  },
  l: {
    emoji: "🪜",
    manner: "lateral",
    place: "alveolar",
    voiced: true,
    mouth: { jaw: 1, lips: "neutral", tongueX: 0, tongueY: 0, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇自然张开",
      tongue: "舌尖抵住上齿龈，气流从舌的两侧送出",
      voice: "声带振动",
    },
    letterPatterns: ["l · light / look", "ll · bell / yellow", "le · apple / table"],
    commonErrors: ["词尾 l 读成 /əʊ/（apple 读成「阿婆」）", "和 /r/ 混淆"],
    minimalPairs: [
      { word: "light", zh: "光", against: "right", againstZh: "右边" },
      { word: "glass", zh: "玻璃杯", against: "grass", againstZh: "草" },
    ],
    stage: 5 as const,
    whyHard: "词尾的 l 中文完全没有，孩子会读成「欧」。",
  },
  r: {
    emoji: "🐀",
    manner: "approximant",
    place: "postalveolar",
    voiced: true,
    mouth: { jaw: 1, lips: "round", tongueX: 1, tongueY: 1, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇稍向前突出",
      tongue: "舌尖上翘，但不接触任何部位",
      voice: "声带振动",
    },
    letterPatterns: ["r · red / run", "rr · carrot", "wr · write", "r 与元音组合 · ar / er / ir / or / ur"],
    commonErrors: ["读成中文「儿」", "英音里词尾 r 不发音，美音要卷舌"],
    minimalPairs: [
      { word: "right", zh: "右边", against: "light", againstZh: "光" },
      { word: "grass", zh: "草", against: "glass", againstZh: "玻璃杯" },
    ],
    stage: 5 as const,
    whyHard: "英音只在元音前发 /r/，美音要卷舌 —— 两套差别最大的就是它。",
  },
  m: {
    emoji: "🗺️",
    manner: "nasal",
    place: "bilabial",
    voiced: true,
    mouth: { jaw: 0, lips: "closed", tongueX: 1, tongueY: 1, voiced: true, nasal: true },
    mouthText: {
      lips: "双唇紧闭",
      tongue: "舌自然平放",
      voice: "声带振动，气流从鼻腔出来",
    },
    letterPatterns: ["m · map / my", "mm · summer", "mb · climb"],
    commonErrors: ["词尾 m 没闭紧", "和 /n/ 混淆（some / sun）"],
    minimalPairs: [
      { word: "some", zh: "一些", against: "sun", againstZh: "太阳" },
      { word: "map", zh: "地图", against: "nap", againstZh: "小睡" },
    ],
    stage: 5 as const,
    whyHard: "词尾闭嘴音孩子做不实，sum 听起来像 sun。",
  },
  n: {
    emoji: "🥅",
    manner: "nasal",
    place: "alveolar",
    voiced: true,
    mouth: { jaw: 1, lips: "neutral", tongueX: 0, tongueY: 0, voiced: true, nasal: true },
    mouthText: {
      lips: "双唇微开",
      tongue: "舌尖抵住上齿龈",
      voice: "声带振动，气流从鼻腔出来",
    },
    letterPatterns: ["n · net / no", "nn · dinner", "kn · know"],
    commonErrors: ["和 /ŋ/ 混淆（thin / thing）", "和 /l/ 混淆"],
    minimalPairs: [
      { word: "sun", zh: "太阳", against: "sung", againstZh: "唱（过去分词）" },
      { word: "nap", zh: "小睡", against: "map", againstZh: "地图" },
    ],
    stage: 5 as const,
    whyHard: "汉语拼音的 n 和 ng 分得清，但英语里 thing 后面不能加 g。",
  },
  ŋ: {
    emoji: "🥁",
    manner: "nasal",
    place: "velar",
    voiced: true,
    mouth: { jaw: 1, lips: "neutral", tongueX: 2, tongueY: 0, voiced: true, nasal: true },
    mouthText: {
      lips: "双唇自然张开",
      tongue: "舌后部抵住软腭，舌尖不碰上齿龈",
      voice: "声带振动，气流从鼻腔出来",
    },
    letterPatterns: ["ng · sing / long", "ng · thing / morning", "n · think / bank"],
    commonErrors: ["读成 /n/ + /g/，sing 读成「辛格」", "读成 /n/（thin / thing 不分）"],
    minimalPairs: [
      { word: "sing", zh: "唱歌", against: "sin", againstZh: "罪" },
      { word: "thing", zh: "东西", against: "thin", againstZh: "瘦的" },
    ],
    stage: 5 as const,
    whyHard: "词尾 /ŋ/ 后面绝不能加 /g/，孩子读 sing 会多一个「格」。",
  },
  j: {
    emoji: "🧶",
    manner: "approximant",
    place: "palatal",
    voiced: true,
    mouth: { jaw: 1, lips: "spread", tongueX: 0, tongueY: 0, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇向两边展开，像微笑",
      tongue: "舌前部抬向硬腭，快速滑向后面的元音",
      voice: "声带振动",
    },
    letterPatterns: ["y · yes / you", "y · year / yellow", "u · use / music"],
    commonErrors: ["读成中文「衣」太摩擦", "和 /dʒ/ 混淆"],
    minimalPairs: [
      { word: "yes", zh: "是", against: "less", againstZh: "更少" },
      { word: "year", zh: "年", against: "ear", againstZh: "耳朵" },
    ],
    stage: 6 as const,
    whyHard: "它是「半元音」，只出现一瞬间，孩子会读成完整的长音「衣」。",
  },
  w: {
    emoji: "🕸️",
    manner: "approximant",
    place: "labiovelar",
    voiced: true,
    mouth: { jaw: 1, lips: "round", tongueX: 2, tongueY: 0, voiced: true, nasal: false },
    mouthText: {
      lips: "双唇收圆并向前突出",
      tongue: "舌后部抬向软腭，快速滑向后面的元音",
      voice: "声带振动",
    },
    letterPatterns: ["w · we / wet", "wh · what / when", "u · quick / queen"],
    commonErrors: ["读成中文「我」带圆唇过长", "和 /v/ 混淆（wet / vet）"],
    minimalPairs: [
      { word: "west", zh: "西", against: "vest", againstZh: "背心" },
      { word: "wet", zh: "湿的", against: "vet", againstZh: "兽医" },
    ],
    stage: 6 as const,
    whyHard: "中文「我」的起始音接近 /w/，孩子会把 what 读成「沃特」。",
  },
}

/** 48 条详情数据，按 `ipa` 索引。键必须与 `PHONEME_GROUPS` 的 ipa 一一对应。 */
export const PHONEME_DETAILS: Record<string, PhonemeDetail> = Object.fromEntries(
  Object.entries(V).map(([ipa, d]) => [
    ipa,
    {
      ipa,
      emoji: d.emoji,
      manner: d.manner ?? null,
      place: d.place ?? null,
      vowelPos: d.vowelPos ?? null,
      height: d.height ?? null,
      // 元音默认浊音，辅音必须显式声明清浊
      voiced: d.voiced ?? d.mouth.voiced,
      glide: d.glide ?? null,
      mouth: d.mouth,
      mouthText: d.mouthText,
      letterPatterns: d.letterPatterns,
      commonErrors: d.commonErrors,
      minimalPairs: d.minimalPairs,
      stage: d.stage,
      whyHard: d.whyHard,
    } satisfies PhonemeDetail,
  ]),
)

export function getPhonemeDetail(ipa: string): PhonemeDetail | null {
  return PHONEME_DETAILS[ipa] ?? null
}

/** 按 7 天营的阶段分组，键是 stage 1-6 */
export function groupDetailsByStage(): { stage: 1 | 2 | 3 | 4 | 5 | 6; label: string; ipas: string[] }[] {
  const buckets = new Map<number, string[]>()
  for (const detail of Object.values(PHONEME_DETAILS)) {
    const list = buckets.get(detail.stage) ?? []
    list.push(detail.ipa)
    buckets.set(detail.stage, list)
  }
  return ([1, 2, 3, 4, 5, 6] as const).map((stage) => ({
    stage,
    label: STAGE_LABELS[stage],
    ipas: buckets.get(stage) ?? [],
  }))
}

/** 七个阶段的名称，用于「按阶段学」的视图与 7 天营课表 */
export const STAGE_LABELS: Record<1 | 2 | 3 | 4 | 5 | 6, string> = {
  1: "第 1 天 · 前中元音",
  2: "第 2 天 · 后元音",
  3: "第 3 天 · 双元音",
  4: "第 4 天 · 爆破与摩擦",
  5: "第 5 天 · 破擦与鼻音",
  6: "第 6 天 · 半元音",
}
