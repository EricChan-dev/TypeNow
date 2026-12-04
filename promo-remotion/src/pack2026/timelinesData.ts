export interface SceneTiming {
  index: number;
  from: number;
  to: number;
  caption: string;
}

export interface VideoTimeline {
  totalSec: number;
  totalFrames: number;
  fps: number;
  scenes: SceneTiming[];
}

export const TIMELINES: Record<'v1' | 'v2' | 'v3', VideoTimeline> = {
  v1: {
    totalSec: 78.408,
    totalFrames: 2352,
    fps: 30,
    scenes: [
      { index: 0, from: 0, to: 234, caption: '看得懂英文，却写不出一句完整的话？' },
      { index: 1, from: 234, to: 533, caption: '看中文 → 敲英文 · 听写 / 拼图 / 精讲 / 跟读 四种练法' },
      { index: 2, from: 533, to: 889, caption: '1,100+ 门课程 · 2026 课本同步 · 每天免费练 30 分钟' },
      { index: 3, from: 889, to: 1216, caption: '合伙人版 ¥699 一次买断 · 终身有效 · 含全站 VIP 权益' },
      { index: 4, from: 1216, to: 1531, caption: '会员首单 60% · 续费 50% · 合伙人版 50%（2 单即回本）' },
      { index: 5, from: 1531, to: 1822, caption: '0 手续费 · 0 服务费 · 当日结算 · 满 ¥10 支付宝秒到' },
      { index: 6, from: 1822, to: 2143, caption: '北京喵学科技有限公司 · 100万注册资本 · 京ICP备2026079515号' },
      { index: 7, from: 2143, to: 2352, caption: '打开浏览器访问 typenow.cn · 每天免费练 30 分钟' },
    ],
  },
  v2: {
    totalSec: 73.856,
    totalFrames: 2216,
    fps: 30,
    scenes: [
      { index: 0, from: 0, to: 197, caption: '告别死记硬背 · 游戏化学英语，像闯关一样上瘾！' },
      { index: 1, from: 197, to: 515, caption: '逐词判分 · 意群拼图 · AI 纠音 · 智能错题回炉' },
      { index: 2, from: 515, to: 833, caption: '1,100+ 课程 · 22,500+ 张 3D 句图 · 每天免费 30 分钟' },
      { index: 3, from: 833, to: 1156, caption: '¥699 终身买断 · 终身全站畅学 + 单级推广资格' },
      { index: 4, from: 1156, to: 1457, caption: '首单 60% · 续费 50% · 合伙人 50% · 2 单直接回本' },
      { index: 5, from: 1457, to: 1745, caption: '0 手续费 · 0 服务费 · 全额到账 · 当日结算' },
      { index: 6, from: 1745, to: 2040, caption: '资质齐全 · 信用代码 91110114MAKRU1LX8N · 京ICP备2026079515号' },
      { index: 7, from: 2040, to: 2216, caption: '立即访问 typenow.cn · 无需下载 · 打开即练' },
    ],
  },
  v3: {
    totalSec: 92.184,
    totalFrames: 2766,
    fps: 30,
    scenes: [
      { index: 0, from: 0, to: 311, caption: '最好的投资，是投资自己 · 把英语真正用出来' },
      { index: 1, from: 311, to: 650, caption: '2026 课本同步 · 日常口语 · 48 音标 · 四种练法' },
      { index: 2, from: 650, to: 988, caption: '1,100+ 门课程 · 每天免费练 30 分钟 · 真实体验驱动' },
      { index: 3, from: 988, to: 1344, caption: '合伙人版 ¥699 一次买断 · 终身学习资产 + 推广资格' },
      { index: 4, from: 1344, to: 1767, caption: '仅单级推广 · 长期绑定 · 60% / 50% / 50% · 2 单回本' },
      { index: 5, from: 1767, to: 2098, caption: '0 手续费 · 0 服务费 · 当日结算 · 全额到账' },
      { index: 6, from: 2098, to: 2496, caption: '北京喵学科技有限公司 · 100万注册资本 · 工商与ICP备案可查' },
      { index: 7, from: 2496, to: 2766, caption: '先自己用明白，再分享 · 喵学未来 typenow.cn' },
    ],
  },
};
