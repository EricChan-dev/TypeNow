# 本地词库种子（ECDICT 派生）

给单词卡补「中文释义 / 考纲 / 柯林斯星级 / 词频 / 变位」用的本地表。**不是** ECDICT
全量库的拷贝，只取了我们语料里出现过的词。

| 文件 | 行数 | 大小 | 内容 |
|---|---|---|---|
| `ecdict-words.tsv` | 33,702 | 3.7MB | 10 列，见下 |
| `unresolved.tsv` | 10,056 | 227KB | `word / freq / category` —— 拿不到音标的，留档备查 |
| `ECDICT-LICENSE.txt` | — | — | 上游 MIT 声明（派生数据必须带） |

## `ecdict-words.tsv` 列

| 列 | 说明 |
|---|---|
| `word` | 我们语料里的词形（小写） |
| `phonetic` | 音标，**已归一化**；但见下面「音标只放行 31%」 |
| `source` | `ecdict`（29,367）/ `lemma`（3,694，靠 `exchange` 的原形借来）/ `morph`（641，靠词形规则还原） |
| `zh` | 中文释义，按词性分组，组间用 `¦` 分隔。行业标注（`[计]`/`[网络]`）已剔除 |
| `collins` | 柯林斯星级 1–5，0 = 无 |
| `oxford` | `1` = 牛津 3000 核心词 |
| `tag` | 考纲码，空格分隔：`zk gk cet4 cet6 ky toefl ielts gre` |
| `bnc` / `frq` | 两个词频序号，0 = 无 |
| `exchange` | 变位串，`s:arms/p:armed/...`，由 `lib/ecdict` 翻成中文标签 |

`unresolved.tsv` 的 `category`：

| category | 条数 | 说明 |
|---|---|---|
| `absent` | 4,252 | ECDICT 根本没有。多为教材人名 `peppa` / `wukong` / `lingling` / `mowgli` |
| `ecdict_no_phonetic` | 3,030 | 有词条但该条没音标。`sth` `sb` `online` `wang` `th` 这类 |
| `possessive` | 1,948 | `X's`。其中 1,532 个能拿到原形音标，补 `/s/ /z/ /ɪz/` 需单独拍板 |
| `apostrophe` | 826 | 其余含撇号：`teachers'`（复数所有格）、`chang'e`、`tian'anmen` |

**没有任何一条被编造过音标。** 拿不到就留空，由界面回落到 `sentences.words[].chinese` 或干脆不显示。

---

## 音标只放行 31%（重要）

ECDICT 的音标**不属于本站那套 48 音标表**，它用的是另一套简化写法：

```
ECDICT      本站 48 音标
nau      →  naʊ      （now）
ai       →  aɪ       （eyes）
beis     →  beɪs     （base）
```

`splitPhonetic()` 会把这些 `a` `i` `u` 当成未知字符。实测 33,702 行里**只有 10,573 行
（31.37%）能被完整切分**。

所以 `lib/ecdict.ts` 的处理是：**只在这条音标能完整切分时才返回 `phonetic`**，
切不了的原样留在 `phoneticRaw` 里备查。宁可少给，也不给一串连不上点的符号。

要真正把覆盖率提上去，得先做一套**经过校验的音素映射表**（`i→ɪ`、`u→ʊ`、`a→?`…），
并且抽样核对，那是独立的一件事。体检脚本：

```bash
npx tsx scripts/audit-ecdict-seed.ts
```

---

## 字符归一化

ECDICT 的 `phonetic` 列编码极不统一，直接喂 `splitPhonetic()` 会有大量音素变 `unknown`。
本文件已按下列表清洗，**共改动 27,279 / 33,701 行**：

| 原字符 | 码位 | 改为 | 影响行数 | 判定依据 |
|---|---|---|---|---|
| `'` | U+0027 | `ˈ` | 23,767 | ASCII 撇号当主重音 |
| `ә` | U+04D9（**西里尔** schwa） | `ə` U+0259 | 18,045 | 同形异码，比真 IPA `ə` 还多 4 倍 |
| `:` | U+003A | `ː` U+02D0 | 9,893 | ASCII 冒号当长音符 |
| `,` | U+002C | `ˌ` | 853 | ASCII 逗号当次重音（`,eɪ biː ˈsiː`） |
| `^` | U+005E | `g` | 333 | 样本全部对应 g：`agnes ˈægnis`、`analog ˈænəlɔg` |
| `\`（连续一到多个） | U+005C | `ɜ` | 260 | `bert bɜːt`、`cern sɜːn` |
| `є` | U+0454（西里尔） | `e` | 289 | 样本均为 `eə`：`aerial ˈeəriəl` |
| `ɛ` | U+025B | `e` | 41 | 48 音标表用 `e` 不用 `ɛ` |
| `ε` | U+03B5（希腊） | `e` | 22 | 同上 |
| `ɚ` / `ɝ` | U+025A / U+025D | `ər` / `ɜːr` | 16 / 1 | 卷舌 schwa 展开 |
| `ˊ` | U+02CA | `ˈ` | 12 | 重音符号变体 |
| `ɵ` | U+0275 | `ə` | 3 | 明显误写：`ˈselɪbreɪʃɵnz` |
| `;` `；` | — | 截断取第一个读音 | 79 | `ˌænəˈsteɪzjə; ˌɑːnəˈstɑːʃə` 是两个读音 |

保留不动：`.` `-` `(` `)` 空格 `[` `]` —— 都在 `PhoneticSymbols` 的 `BREAK` 集合里。
`ɡ`(U+0261) 保留，`phonetic-split.ts` 的 `ALIAS` 已认它。

---

## 数据来源与授权

- 上游：https://github.com/skywind3000/ECDICT —— 770,609 词条，**MIT**，© 2025 Linwei
- 只取 `word` / `phonetic` / `translation` / `collins` / `oxford` / `tag` / `bnc` / `frq` / `exchange`
  九列，并按语料词表过滤
- 完整声明见 `ECDICT-LICENSE.txt`

注意 ECDICT **不是全量带音标**：770,609 条里只有 218,063 条（28.3%）有 `phonetic`。

---

## 怎么重新生成

词表来自生产库，不能全自动。完整步骤：

1. 在能连生产库的机器上导出语料词表（只读）：

   ```sql
   SELECT english FROM sentences WHERE deleted_at IS NULL AND english IS NOT NULL
   ```
   按 `slot-phonetics.ts` 的 `normalizePhoneticWord()` 口径切词、小写、去首尾标点、计数。

2. 取 ECDICT 的 csv（`raw.githubusercontent.com` 在国内被墙，走 codeload）：

   ```bash
   curl -sSL -o ecdict.tar.gz \
     https://codeload.github.com/skywind3000/ECDICT/tar.gz/refs/heads/master
   tar -xzOf ecdict.tar.gz '*/ecdict.csv' > ecdict.csv
   ```

3. 对每个词依次尝试：自身 → `exchange` 的 `0:` 原形 → 词形规则还原。
4. 中文去掉 `[计]`/`[网络]` 这类整行行业标注，组间用 `¦` 连接。
5. 音标按上表归一化。
6. 复核：`npx tsx scripts/audit-ecdict-seed.ts` 应报告「可完整切分 10,573 行 ≈ 31.37%」。

> 上次生成：2026-11-03，语料 702,788 条活跃句 / 43,758 个唯一词形。
> 库在长，这个数字会变，重跑前先重算。
