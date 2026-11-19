import React from 'react';
import { Composition } from 'remotion';
import { Promo } from './Promo';
import { FPS, SCENES, TOTAL_SEC } from './timeline';

export const RemotionRoot: React.FC = () => (
  <Composition
    id="Promo"
    component={Promo}
    durationInFrames={Math.round(TOTAL_SEC * FPS)}
    fps={FPS}
    width={1920}
    height={1080}
  />
);
