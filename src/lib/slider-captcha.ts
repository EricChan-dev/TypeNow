/**
 * 图形滑块对齐验证码（服务端出题 + 服务端判分）。
 *
 * 防盗刷思路：发送短信验证码前，用户必须先把图形拖到缺口位置。关键安全性质是
 * **答案只存在服务端**（captcha_challenges.answer_x）——若由客户端出题/判分，
 * 脚本可以直接读到答案，验证码形同虚设。本文件只负责两件事：
 *
 *   1. generateSliderPuzzle() —— 出题：随机取一张风景实拍背景（public/captcha/
 *      backgrounds/），随机取一种图形（圆形/三角/五角星/爱心/齿轮/拼图……见
 *      SHAPE_FACTORIES），在随机位置把该图形连底图一起抠出来当拼图块，并把
 *      同一形状在背景上挖成暗色凹槽。返回背景/拼图两张 data URL 和答案 x。
 *   2. verifySliderAnswer() —— 纯函数判分：x 距答案 ±5px 内、拖拽时长合理、
 *      有轨迹。配合「一题一用、验一次即作废」（见路由），枚举 x 的成本被
 *      拉到每次都要重新取题。
 *
 * 客户端组件是 rc-slider-captcha（React 生态现成滑块），它只负责交互与收集
 * {x, duration, trail}；对错完全由这里说了算。
 *
 * 背景素材为什么是「预降质」的 PNG：合成后的背景要以 data URL 随题下发，320x160
 * 的实拍照片直接存 PNG 有 70~110KB（base64 后近 1.5 倍），手机上取一次题要等
 * 半秒以上。仓库里的素材在建仓时就做了「1px 均值模糊 + 每通道量化到 32 级」，
 * 体积降到 20~55KB，观感上仍是一张风景照，而缺口凹槽反而更容易辨认
 * （见 public/captcha/backgrounds/README.md 的生成命令）。
 */
import fs from "node:fs"
import path from "node:path"
import { PNG } from "pngjs"

// ─── 几何常量（与客户端 puzzleSize 约定一致，改这里要同步 UI） ────────────────
export const SLIDER_BG_WIDTH = 320
export const SLIDER_BG_HEIGHT = 160
export const SLIDER_PUZZLE_WIDTH = 60

/** 形状遮罩边长。拼图块与缺口共用同一张遮罩，两者的形状因此严格一致。 */
const MASK_SIZE = SLIDER_PUZZLE_WIDTH
/**
 * 形状外接半径。60 的框里四边各留 3px，形状最大到 ±27 —— 既不会贴边，
 * 又保证抠出来的块在 60x60 框里居中（见下面 rasterizeShape 的镜像处理）。
 */
const SHAPE_RADIUS = MASK_SIZE / 2 - 3

const GAP_MARGIN = 20 // 缺口左右留白（贴边时与边界难以区分）
const GAP_Y_MARGIN = 20

// 拼图对齐时，拼图块左缘允许落在的 x 范围（也是答案的取值范围）
export const SLIDER_MIN_X = GAP_MARGIN
export const SLIDER_MAX_X = SLIDER_BG_WIDTH - SLIDER_PUZZLE_WIDTH - GAP_MARGIN

// 判定容差：±5px。太小误伤触屏用户，太大降低脚本成本。
export const SLIDER_TOLERANCE_PX = 5

// 题目有效期：从出题（入库 expires_at）到提交判分的窗口。真人填手机号的
// 时间绰绰有余；过期题在 send-sms 认领时即判无效。
export const SLIDER_TTL_MS = 5 * 60 * 1000

// 拖拽时长合理性：rc-slider-captcha 的 duration 是按下到松开的毫秒数。
// 下限放宽到 120ms（快速轻扫也要这么久），上限 60s（再慢也是异常/重放）。
// 这两项防的是最懒的脚本；真屏障是服务端持有的答案 + 一题一用。
const MIN_DURATION_MS = 120
const MAX_DURATION_MS = 60_000

// 轨迹至少 2 个点：正常拖拽 rc-slider-captcha 一定会采集移动轨迹。
const MIN_TRAIL_POINTS = 2

