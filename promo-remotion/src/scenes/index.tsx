import React from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { C, F, settle } from '../kit/theme';
import { Camera, Frame, Fade, MacWindow, Pill, Rise, RollNumber } from '../kit/ui';

// 版式安全区：右上角标 1549–1895 × 36–121，字幕窗口 y≈975–1030
const WIN_TOP = 150;
const WIN_H = 780;

/* 动作来源：W 文字呈现（逐行就位，关键词紫色） */
export const Hook: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const out = settle(frame, 4.28, 0.42, fps);
  const s = {
    fontFamily: F.body,
    fontWeight: 900,
    fontSize: 126,
    lineHeight: 1.26,
    letterSpacing: 1,
    color: C.ink,
    margin: 0,
    whiteSpace: 'nowrap',
  } as React.CSSProperties;
  return (
    <Frame>
      <AbsoluteFill
        style={{ paddingLeft: 168, justifyContent: 'center', transform: `scale(${1 - 0.02 * out})`, opacity: 1 - out }}
      >
        <Rise delaySec={0.12} durSec={0.6} dy={54}>
          <p style={s}>
            背了十年<span style={{ color: C.purple }}>单词</span>，
          </p>
        </Rise>
        <Rise delaySec={0.62} durSec={0.7} dy={54}>
          <p style={s}>还是写不出一句完整的英文。</p>
        </Rise>
      </AbsoluteFill>
    </Frame>
  );
};

/* 动作来源：T10 从设备看清内容（窗口升起 → 相机推近到 hero） */
export const Product: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <Frame>
      <Camera from={1} to={1.05} startSec={0.35} durSec={3.4} origin="36% 42%">
        <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'flex-start', paddingTop: WIN_TOP }}>
          <MacWindow
            src="shots/landing.png"
            aspect={1.7217}
            cropTop={0.082}
            maxW={1500}
            maxH={WIN_H}
            enter={{ from: 0.08, frame, fps: 30 }}
          />
        </AbsoluteFill>
      </Camera>
    </Frame>
  );
};

/* 动作来源：T14c 数字落定（数字逐位滚动后停稳，右侧接真实素材） */
export const Library: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <Frame>
      <Camera from={1} to={1.035} startSec={0.8} durSec={3.8} origin="74% 52%">
        <AbsoluteFill>
          <div style={{ position: 'absolute', left: 150, top: 300, width: 560 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 18, whiteSpace: 'nowrap' }}>
              <RollNumber
                from={600}
                to={742}
                delaySec={0.15}
                durSec={1.1}
                style={{ fontFamily: F.body, fontWeight: 900, fontSize: 220, color: C.ink, lineHeight: 1 }}
              />
              <span style={{ fontFamily: F.body, fontWeight: 500, fontSize: 62, color: C.inkSoft }}>门课程</span>
            </div>
            <Fade delaySec={1.5} durSec={0.6}>
              <div style={{ fontFamily: F.body, fontWeight: 500, fontSize: 46, color: C.inkSoft, marginTop: 28, whiteSpace: 'nowrap' }}>
                从零基础音标，到考研真题
              </div>
            </Fade>
          </div>
          <div style={{ position: 'absolute', right: 60, top: WIN_TOP }}>
            <MacWindow src="shots/store.png" aspect={1.5846} cropTop={0.062} maxW={1040} maxH={WIN_H} enter={{ from: 0.25, frame, fps }} />
          </div>
        </AbsoluteFill>
      </Camera>
    </Frame>
  );
};

/* 动作来源：T07 材料保持身份，相机推近到数据证据 */
export const Progress: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <Frame>
      <Camera from={1.01} to={1.075} startSec={0.5} durSec={4.2} origin="58% 56%">
        <AbsoluteFill>
          <div style={{ position: 'absolute', left: -130, top: 182 }}>
            <MacWindow src="shots/dash.png" aspect={1.8326} cropTop={0.075} maxW={1800} maxH={740} enter={{ from: 0.05, frame, fps: 30 }} />
          </div>
        </AbsoluteFill>
      </Camera>
    </Frame>
  );
};

/* 动作来源：T05 逐项展开（素材本身是课程墙，镜头轻推让观众读清） */
export const Speaking: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <Frame>
      <Camera from={1.05} to={1.0} startSec={0.15} durSec={4.6} origin="22% 46%">
        <AbsoluteFill>
          <div style={{ position: 'absolute', right: -150, top: 126 }}>
            <MacWindow src="shots/speak.png" aspect={1.8573} cropTop={0.075} maxW={1820} maxH={800} enter={{ from: 0.0, frame, fps: 30 }} />
          </div>
        </AbsoluteFill>
      </Camera>
    </Frame>
  );
};

/* 动作来源：T14c 价格落定（数字滚动 → 停稳阅读，紫色胶囊只指当前结论） */
export const Pricing: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <Frame>
      <Camera from={1} to={1.04} startSec={0.7} durSec={3.2} origin="72% 50%">
        <AbsoluteFill>
          <div style={{ position: 'absolute', left: 150, top: 296 }}>
            <div style={{ fontFamily: F.body, fontWeight: 500, fontSize: 54, color: C.inkSoft, marginBottom: 12 }}>会员卡</div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, whiteSpace: 'nowrap' }}>
              <span style={{ fontFamily: F.body, fontWeight: 900, fontSize: 92, color: C.ink }}>¥</span>
              <RollNumber
                from={0}
                to={29}
                delaySec={0.5}
                durSec={1.0}
                style={{ fontFamily: F.body, fontWeight: 900, fontSize: 206, color: C.ink, lineHeight: 1 }}
              />
              <span style={{ fontFamily: F.body, fontWeight: 500, fontSize: 52, color: C.inkSoft }}>/ 月</span>
            </div>

          </div>
          <div style={{ position: 'absolute', right: 60, top: WIN_TOP }}>
            <MacWindow src="shots/price.png" aspect={1.6656} cropTop={0.062} maxW={1000} maxH={WIN_H} enter={{ from: 0.1, frame, fps }} />
          </div>
        </AbsoluteFill>
      </Camera>
    </Frame>
  );
};

/* 动作来源：T20 黑窗大字 + 胶囊落定（收尾交给地址） */
export const Cta: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = settle(frame, 0.05, 0.55, fps);
  return (
    <Frame dark>
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div
          style={{
            fontFamily: F.display,
            fontSize: 186,
            color: C.white,
            opacity: t,
            transform: `translateY(${(1 - t) * 40}px)`,
            letterSpacing: -2,
            lineHeight: 1.1,
          }}
        >
          typenow.cn
        </div>
        <Rise delaySec={0.85} durSec={0.55} dy={40} style={{ marginTop: 46 }}>
          <Pill size={52} tone="light" style={{ boxShadow: '30px 22px 25px rgba(0,0,0,0.55)' }}>
            免费开始学习 →
          </Pill>
        </Rise>
        <Fade delaySec={1.6} durSec={0.6}>
          <div style={{ marginTop: 54, fontFamily: F.body, fontWeight: 500, fontSize: 40, color: 'rgba(255,255,255,0.6)' }}>
            喵学社 · 一天 15 分钟，把英语用出来
          </div>
        </Fade>
      </AbsoluteFill>
    </Frame>
  );
};
