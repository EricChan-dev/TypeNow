/**
 * 音标视图层的派生数据 —— 把「第一期内容（phonetics.ts）」和「第二期结构化字段
 * （phonetics-detail.ts）」按 ipa 拼在一起，并给出各种分组。
 *
 * 单独一层的理由：
 *   · 五个视图（速览/图标/分类/单词/口型）都在问「这个音标是什么、属于哪一类」，
 *     放在组件里会让每个视图各写一份 join 逻辑，口径必然漂移；
 *   · 中英对照的分类名只该有一份，写在这里，视图层只负责排版。
 */
import { PHONEME_GROUPS, type Phoneme, type PhonemeType } from "./phonetics"
import { PHONEME_DETAILS, type Manner, type PhonemeDetail, type Place, type VowelPos } from "./phonetics-detail"

export interface PhonemeEntry {
  phoneme: Phoneme
  detail: PhonemeDetail | null
  type: PhonemeType
}

/** 48 个音标，按「单元音 → 双元音 → 辅音」的教材顺序 */
export const PHONEME_ENTRIES: PhonemeEntry[] = PHONEME_GROUPS.flatMap((group) =>
  group.items.map((phoneme) => ({
    phoneme,
    detail: PHONEME_DETAILS[phoneme.ipa] ?? null,
    type: group.type,
  }))
)

const ENTRY_BY_IPA = new Map(PHONEME_ENTRIES.map((e) => [e.phoneme.ipa, e]))

export function entryOf(ipa: string): PhonemeEntry | null {
  return ENTRY_BY_IPA.get(ipa) ?? null
}

export const TYPE_LABELS: Record<PhonemeType, string> = {
  vowel: "单元音",
  diphthong: "双元音",
  consonant: "辅音",
}

export const MANNER_LABELS: Record<Manner, string> = {
  plosive: "爆破音",
  fricative: "摩擦音",
  affricate: "破擦音",
  nasal: "鼻音",
  lateral: "舌侧音",
  approximant: "半元音",
}

export const MANNER_HINTS: Record<Manner, string> = {
  plosive: "先完全堵住气流，再突然放开，像放一个小鞭炮。",
  fricative: "留一条窄缝，让气流摩擦着挤出去，可以一直拉长。",
  affricate: "先堵住再放出一条缝，是「爆破 + 摩擦」的合体。",
  nasal: "嘴完全堵住，气流从鼻子出去。",
  lateral: "舌尖抵住上齿龈，气流从舌头两侧出去。",
  approximant: "两个发音器官只是靠近、不接触，一带而过。",
}

export const PLACE_LABELS: Record<Place, string> = {
  bilabial: "双唇",
  labiodental: "唇齿",
  dental: "齿间",
  alveolar: "齿龈",
  postalveolar: "齿龈后",
  palatal: "硬腭",
  velar: "软腭",
  glottal: "声门",
  labiovelar: "唇软腭",
}

export const VOWEL_POS_LABELS: Record<VowelPos, string> = {
  front: "前元音",
  central: "中元音",
  back: "后元音",
  closing: "开合双元音",
  centring: "集中双元音",
}

export const VOWEL_POS_HINTS: Record<VowelPos, string> = {
  front: "舌前部抬起，舌尖抵下齿。口型看得见，最好教。",
  central: "舌中部抬起，舌头最放松的一组。",
  back: "舌后部抬起，嘴唇多半要收圆。",
  closing: "由第一个音滑向 /ɪ/ 或 /ʊ/，口形从开到合。",
  centring: "由第一个音滑向 /ə/，口形趋于放松。",
}

/** 辅音按「发音方式」分组：爆破 6 / 摩擦 9 / 破擦 6 / 鼻音 3 / 舌侧 1 / 半元音 3 */
export const MANNER_GROUPS: { manner: Manner; label: string; hint: string; ipas: string[] }[] = (
  ["plosive", "fricative", "affricate", "nasal", "lateral", "approximant"] as const
).map((manner) => ({
  manner,
  label: MANNER_LABELS[manner],
  hint: MANNER_HINTS[manner],
  ipas: PHONEME_ENTRIES.filter((e) => e.detail?.manner === manner).map((e) => e.phoneme.ipa),
}))

/** 元音按前/中/后 + 开合/集中分组：前 4 / 中 3 / 后 5 / 开合 5 / 集中 3 */
export const VOWEL_POS_GROUPS: { vowelPos: VowelPos; label: string; hint: string; ipas: string[] }[] = (
  ["front", "central", "back", "closing", "centring"] as const
).map((vowelPos) => ({
  vowelPos,
  label: VOWEL_POS_LABELS[vowelPos],
  hint: VOWEL_POS_HINTS[vowelPos],
  ipas: PHONEME_ENTRIES.filter((e) => e.detail?.vowelPos === vowelPos).map((e) => e.phoneme.ipa),
}))

/** 清浊对照：成对的清浊辅音，用于「看清哪些音是一对」 */
export const VOICING_PAIRS: { voiceless: string; voiced: string; place: Place }[] = [
  { voiceless: "p", voiced: "b", place: "bilabial" },
  { voiceless: "t", voiced: "d", place: "alveolar" },
  { voiceless: "k", voiced: "g", place: "velar" },
  { voiceless: "f", voiced: "v", place: "labiodental" },
  { voiceless: "θ", voiced: "ð", place: "dental" },
  { voiceless: "s", voiced: "z", place: "alveolar" },
  { voiceless: "ʃ", voiced: "ʒ", place: "postalveolar" },
  { voiceless: "tʃ", voiced: "dʒ", place: "postalveolar" },
  { voiceless: "tr", voiced: "dr", place: "postalveolar" },
  { voiceless: "ts", voiced: "dz", place: "alveolar" },
]

/** 单元音的舌位网格：行 = 高低，列 = 前中后。没有音标的位置留空。 */
export const VOWEL_GRID_ROWS: {
  height: "close" | "nearClose" | "closeMid" | "mid" | "openMid" | "nearOpen" | "open"
  label: string
}[] = [
  { height: "close", label: "高（闭）" },
  { height: "nearClose", label: "次高" },
  { height: "closeMid", label: "半高" },
  { height: "mid", label: "中" },
  { height: "openMid", label: "半低" },
  { height: "nearOpen", label: "次低" },
  { height: "open", label: "低（开）" },
]

export function vowelAt(height: string, pos: VowelPos): string | null {
  const found = PHONEME_ENTRIES.find((e) => e.detail?.height === height && e.detail?.vowelPos === pos)
  return found?.phoneme.ipa ?? null
}