// 缺口凹槽的压暗强度 / 描边提亮强度。凹槽偏深、描边偏亮，是为了让缺口在
// **任意**一张实拍背景上都能一眼看到（深色照片里靠描边，浅色照片里靠压暗）。
//
// 压暗用**乘法**（原像素 × (1-shade)）而不是往某个深色上混：
// 混深色会把纹理抹平，缺口看起来像贴了个黑饼；乘法只降亮度、保留照片本身的
// 色相与明暗层次，观感才像"照片上挖了个洞"。
const GAP_SHADE = 0.45
const GAP_RING_LIGHTEN = 0.72
const PIECE_EDGE_LIGHTEN = 0.7
/** 描边宽度（px），八邻域腐蚀的次数 */
const EDGE_WIDTH = 2

export interface SliderPuzzleImages {
  /** 背景图 data URL（320x160，缺口已画在上面） */
  background: string
  /** 拼图块 data URL（60x160，透明底，块贴左缘、纵向位置与缺口一致） */
  puzzle: string
  /** 答案：对齐时拼图块左缘的 x。只允许入库，绝不下发给客户端。 */
  answerX: number
  /** 本题用的图形名（仅用于日志/测试观察，不下发给客户端） */
  shape: string
  /** 本题用的背景名（仅用于日志/测试观察，不下发给客户端） */
  backgroundName: string
}

export interface SliderVerifyInput {
  /** 数据库里的正确答案 */
  expectedX: number
  /** 客户端回传的拼图左缘 x */
  x: unknown
  /** 客户端回传的拖拽时长 ms */
  duration: unknown
  /** 客户端回传的轨迹 [[x,y], ...] */
  trail?: unknown
}

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

function pick<T>(list: readonly T[]): T {
  return list[randInt(0, list.length - 1)]
}

// ─── 图形 ─────────────────────────────────────────────────────────────────────
//
// 每种图形用一组归一化顶点（|x|,|y| <= 1）描述，栅格化时按 x、y 各自的最大
// 幅值拉伸填满整个框 —— 于是「同一个多边形」在视觉上都能撑满 60x60，
// 三角形不会显得比圆形小一圈。
//
// 约束：**每种图形都必须左右对称**。栅格化时只算左半边再镜像到右边（见
// rasterizeShape），保证拼图块的水平包围盒严格居中于 u=30 ——
// 这是 rc-slider-captcha「块心 = 图片左缘 + 30」坐标约定的前提。

type Vec = readonly [number, number]

function polar(angle: number, radius: number): Vec {
  return [radius * Math.cos(angle), radius * Math.sin(angle)]
}

/** 正 n 边形，默认第一个顶点朝上（-90°），因此天然左右对称 */
function regular(n: number, rotation = -Math.PI / 2): Vec[] {
  return Array.from({ length: n }, (_, i) => polar(rotation + (i * Math.PI * 2) / n, 1))
}

/** 星形：2n 个顶点交替内外半径 */
function star(points: number, innerRatio: number): Vec[] {
  const verts: Vec[] = []
  for (let i = 0; i < points * 2; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / points
    verts.push(polar(angle, i % 2 === 0 ? 1 : innerRatio))
  }
  return verts
}

/** 爱心（经典心形参数曲线；y 取负是因为图像坐标向下增长） */
function heart(): Vec[] {
  const verts: Vec[] = []
  for (let i = 0; i < 120; i++) {
    const t = (i / 120) * Math.PI * 2
    const x = 16 * Math.sin(t) ** 3
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))
    verts.push([x / 17, y / 17])
  }
  return verts
}

/** 四叶花：极坐标 r = |cos(2θ)| */
function clover(): Vec[] {
  const verts: Vec[] = []
  for (let i = 0; i < 240; i++) {
    const t = (i / 240) * Math.PI * 2
    const r = Math.abs(Math.cos(2 * t))
    verts.push([r * Math.cos(t), r * Math.sin(t)])
  }
  return verts
}

/** 齿轮：每齿两个外顶点 + 两个内顶点，齿数取偶数且首齿朝上 → 左右对称 */
function gear(teeth = 10, innerRatio = 0.72): Vec[] {
  const verts: Vec[] = []
  const step = (Math.PI * 2) / teeth
  for (let i = 0; i < teeth; i++) {
    const a = -Math.PI / 2 + i * step
    verts.push(polar(a - step * 0.24, 1))
    verts.push(polar(a + step * 0.24, 1))
    verts.push(polar(a + step * 0.33, innerRatio))
    verts.push(polar(a + step * 0.67, innerRatio))
  }
  return verts
}

