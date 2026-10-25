# 句图：命名约定与规格

**把图丢进 `public/images/sentences/`，练习页就会显示** —— 不需要改代码、不需要重新构建。

## 命名规则

文件名 = `hash(normalizeSentenceKey(句子))` + 扩展名。

- 归一化：弯引号折成 ASCII → 小写 → 非字母数字（撇号除外）折成空格 → 压空格 → trim
- 哈希：两段 32 位 FNV-1a 拼成 16 位十六进制，取前 12 位
- 扩展名优先级：`webp` > `jpg` > `png`

例：`Whose toy boat is this?` → 归一化 `whose toy boat is this` → `bbf449d76e0c.webp`

## 怎么算文件名

```bash
pnpm images:sentence-name "Whose toy boat is this?"
# → whose toy boat is this  =>  bbf449d76e0c.webp
```

批量的话，生成脚本直接用 `sentenceImageStem()`（`src/lib/sentence-images.ts`），
保证与运行时逐字一致。

## 规格

- 960×540 WebP（q82），约 45KB
- 风格对齐词图：扁平卡通、粗深色描边、浅色干净背景、画面无文字
- 一句一张、不可复用；没有图的句子整块不渲染（不会出现空占位框）

## 生效时机

新文件落下后最多 30 秒（`/api/sentence-images` 的目录缓存）在下次进练习页时出现。
