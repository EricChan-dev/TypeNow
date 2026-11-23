// 数值全部照 FredTalk DESIGN.md 第 2 节，不手写近似值
import { Easing } from 'remotion';

export const C = {
  white: '#ffffff',
  ink: '#19191c',
  inkSoft: '#6c6c72',
  inkFaint: '#a3a3ab',
  purple: '#8554E8',
  purpleOnDark: '#D6BEFF',
  win: '#212123',
  winBar: '#161618',
};

export const F = {
  body: 'MiSans',
  display: 'RuiZi',
  sub: 'SmileySans',
};

export const DUR = {
  pill: 0.8,
  item: 0.4,
  gather: 0.72,
  page: 0.33,
};

export const bez = {
  p: Easing.bezier(0.22, 1, 0.36, 1),
  q: Easing.bezier(0.42, 0, 0.58, 1),
  wipe: Easing.bezier(0.65, 0, 0.2, 1),
  quintic: Easing.bezier(0.86, 0, 0.07, 1),
};

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

// settle：0→1 平滑到位、不回弹（DESIGN 2.4 kit v4）
export const settle = (frame: number, delaySec: number, durSec: number, fps: number) =>
  bez.q(clamp01((frame - delaySec * fps) / (durSec * fps)));

export const p = (frame: number, delaySec: number, durSec: number, fps: number) =>
  bez.p(clamp01((frame - delaySec * fps) / (durSec * fps)));

export const camera = (frame: number, startSec: number, durSec: number, fps: number) =>
  bez.quintic(clamp01((frame - startSec * fps) / (durSec * fps)));

// 逐字：标题约 10 帧/字（60fps）→ 30fps 用 5 帧/字
export const typed = (frame: number, startFrame: number, chars: number, framesPerChar = 5) =>
  clamp01((frame - startFrame) / (chars * framesPerChar));