/** 拼图块：方形主体，上下各凸一个半圆榫头 */
function jigsaw(): Vec[] {
  const bump = 0.42
  const arc = 20
  const verts: Vec[] = [[-1, -1]]
  for (let i = 0; i <= arc; i++) {
    const a = Math.PI - (i / arc) * Math.PI
    verts.push([bump * Math.cos(a), -1 - bump * Math.sin(a)])
  }
  verts.push([1, -1], [1, 1])
  for (let i = 0; i <= arc; i++) {
    const a = (i / arc) * Math.PI
    verts.push([bump * Math.cos(a), 1 + bump * Math.sin(a)])
  }
  verts.push([-1, 1])
  return verts
}

/** 盾牌：上沿平直、两侧内收、底部收尖 */
function shield(): Vec[] {
  return [
    [-1, -1],
    [1, -1],
    [1, 0.15],
    [0.62, 0.6],
    [0, 1],
    [-0.62, 0.6],
    [-1, 0.15],
  ]
}

/** 定位水滴：上半是圆，下半收成尖 */
function pin(): Vec[] {
  const verts: Vec[] = []
  const cx = 0
  const cy = -0.35
  const r = 0.65
  for (let i = 0; i <= 24; i++) {
    const a = Math.PI + (i / 24) * Math.PI // 180° → 360°：图像坐标下的上半圆
    verts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)])
  }
  verts.push([0, 1])
  return verts
}

/**
 * 图形目录。key 是内部名（只出现在日志与测试里），value 是归一化顶点。
 * 加图形只需在这里加一条 —— 出题、判分、客户端都不需要改。
 */
const SHAPE_FACTORIES: Record<string, () => Vec[]> = {
  circle: () => regular(72),
  square: () => [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ],
  triangle: () => [
    [0, -1],
    [1, 1],
    [-1, 1],
  ],
  diamond: () => [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ],
  pentagon: () => regular(5),
  hexagon: () => regular(6),
  octagon: () => regular(8),
  star: () => star(5, 0.42),
  heart: heart,
  cross: () => [
    [-0.34, -1],
    [0.34, -1],
    [0.34, -0.34],
    [1, -0.34],
    [1, 0.34],
    [0.34, 0.34],
    [0.34, 1],
    [-0.34, 1],
    [-0.34, 0.34],
    [-1, 0.34],
    [-1, -0.34],
    [-0.34, -0.34],
  ],
  arrow: () => [
    [0, -1],
    [0.85, 0.05],
    [0.35, 0.05],
    [0.35, 1],
    [-0.35, 1],
    [-0.35, 0.05],
    [-0.85, 0.05],
  ],
  clover: clover,
  gear: gear,
  jigsaw: jigsaw,
  shield: shield,
  pin: pin,
}

/** 图形名清单（测试据此断言「图形不止一种」） */
export const SLIDER_SHAPES: readonly string[] = Object.keys(SHAPE_FACTORIES)

/** 遮罩里覆盖率达到该值即视为「实心」像素（用于腐蚀出描边） */
const SOLID_COVERAGE = 0.4

function pointInPolygon(poly: Vec[], x: number, y: number): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside
    }
  }
  return inside
}

/**
 * 把图形栅格化成 MASK_SIZE x MASK_SIZE 的覆盖率遮罩（0~1，带抗锯齿）。
 *
 * 只计算左半边（u = 1..MASK_SIZE/2）再镜像到右半边，因此遮罩**严格**左右对称，
 * 水平包围盒中心恰好落在像素 30 上。这一步是硬约束：rc-slider-captcha 以拼图
 * 图片左缘对齐滑块位置，块心必须等于左缘 + 30（见 slider-captcha.test.ts）。
 */
