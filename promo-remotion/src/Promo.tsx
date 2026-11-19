import React, { useEffect, useState } from 'react';
import { AbsoluteFill, Audio, Sequence, continueRender, delayRender, staticFile, useCurrentFrame } from 'remotion';
import { C, F } from './kit/theme';
import { SCENES } from './timeline';
import { Cta, Hook, Library, Pricing, Product, Progress, Speaking } from './scenes';

const FontStyle = () => (
  <style>{`
    @font-face { font-family: 'MiSans'; src: url('${staticFile('fonts/MiSans-Medium.otf')}') format('opentype'); font-weight: 500; font-display: block; }
    @font-face { font-family: 'MiSans'; src: url('${staticFile('fonts/MiSans-Heavy.otf')}') format('opentype'); font-weight: 900; font-display: block; }
    @font-face { font-family: 'RuiZi'; src: url('${staticFile('fonts/RuiZi.ttf')}') format('truetype'); font-weight: 400; font-display: block; }
    @font-face { font-family: 'SmileySans'; src: url('${staticFile('fonts/SmileySans-Oblique.ttf')}') format('truetype'); font-weight: 400; font-display: block; }
    * { -webkit-font-smoothing: antialiased; }
  `}</style>
);

const useFonts = () => {
  const [handle] = useState(() => delayRender('fonts'));
  const [ready, setReady] = useState(false);
  useEffect(() => {
    Promise.all([
      (document as any).fonts.load('500 40px MiSans'),
      (document as any).fonts.load('900 40px MiSans'),
      (document as any).fonts.load('400 40px RuiZi'),
      (document as any).fonts.load('400 40px SmileySans'),
    ])
      .then(() => {
        setReady(true);
        continueRender(handle);
      })
      .catch(() => continueRender(handle));
  }, [handle]);
  return ready;
};

const Brand: React.FC = () => (
  <div style={{ position: 'absolute', left: 1549.5, top: 36, width: 345.5, height: 85, display: 'flex', alignItems: 'center', gap: 12 }}>
    <img src={staticFile('shots/logo.png')} style={{ height: 62, borderRadius: 6 }} />
    <span style={{ fontFamily: F.body, fontWeight: 900, fontSize: 40, color: C.ink, letterSpacing: 2 }}>喵学社</span>
  </div>
);

const Captions: React.FC = () => {
  const frame = useCurrentFrame();
  const scene = SCENES.find((s) => frame >= s.from && frame < s.to);
  const text = scene?.caption ?? '';
  if (!text) return null;
  const local = frame - (scene as any).from;
  const appear = Math.min(1, Math.max(0, (local - 6) / 8));
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 44,
        display: 'flex',
        justifyContent: 'center',
        opacity: appear,
      }}
    >
      <span
        style={{
          fontFamily: F.sub,
          fontSize: 54,
          color: C.ink,
          letterSpacing: 1,
          textShadow: '0 2px 18px rgba(255,255,255,0.95), 0 0 6px rgba(255,255,255,0.9)',
        }}
      >
        {text}
      </span>
    </div>
  );
};

export const Promo: React.FC = () => {
  const ready = useFonts();
  const sceneIndex = (() => {
    const f = useCurrentFrame();
    return SCENES.findIndex((s) => f >= s.from && f < s.to);
  })();
  const comps = [Hook, Product, Library, Progress, Speaking, Pricing, Cta];
  return (
    <AbsoluteFill style={{ background: C.white }}>
      <FontStyle />
      <Audio src={staticFile('voice.wav')} />
      {ready &&
        comps.map((Comp, i) => (
          <Sequence key={i} from={SCENES[i].from} durationInFrames={SCENES[i].to - SCENES[i].from} name={`S${i + 1}`}>
            <Comp />
          </Sequence>
        ))}
      <Captions />
      {sceneIndex >= 0 && sceneIndex < 6 ? <Brand /> : null}
    </AbsoluteFill>
  );
};
