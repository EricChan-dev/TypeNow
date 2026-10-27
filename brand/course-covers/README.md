# 课程封面模板（2026-11 零基础批次）

「图库实拍 + 真字体排版」的封面出图方案。产生的成品是**静态 WebP**，渲染时用到的中文字体
（圆体/楷体/翩翩体/宋体）只在本机出图时使用，不进网页、不构成字体分发。

## 为什么不用 AI 出图

2026-11 之前的封面是外部 AI 工具出的图，**标题直接烘焙在图里**（粗描边中文字），
字体、字距、描边都不受控，和卡片下方的课程名重复，一眼 AI。
新方案把标题从图里拿出来，用真字体排版叠在图上；图源改用 Pexels（商用免费、无需署名）。

## 成品与上线链路

封面**不进 git**（`/public/images/courses/` 在 .gitignore 里，全站 1000+ 张，进仓库会把仓库撑爆）。

1. 出图落到 `public/images/courses/<courseId>.webp`（1440×960，质量 82，单张 17–83KB）
2. 临时把 `courses.cover_url` 指到 `/images/courses/<courseId>.webp`
3. 跑 `npx tsx scripts/upload-covers-oss.ts --apply` —— 它会
   上传到 OSS（对象名带内容哈希 `<courseId>.<sha8>.webp`，URL 版本化、可 immutable 缓存）
   并把 `cover_url` 重写成 `https://cdn.typenow.cn/courses/<courseId>.<sha8>.webp`
4. 该脚本自带 dry-run 与写库前备份（`db-backup/cover-urls-before-oss-*.json`）

所以**封面换图不需要发版**：改的是数据库 + OSS，静态文件不在构建产物里。

## 出图步骤

1. `template.html` 里每张封面是一个 `1440×960` 的 `.cv` 块，`2` 列排布。
2. 用 headless Chrome 以 `2880×6720` 视口截图（`--allow-file-access-from-files`，字体才生效）：
   ```js
   Emulation.setDeviceMetricsOverride({ width: 2880, height: 7000, deviceScaleFactor: 1 })
   Page.captureScreenshot({ clip: { x: 0, y: 0, width: 2880, height: 6720 }, captureBeyondViewport: true })
   ```
3. 按 1440×960 九宫格裁切 → 转 WebP（quality 82）→ 覆盖 `public/images/courses/<courseId>.webp`。

## 图源（Pexels，可商用、无需署名）

| 封面 | photo id | 出处 |
|---|---|---|
| 生活场景常用简单表达 | 36765286 | https://www.pexels.com/photo/36765286/ |
| 零基础英语生活常用表达 | 36729735 | https://www.pexels.com/photo/36729735/ |
| 少儿英语启蒙300句 | 8422132 | https://www.pexels.com/photo/8422132/ |
| 幼儿英语启蒙100句 | 8923081 | https://www.pexels.com/photo/8923081/ |
| 零基础学英语（动物/星期/水果） | 30176144 | https://www.pexels.com/photo/30176144/ |
| 26个英文字母 | 6482218 | https://www.pexels.com/photo/6482218/ |
| 小菜自学英语 | 4145190 | https://www.pexels.com/photo/4145190/ |

## 排版手法（下一批可复用）

圆体撞色 / 楷体+荧光笔+朱红章 / **圆弧排版**（SVG `textPath`）/ 手写体+虚线圆徽 /
**渐变文字**（`background-clip:text`）/ 描边空心字（`-webkit-text-stroke`）/
**竖排**（`writing-mode:vertical-rl`）/ 超大描边数字 / 纸感笔记 / 书封衬线 /
渐变音标 / 彩色网格 / 环形小字（`textPath` 闭环）。
