import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { C, F, bez, camera, settle } from './theme';

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

export const Frame: React.FC<{ dark?: boolean; children: React.ReactNode }> = ({ dark, children }) => (
  <AbsoluteFill style={{ background: dark ? C.ink : C.white, overflow: 'hidden' }}>{children}</AbsoluteFill>
);

// 深窗口：体 #212123，标题栏 #161618，圆角 36，三点 #8554E8 / #aaa / #eee（X019 MacWindow）
// 尺寸按 maxW / maxH 与素材真实比例算，绝不裁掉底部内容；cropTop 只切掉浏览器标签栏
export const MacWindow: React.FC<{
  src: string;
  aspect: number;
  cropTop?: number;
  maxW?: number;
  maxH?: number;
  style?: React.CSSProperties;
  enter?: { from: number; frame: number; fps: number };
}> = ({ src, aspect, cropTop = 0, maxW = 1400, maxH = 780, style, enter }) => {
  const { fps } = useVideoConfig();
  const f = enter?.frame ?? 0;
  const e = enter ? settle(f, enter.from, 0.62, fps) : 1;
  const barH = 46;
  const boxH = maxH - barH;
  const w = Math.min(maxW, boxH * aspect);
  const imgH = w / aspect;
  const viewH = imgH * (1 - cropTop);
  const dy = (1 - e) * 90;
  const scale = 0.965 + 0.035 * e;
  return (
    <div
      style={{
        width: w,
        borderRadius: 36,
        background: C.win,
        boxShadow: '0 32px 50px rgba(0,0,0,0.2)',
        overflow: 'hidden',
        transform: `translateY(${dy}px) scale(${scale})`,
        opacity: clamp01(e * 1.6),
        ...style,
      }}
    >
      <div style={{ height: barH, background: C.winBar, display: 'flex', alignItems: 'center', gap: 13, paddingLeft: 24 }}>
        <Dot color={C.purple} />
        <Dot color="#aaaaaa" />
        <Dot color="#eeeeee" />
      </div>
      <div style={{ height: viewH, overflow: 'hidden' }}>
        <Img
          src={staticFile(src)}
          style={{ width: w, display: 'block', transform: `translateY(-${cropTop * imgH}px)` }}
        />
      </div>
    </div>
  );
};

const Dot: React.FC<{ color: string }> = ({ color }) => (
  <div style={{ width: 14, height: 14, borderRadius: 99, background: color }} />
);

export const Surface: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <div
    style={{
      background: C.white,
      borderRadius: 24,
      boxShadow: '0 16px 25px rgba(0,0,0,0.1333)',
      ...style,
    }}
  >
    {children}
  </div>
);

export const Pill: React.FC<{
  children: React.ReactNode;
  tone?: 'dark' | 'light' | 'purple';
  size?: number;
  style?: React.CSSProperties;
}> = ({ children, tone = 'dark', size = 64, style }) => {
  const bg = tone === 'dark' ? C.ink : tone === 'purple' ? C.purple : C.white;
  const fg = tone === 'dark' ? C.white : tone === 'purple' ? C.white : C.ink;
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: bg,
        color: fg,
        borderRadius: 999,
        height: size * 1.5,
        padding: `0 ${size * 0.62}px`,
        fontFamily: F.body,
        fontWeight: 500,
        fontSize: size,
        boxShadow: '30px 22px 25px rgba(0,0,0,0.2)',
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      {children}
    </div>
  );
};

// Spotlight：整体压暗 0.6，只留强调区（DESIGN 2.4 kit v3）
export const Spotlight: React.FC<{ rects: { x: number; y: number; w: number; h: number }[]; amount?: number }> = ({
  rects,
  amount = 0.6,
}) => (
  <svg width={1920} height={1080} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
    <defs>
      <filter id="soft">
        <feGaussianBlur stdDeviation="18" />
      </filter>
      <mask id="spot">
        <rect width={1920} height={1080} fill="white" />
        <g filter="url(#soft)">
          {rects.map((r, i) => (
            <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} rx={26} fill="black" />
          ))}
        </g>
      </mask>
    </defs>
    <rect width={1920} height={1080} fill={`rgba(0,0,0,${amount})`} mask="url(#spot)" />
  </svg>
);

// 相机：quintic 配合，用于让观众看清材料
export const Camera: React.FC<{
  children: React.ReactNode;
  from?: number;
  to?: number;
  startSec?: number;
  durSec?: number;
  origin?: string;
  style?: React.CSSProperties;
}> = ({ children, from = 1, to = 1.06, startSec = 0, durSec = 4, origin = 'center', style }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const e = camera(frame, startSec, durSec, fps);
  const z = from + (to - from) * e;
  return (
    <div style={{ position: 'absolute', inset: 0, transform: `scale(${z})`, transformOrigin: origin, ...style }}>
      {children}
    </div>
  );
};

// 入场包裹：对象从下方就位（settle，不回弹）
export const Rise: React.FC<{
  children: React.ReactNode;
  delaySec?: number;
  durSec?: number;
  dy?: number;
  style?: React.CSSProperties;
}> = ({ children, delaySec = 0, durSec = 0.6, dy = 70, style }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const e = settle(frame, delaySec, durSec, fps);
  return (
    <div style={{ opacity: clamp01(e * 1.5), transform: `translateY(${(1 - e) * dy}px)`, ...style }}>{children}</div>
  );
};

export const Fade: React.FC<{ children: React.ReactNode; delaySec?: number; durSec?: number; style?: React.CSSProperties }> = ({
  children,
  delaySec = 0,
  durSec = 0.5,
  style,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const e = settle(frame, delaySec, durSec, fps);
  return <div style={{ opacity: clamp01(e), ...style }}>{children}</div>;
};

// 数字落定：值从 from 滚到 to，配纵向位移与模糊
export const RollNumber: React.FC<{
  from: number;
  to: number;
  delaySec?: number;
  durSec?: number;
  decimals?: number;
  style?: React.CSSProperties;
}> = ({ from, to, delaySec = 0, durSec = 0.9, decimals = 0, style }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const e = settle(frame, delaySec, durSec, fps);
  const v = from + (to - from) * e;
  return <span style={{ fontVariantNumeric: 'tabular-nums', ...style }}>{v.toFixed(decimals)}</span>;
};

export const wipeOut = (frame: number, startSec: number, durSec: number, fps: number) =>
  bez.wipe(clamp01((frame - startSec * fps) / (durSec * fps)));