function rasterizeShape(verts: Vec[]): Float32Array {
  const maxX = Math.max(...verts.map((v) => Math.abs(v[0])))
  const maxY = Math.max(...verts.map((v) => Math.abs(v[1])))
  const poly = verts.map(([x, y]) => [x / maxX, y / maxY] as Vec)

  const half = MASK_SIZE / 2
  const coverage = new Float32Array(MASK_SIZE * MASK_SIZE)
  const samples = 3 // 3x3 超采样：形状斜边/曲线边缘才不会有锯齿
  for (let u = 1; u <= half; u++) {
    for (let v = 0; v < MASK_SIZE; v++) {
      let hits = 0
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const x = (u + (sx + 0.5) / samples - half) / SHAPE_RADIUS
          const y = (v + (sy + 0.5) / samples - half) / SHAPE_RADIUS
          if (pointInPolygon(poly, x, y)) hits++
        }
      }
      const value = hits / (samples * samples)
      coverage[v * MASK_SIZE + u] = value
      coverage[v * MASK_SIZE + (MASK_SIZE - u)] = value
    }
  }
  return coverage
}

/** 布尔遮罩（覆盖率超过阈值的像素） */
function solidMask(coverage: Float32Array): Uint8Array {
  const mask = new Uint8Array(coverage.length)
  for (let i = 0; i < coverage.length; i++) mask[i] = coverage[i] >= SOLID_COVERAGE ? 1 : 0
  return mask
}

/** 八邻域腐蚀 times 次：剩下的就是「离边界超过 times 像素」的内芯 */
function erode(mask: Uint8Array, times: number): Uint8Array {
  let current = mask
  for (let t = 0; t < times; t++) {
    const next = new Uint8Array(current.length)
    for (let v = 0; v < MASK_SIZE; v++) {
      for (let u = 0; u < MASK_SIZE; u++) {
        const i = v * MASK_SIZE + u
        if (!current[i]) continue
        let keep = 1
        for (let dy = -1; dy <= 1 && keep; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nu = u + dx
            const nv = v + dy
            if (nu < 0 || nv < 0 || nu >= MASK_SIZE || nv >= MASK_SIZE) continue
            if (!current[nv * MASK_SIZE + nu]) {
              keep = 0
              break
            }
          }
        }
        next[i] = keep
      }
    }
    current = next
  }
  return current
}

// ─── 背景素材 ─────────────────────────────────────────────────────────────────

const BACKGROUND_DIR = path.join(process.cwd(), "public", "captcha", "backgrounds")

/**
 * 已解码的背景缓存（进程级）。
 *
 * 素材是 320x160 PNG，单张解码后 200KB 原始像素；18 张全缓存也就 3.6MB，
 * 但省掉每次取题的 fs.read + PNG 解码（约 10ms）。懒加载 + 读不到就退回
 * 程序化渐变（见 drawGradientBackground），保证素材缺失时验证码不会整个挂掉。
 */
let backgroundCache: { name: string; data: Buffer }[] | null = null

export function listSliderBackgrounds(): string[] {
  try {
    return fs
      .readdirSync(BACKGROUND_DIR)
      .filter((f) => f.toLowerCase().endsWith(".png"))
      .sort()
  } catch {
    return []
  }
}

function loadBackgrounds(): { name: string; data: Buffer }[] {
  if (backgroundCache) return backgroundCache
  const loaded: { name: string; data: Buffer }[] = []
  for (const name of listSliderBackgrounds()) {
    try {
      const img = PNG.sync.read(fs.readFileSync(path.join(BACKGROUND_DIR, name)))
      if (img.width !== SLIDER_BG_WIDTH || img.height !== SLIDER_BG_HEIGHT) continue
      // 统一抹掉 alpha：下面的合成逻辑假设底色完全不透明（背景无透明像素是
      // 前端 <img> 与判分测试都依赖的性质）。
      for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255
      loaded.push({ name, data: Buffer.from(img.data) })
    } catch {
      // 单张素材坏了就跳过，不影响其它背景
    }
  }
  backgroundCache = loaded
  return loaded
}

