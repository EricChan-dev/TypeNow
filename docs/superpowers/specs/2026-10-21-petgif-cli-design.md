# PetGIF CLI 设计

## 目标

构建一个独立命令行工具 `petgif`，把绿幕视频转换为透明 GIF，并同时支持：

1. 本地视频输入：`petgif process input.mp4`。
2. 文生视频输入：`petgif generate "动物描述" --provider bailian`，调用阿里云百炼后再进入同一套处理链。

工具参考 `PC2005-cloud/dsh-pet` 的素材生成思路，但不搬运完整桌宠插件；本项目只负责可复用的素材生产流水线，便于扩展猫、狗、兔子等动物。`dsh-pet` 代码可按 MIT 许可参考；不直接复用其受其他形象授权约束的角色素材。

## 范围与非目标

### 第一版范围

- 子命令模式 CLI。
- 绿幕视频逐帧去背景。
- 尺寸、帧率、循环方式配置。
- 输出透明 GIF 和任务 manifest。
- `process` 本地视频入口。
- `generate` 文生视频入口。
- 阿里云百炼 Provider，密钥读取环境变量 `BAILIAN_KEY`。
- Provider 可替换，为后续 Kling、Runway 等服务保留边界。
- `mock` Provider 用于无网络测试和完整链路验证。

### 非目标

- 不做 DSH 插件、Electron 桌面窗口、聊天、物理拖拽或会话状态联动。
- 不把 API 密钥写入代码、manifest 或日志。
- 不承诺 GIF 的半透明毛发边缘；GIF 仅支持透明/不透明。后续可增加 WebM Alpha 输出。

## 用户命令

```bash
petgif process input.mp4 --output cat.gif --width 256 --height 256 --fps 12 --loop pingpong
petgif generate "一只可爱的橘猫，轻微呼吸并眨眼，动作可循环，纯绿色背景" --provider bailian --output cat.gif
petgif generate "一只兔子" --provider mock --output rabbit.gif
petgif batch ./manifest.yaml
petgif providers
```

`process` 和 `generate` 共享所有后处理参数。`generate` 的 Provider 只负责提交任务、轮询任务、获得视频文件（或下载视频 URL）；抠图和 GIF 编码由本地流水线统一完成。

## 架构与模块边界

```text
CLI
├── process：读取本地视频
├── generate：调用 VideoProvider 后取得视频
├── batch：按清单批量执行
└── providers：列出 Provider

输入层
├── FileVideoSource
└── GeneratedVideoSource

媒体处理层
├── VideoReader / FFmpeg bridge
├── GreenScreenProcessor
├── FramePipeline（缩放、裁剪、FPS、ping-pong）
└── TransparentGifEncoder

基础设施
├── VideoProvider interface
├── BailianVideoProvider
├── MockVideoProvider
└── ManifestWriter
```

模块通过文件路径和明确的数据结构通信，Provider 不依赖媒体处理实现；同一套后处理可用于本地视频和任何生成服务。

## 百炼 Provider

- 从进程环境读取 `BAILIAN_KEY`；缺失时立即给出配置错误并返回非零退出码。
- 提交文生视频请求，轮询任务状态，处理成功/失败/超时状态，并下载结果到任务临时目录。
- 模型名、轮询间隔、超时时间和请求参数通过配置或 CLI 参数提供，避免将平台细节散落在核心流程中。
- 日志只能记录任务 ID、阶段和可诊断错误，不输出 Key、完整 Authorization 头或敏感响应。
- HTTP 错误、生成失败、超时、下载失败都转换为稳定的 CLI 错误类别。

百炼具体模型和请求字段以当前账号可用 API 为准，Provider 通过适配器隔离变更；不把“免费模型”硬编码为不可替换的核心假设。

## 绿幕与 GIF 处理

1. FFmpeg 解码输入视频帧并统一时间基。
2. 按绿幕色相/颜色距离和容差生成透明掩码。
3. 对掩码做边缘收缩与去绿边，保留主体轮廓。
4. 按目标尺寸和 FPS 缩放/采样。
5. 根据 `loop` 选择原序循环或 `pingpong`（正向后倒放）。
6. 量化为 GIF 调色板并写入透明索引。
7. 生成输出 GIF；必要时保留中间帧目录用于诊断。

默认建议：256×256、12 FPS、`pingpong`。工具应在处理前校验视频存在、格式可解码、时长/帧数合理，并在没有明显绿幕时给出警告或失败提示（策略由参数控制）。

## 输出与 manifest

默认输出：

```text
cat.gif
cat.manifest.json
```

manifest 记录输入来源类型、输入文件摘要、Provider 名称（如有）、非敏感提示词、输出路径、宽高、FPS、循环模式、绿幕参数、处理时间、工具版本和状态。不得写入 API Key、Authorization、原始敏感响应或临时凭据。

## 错误处理

错误包括：FFmpeg 未安装、输入不存在、格式不可解码、绿幕检测失败、输出目录不可写、尺寸/FPS/帧数过大、Provider 未配置、HTTP 错误、生成超时和下载失败。所有失败返回非零退出码；批处理继续/停止策略在 manifest 中显式配置，并保留每项结果。

## 测试与验收

- 纯逻辑单测：参数解析、循环帧序列、绿幕颜色距离、manifest 脱敏、错误分类。
- 媒体集成测试：使用固定短绿幕样例验证 GIF 可读、尺寸/FPS/帧数正确、背景透明。
- Provider 测试：mock HTTP 响应覆盖提交、轮询中、成功、失败、超时、下载失败；使用假 Key，禁止真实 Key 进入测试输出。
- CLI 验收：`process` 和 `generate --provider mock` 都能产出 GIF 与 manifest；未设置 `BAILIAN_KEY` 时 `generate --provider bailian` 明确失败。
- 百炼真实验证：由用户在本机配置 `BAILIAN_KEY` 后执行小规模真实任务，检查生成视频能进入相同抠图链路；不在仓库保存密钥或真实生成产物。
