# 拼读（blending）

> 目标：让用户听到「n + aʊ = now」，而不是只听到两个孤立的音。
>
> 2026-11 落地。本文记三件事：这个概念到底该长什么样、纯前端那版怎么做的、
> 以及 eSpeak 那条路踩到了什么（它**不吃 IPA**）。

---

## 一、这是什么

英语教学里的学名是 **blending**（拼读），自然拼读法的核心动作之一。标准呈现是
三段递进，不是三段并列：

```
分音          连读          整词
n    aʊ   →   naʊ    →    now
```

本站原来只做得到第一段：点 `n` 响 `n`，点 `aʊ` 响 `aʊ`。

---

## 二、A 版：48 条单音 + 整词 TTS（已上线）

### 为什么第三段用整词 TTS 而不是"合成"

单音节词的整词发音**本身就是那个音节**。所以第三段直接播整词（有道 TTS）：
零新素材、零后端改动，而且它同时是**校准器**——前两段告诉你"是哪几个音"，
第三段告诉你"连起来到底怎么念"。

### 放行条件很窄

只有**恰好一个元音**（双元音算一个）才出「拼读」按钮：

| 词 | 音标 | 能否拼读 |
|---|---|---|
| now | naʊ | ✅ 2 步 |
| cat | kæt | ✅ 3 步 |
| ship | ʃɪp | ✅ |
| banana | bəˈnɑːnə | ❌ 三个元音 |
| ɔː | ɔː | ❌ 只有一个音素 |
| hmm | hm | ❌ 没有元音 |

多音节词不放行的理由：第三段要念整词，而整词不等于任何一个音节，放行了就是骗人。
**摆一个点了没用的按钮比没有更糟。**

### 代码

| 文件 | 职责 |
|---|---|
| `src/lib/phoneme-audio.ts` | `playPhonemeAudioAsync()`：播完才 resolve，且复用同一个 `current`，中途被打断能立刻退出 |
| `src/lib/phoneme-blend.ts` | `analyzeBlend()` 纯函数判定 + `playBlend()` 跑序列 |
| `src/components/home/phonetics/PhoneticSymbols.tsx` | `blendWord` 属性 → 渲染「拼读」按钮、逐步高亮 |
| `src/components/home/learn/WordDetailCard.tsx` | 单词卡传 `blendWord={data.word}` |

交互：点一次开始，再点一次取消。组件卸载时 `stopBlend()` 一起停，
否则一条长序列会跟着用户跑到下一页。

---

## 三、B 版：eSpeak 音素合成（2026-11，能力已通）

### 关键发现：eSpeak **不吃 IPA**

直觉写法 `espeak-ng '[[naʊ]]'` 只会解析出 `n'a` —— 它在 `[[ ]]` 里收的是
**自己的音素助记符**，遇到非 ASCII 字符就停下：

```
[[kæt]]   →  k        （丢掉了 æ 和 t）
[[naʊ]]   →  n'a
```

必须先把 IPA 转成助记符：

```
kæt  →  kat
naʊ  →  naU
bɜːd →  b3:d
```

映射表在 `src/lib/ipa-speech.ts` 的 `IPA_TO_ESPEAK`，48 个音标全覆盖。

### 映射表靠什么验证

拿 eSpeak 对**单词文本**的转录，与我们对**音标串**的转录对比，两边应当一致：

```
OK   cat      kæt      → kat
OK   now      naʊ      → naU
OK   ship     ʃɪp      → SIp
OK   bird     bɜːd     → b3:d
OK   vision   ˈvɪʒən   → 'vIZ@n
OK   jam      dʒæm     → dZam
一致性 12 / 15，失败 0
```

另外 3 个（`banana` / `car` / `near`）的差异**全部来自 eSpeak 默认美音带 r 音**
（`kA@` vs `kA:`），不是映射错。复跑：

```bash
ESPEAK_BIN=/usr/bin/espeak-ng npx tsx scripts/verify-espeak-ipa.ts
```

### 第二个坑：`-q` 会把音频合成一起关掉

`-q` 是"不要出声"，用它配 `-w out.wav` 会得到一个 **0 字节**文件。
只写 `-w` 就够了（实测每个音节 wav 约 28KB）。这个坑写在
`synthesizeIpaWav()` 的注释里。

### 接口与缓存

`GET /api/ipa/tts?ipa=naʊ&voice=en-gb` → `audio/wav`

- 缓存走 `tts_cache`：`cacheKey = sha256("ipa|voice|ipa")`，
  `voiceName = "ipa:espeak:en-gb"`，命中即零成本、带 `immutable` 强缓存头
- 非法音标在**合成前**就 400（`canSynthesizeIpa()` 严格模式：有一个音素认不出就整段拒绝，
  不做近似替换——少念一个音的假音频比没声音更难察觉）
- 二进制没装 → 503 + `code: "unconfigured"`

### 目前唯一的消费者：整词兜底

`playBlend()` 的最后一段如果 `globalSpeak()` 没起来（有道配额/网络/自动播放被拦），
就用这段音标自己合成一次。前三段都放出来了、第三段哑掉，用户会以为"这个词念不出来"。

### 还没做：多音节词的逐音节

那才是 B 版真正的用武之地（`banana` → `bə` / `nɑː` / `nə`），但它需要**音节切分**，
而音节边界不能靠"看到元音就切"来猜（`ˈbə.nɑː.nə` 与 `bən.ɑː.nə` 听着完全不同）。
要做就得先有切分表或强制对齐，是独立一件事，当前不在范围内。

---

## 四、部署要求（B 版）

服务器需要 `espeak-ng`：

```bash
yum install -y espeak-ng          # CentOS 8 AppStream 里有 1.49.2
export ESPEAK_BIN=/usr/bin/espeak-ng
```

**没装也不会坏**：`/api/ipa/tts` 返回 503 `unconfigured`，拼读 A 版照常工作。

> 生产环境截至本文写作**尚未安装**。验证是在 `/tmp/espeak/` 里用解包的 RPM 做的
> （`yum install --downloadonly` + `rpm2cpio`，不落系统），所以线上目前走的是兜底路径。

---

## 五、验收清单

音频只能在浏览器里听，以下是要人工过的：

- [ ] `now` → n → aʊ → now，三段对得上
- [ ] `cat` → k → æ → t → cat
- [ ] `banana` → **没有**拼读按钮
- [ ] 拼读进行中点「拼读」能取消
- [ ] 拼读进行中切换词条，声音立刻停
- [ ] 第一段的辅音**没有**带出「ə」尾音（若有，是素材问题，不是拼接逻辑问题）
- [ ] 断网时点拼读：前三段无声、整词兜底也失败，界面不报错、按钮复位