/** 素材全丢时的兜底底色：随机色相竖向渐变 + 深浅圆斑纹理（远古实现，保留） */
function drawGradientBackground(bg: PNG): void {
  const baseHue = randInt(0, 359)
  const top = hslToRgb(baseHue, randInt(35, 60), randInt(55, 72))
  const bottom = hslToRgb((baseHue + randInt(40, 160)) % 360, randInt(35, 60), randInt(38, 55))
  for (let y = 0; y < SLIDER_BG_HEIGHT; y++) {
    const t = y / (SLIDER_BG_HEIGHT - 1)
    for (let x = 0; x < SLIDER_BG_WIDTH; x++) {
      setPx(
        bg,
        x,
        y,
        Math.round(top[0] + (bottom[0] - top[0]) * t),
        Math.round(top[1] + (bottom[1] - top[1]) * t),
        Math.round(top[2] + (bottom[2] - top[2]) * t),
      )
    }
  }
  const blobCount = randInt(6, 9)
  for (let i = 0; i < blobCount; i++) {
    const darker = i % 2 === 0
    fillCircle(
      bg,
      randInt(10, SLIDER_BG_WIDTH - 10),
      randInt(10, SLIDER_BG_HEIGHT - 10),
      randInt(8, 26),
      darker ? [20, 30, 45] : [250, 250, 255],
      randInt(18, 42) / 100,
    )
  }
}

// ─── 像素工具 ─────────────────────────────────────────────────────────────────

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs((2 * l) / 100 - 1)) * (s / 100)
  const hp = h / 60
  const x = c * (1 - Math.abs((hp % 2) - 1))
  let r = 0
  let g = 0
  let b = 0
  if (hp < 1) [r, g, b] = [c, x, 0]
  else if (hp < 2) [r, g, b] = [x, c, 0]
  else if (hp < 3) [r, g, b] = [0, c, x]
  else if (hp < 4) [r, g, b] = [0, x, c]
  else if (hp < 5) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  const m = l / 100 - c / 2
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)]
}

function setPx(img: PNG, x: number, y: number, r: number, g: number, b: number, a = 255): void {
  const idx = (img.width * y + x) << 2
  img.data[idx] = r
  img.data[idx + 1] = g
  img.data[idx + 2] = b
  img.data[idx + 3] = a
}

function getPx(img: PNG, x: number, y: number): [number, number, number] {
  const idx = (img.width * y + x) << 2
  return [img.data[idx], img.data[idx + 1], img.data[idx + 2]]
}

function toDataUrl(img: PNG): string {
  return `data:image/png;base64,${PNG.sync.write(img).toString("base64")}`
}

/** 在 img 上画一个实心圆（按 alpha 与底色插值） */
function fillCircle(
  img: PNG,
  cx: number,
  cy: number,
  radius: number,
  color: [number, number, number],
  alpha: number,
): void {
  const r2 = radius * radius
  for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(img.height - 1, Math.ceil(cy + radius)); y++) {
    for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(img.width - 1, Math.ceil(cx + radius)); x++) {
      const dx = x - cx
      const dy = y - cy
      if (dx * dx + dy * dy > r2) continue
      const [br, bgc, bb] = getPx(img, x, y)
      setPx(
        img,
        x,
        y,
        Math.round(br + (color[0] - br) * alpha),
        Math.round(bgc + (color[1] - bgc) * alpha),
        Math.round(bb + (color[2] - bb) * alpha),
      )
    }
  }
}

// ─── 出题 ─────────────────────────────────────────────────────────────────────

/**
 * 现画一张滑块验证码题：随机背景（风景实拍，素材缺失时退回程序化渐变）
 * + 随机图形 + 随机缺口位置。
 *
 * 图形与背景的随机都是独立均匀的：16 种图形 x 18 张背景 = 288 种组合，
 * 比原来「只有圆形 + 只有一张渐变」的观感丰富得多，也顺带让「记住形状位置」
 * 这类人工打标更难复用。
 */
