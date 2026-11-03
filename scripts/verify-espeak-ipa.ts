/**
 * 校验 `IPA_TO_ESPEAK` 映射表：拿 eSpeak 对**单词文本**的转录，与我们对**音标串**
 * 的转录做对比，两边应当一致。
 *
 * 为什么需要它：eSpeak 的 `[[ ]]` 收的是它自己的音素助记符，不是 IPA。这张映射表
 * 是靠 `-x` 输出反推出来的，改一个字符就可能让某个元音变成另一个音——而这种错
 * 在音频里听起来"差不多"，只有对比才抓得住。
 *
 * 用法（需要 eSpeak 二进制）：
 *   ESPEAK_BIN=/tmp/espeak/root/usr/bin/espeak-ng \
 *   LD_LIBRARY_PATH=... ESPEAK_DATA_PATH=... \
 *   npx tsx scripts/verify-espeak-ipa.ts
 *
 * 已知差异（不是映射错，别去"修"）：
 *   · banana —— espeak 把第一个元音转录成 `a`，我们按 `/ə/` 记
 *   · car / near —— espeak 默认美音带 r 音（`A@` / `i@3`），本站音标表按英式无 r
 */
import { spawnSync } from "node:child_process"
import { espeakBinary, toEspeakPhonemes } from "../src/lib/ipa-speech"

const CASES: { word: string; ipa: string }[] = [
  { word: "cat", ipa: "kæt" },
  { word: "now", ipa: "naʊ" },
  { word: "ship", ipa: "ʃɪp" },
  { word: "book", ipa: "bʊk" },
  { word: "banana", ipa: "bəˈnɑːnə" },
  { word: "bird", ipa: "bɜːd" },
  { word: "car", ipa: "kɑː" },
  { word: "saw", ipa: "sɔː" },
  { word: "tour", ipa: "tʊə" },
  { word: "near", ipa: "nɪə" },
  { word: "vision", ipa: "ˈvɪʒən" },
  { word: "dream", ipa: "driːm" },
  { word: "king", ipa: "kɪŋ" },
]

const KNOWN_RHOTIC = new Set(["banana", "car", "near"])

function phonemes(bin: string, text: string): string | null {
  const r = spawnSync(bin, ["-q", "-x", text], { encoding: "utf8" })
  if (r.error || r.status !== 0) return null
  return r.stdout
    .replace(/['#,\s]/g, "")
    .toLowerCase()
}

const bin = espeakBinary()
let ok = 0
let diff = 0
let skipped = 0

for (const { word, ipa } of CASES) {
  const mnemonic = toEspeakPhonemes(ipa)
  if (!mnemonic) {
    console.log(`${word.padEnd(10)} 映射失败 —— 音标 ${ipa}`)
    diff += 1
    continue
  }
  const a = phonemes(bin, word)
  const b = phonemes(bin, `[[${mnemonic}]]`)
  if (a === null || b === null) {
    console.log(`跳过 ${word} —— eSpeak 不可用（${bin}）`)
    skipped += 1
    continue
  }
  if (a === b) {
    ok += 1
    console.log(`OK   ${word.padEnd(10)} ${ipa.padEnd(12)} → ${mnemonic.padEnd(10)} ${a}`)
  } else if (KNOWN_RHOTIC.has(word)) {
    skipped += 1
    console.log(`已知 ${word.padEnd(10)} 文本=${a}  助记=${b}  （r 音差异，非映射错）`)
  } else {
    diff += 1
    console.log(`DIFF ${word.padEnd(10)} 文本=${a}  助记=${b}  映射=${mnemonic}`)
  }
}

console.log(`\n一致 ${ok} / 已知差异 ${skipped} / 失败 ${diff}`)
if (skipped === CASES.length) {
  console.log("eSpeak 不可用：设置 ESPEAK_BIN（必要时加 LD_LIBRARY_PATH / ESPEAK_DATA_PATH）")
  process.exit(0)
}
process.exit(diff > 0 ? 1 : 0)
