import React from 'react';
import { Composition } from 'remotion';
import { Promo } from './Promo';
import { FPS, TOTAL_SEC } from './timeline';
import { PromoV1Clean, PromoV2Cyber, PromoV3Warm } from './pack2026/PackVideos';
import { TIMELINES } from './pack2026/timelinesData';

export const RemotionRoot: React.FC = () => (
  <>
    <Composition
      id="Promo"
      component={Promo}
      durationInFrames={Math.round(TOTAL_SEC * FPS)}
      fps={FPS}
      width={1920}
      height={1080}
    />
    <Composition
      id="PromoV1Clean"
      component={PromoV1Clean}
      durationInFrames={TIMELINES.v1.totalFrames}
      fps={TIMELINES.v1.fps}
      width={1920}
      height={1080}
    />
    <Composition
      id="PromoV2Cyber"
      component={PromoV2Cyber}
      durationInFrames={TIMELINES.v2.totalFrames}
      fps={TIMELINES.v2.fps}
      width={1920}
      height={1080}
    />
    <Composition
      id="PromoV3Warm"
      component={PromoV3Warm}
      durationInFrames={TIMELINES.v3.totalFrames}
      fps={TIMELINES.v3.fps}
      width={1920}
      height={1080}
    />
  </>
);