export function generateSliderPuzzle(options?: { shape?: string }): SliderPuzzleImages {
  // options.shape 只给单测用：让它能逐个图形地验证遮罩形状是否正确，
  // 而不是靠随机撞 16 种图形（那种测试会偶发失败）。线上调用不传参。
  const shapeName = options?.shape ?? pick(SLIDER_SHAPES)
  const factory = SHAPE_FACTORIES[shapeName]
  if (!factory) throw new Error(`unknown slider captcha shape: ${shapeName}`)
  const coverage = rasterizeShape(factory())
  const solid = solidMask(coverage)
  const inner = erode(solid, EDGE_WIDTH)

  const backgrounds = loadBackgrounds()
  const bg = new PNG({ width: SLIDER_BG_WIDTH, height: SLIDER_BG_HEIGHT })
  let backgroundName: string
  if (backgrounds.length > 0) {
    const source = pick(backgrounds)
    backgroundName = source.name
    source.data.copy(bg.data)
  } else {
    backgroundName = "gradient-fallback"
    drawGradientBackground(bg)
  }

  // 缺口位置（即答案）。遮罩的 (u,v) 映射到背景 (answerX + u, gapY + v)，
  // 形状在遮罩里居中于 (30,30)，所以「块心 = 左缘 + 30」在这一步成立。
  const answerX = randInt(SLIDER_MIN_X, SLIDER_MAX_X)
  const gapY = randInt(GAP_Y_MARGIN, SLIDER_BG_HEIGHT - MASK_SIZE - GAP_Y_MARGIN)

  // 1) 先按原背景抠出拼图块：60 x BG_HEIGHT 透明画布，块贴左缘、纵向与缺口对齐
  const piece = new PNG({ width: SLIDER_PUZZLE_WIDTH, height: SLIDER_BG_HEIGHT })
  for (let v = 0; v < MASK_SIZE; v++) {
    const y = gapY + v
    for (let u = 0; u < MASK_SIZE; u++) {
      const i = v * MASK_SIZE + u
      const alpha = coverage[i]
      if (alpha <= 0) continue
      const [pr, pg, pb] = getPx(bg, answerX + u, y)
      // 块边缘加一圈浅描边：拖动时在任意背景上都看得清自己拖的是什么
      const edge = solid[i] && !inner[i]
      const mix = edge ? PIECE_EDGE_LIGHTEN : 0
      setPx(
        piece,
        u,
        y,
        Math.round(pr + (255 - pr) * mix),
        Math.round(pg + (255 - pg) * mix),
        Math.round(pb + (255 - pb) * mix),
        Math.round(alpha * 255),
      )
    }
  }

  // 2) 再在背景上把缺口挖出来：整体压暗 + 内芯之外一圈亮描边
  for (let v = 0; v < MASK_SIZE; v++) {
    const y = gapY + v
    for (let u = 0; u < MASK_SIZE; u++) {
      const i = v * MASK_SIZE + u
      const alpha = coverage[i]
      if (alpha <= 0) continue
      const [br, bgc, bb] = getPx(bg, answerX + u, y)
      const edge = solid[i] && !inner[i]
      if (edge) {
        // 描边：往白里混，让缺口轮廓在深色照片上也能看见
        setPx(
          bg,
          answerX + u,
          y,
          Math.round(br + (255 - br) * GAP_RING_LIGHTEN),
          Math.round(bgc + (255 - bgc) * GAP_RING_LIGHTEN),
          Math.round(bb + (255 - bb) * GAP_RING_LIGHTEN),
        )
      } else {
        // 凹槽：乘法压暗（保留纹理与色相），alpha 参与是为了让抗锯齿边缘平滑过渡
        const keep = 1 - GAP_SHADE * alpha
        setPx(bg, answerX + u, y, Math.round(br * keep), Math.round(bgc * keep), Math.round(bb * keep))
      }
    }
  }

  return {
    background: toDataUrl(bg),
    puzzle: toDataUrl(piece),
    answerX,
    shape: shapeName,
    backgroundName,
  }
}

/**
 * 判分：x 命中 ±5px 容差、拖拽时长与轨迹形态合理。
 * 客户端数据（x/duration/trail）本身都可以被脚本伪造，这里挡的是"无脑直发"；
 * 真正的防刷预算花在：答案只在服务端、一题一用、取题与发信各自限流。
 */
export function verifySliderAnswer(input: SliderVerifyInput): boolean {
  const { expectedX, x, duration, trail } = input

  if (typeof x !== "number" || !Number.isFinite(x)) return false
  if (Math.abs(x - expectedX) > SLIDER_TOLERANCE_PX) return false

  if (typeof duration !== "number" || !Number.isFinite(duration)) return false
  if (duration < MIN_DURATION_MS || duration > MAX_DURATION_MS) return false

  if (!Array.isArray(trail) || trail.length < MIN_TRAIL_POINTS) return false

  return true
}
