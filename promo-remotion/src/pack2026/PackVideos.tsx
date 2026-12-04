import React, { useEffect, useState } from 'react';
import {
  AbsoluteFill,
  Audio,
  Img,
  OffthreadVideo,
  Sequence,
  continueRender,
  delayRender,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { SceneTiming, TIMELINES } from './timelinesData';

const FontLoader = () => (
  <style>{`
    @font-face { font-family: 'MiSans'; src: url('${staticFile('fonts/MiSans-Medium.otf')}') format('opentype'); font-weight: 500; font-display: block; }
    @font-face { font-family: 'MiSans'; src: url('${staticFile('fonts/MiSans-Heavy.otf')}') format('opentype'); font-weight: 900; font-display: block; }
    @font-face { font-family: 'SmileySans'; src: url('${staticFile('fonts/SmileySans-Oblique.ttf')}') format('truetype'); font-weight: 400; font-display: block; }
    * { box-sizing: border-box; -webkit-font-smoothing: antialiased; }
  `}</style>
);

const usePackFonts = () => {
  const [handle] = useState(() => delayRender('pack2026-fonts'));
  const [ready, setReady] = useState(false);
  useEffect(() => {
    Promise.all([
      (document as any).fonts.load('500 40px MiSans'),
      (document as any).fonts.load('900 40px MiSans'),
      (document as any).fonts.load('400 40px SmileySans'),
    ])
      .then(() => {
        setReady(true);
        continueRender(handle);
      })
      .catch(() => {
        setReady(true);
        continueRender(handle);
      });
  }, [handle]);
  return ready;
};

const asset = (p: string) => staticFile(`pack2026/${p}`);

// Shared animated entrance helper
const useEnter = (delay = 0) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = spring({
    frame: Math.max(0, frame - delay),
    fps,
    config: { damping: 16, stiffness: 120, mass: 0.8 },
  });
  return {
    opacity: interpolate(p, [0, 1], [0, 1]),
    y: interpolate(p, [0, 1], [36, 0]),
    scale: interpolate(p, [0, 1], [0.94, 1]),
    p,
  };
};

// Shared Browser Window for crisp live screen recordings & screenshots
const BrowserFrame: React.FC<{
  title: string;
  dark?: boolean;
  neonColor?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}> = ({ title, dark, neonColor, style, children }) => (
  <div
    style={{
      borderRadius: 24,
      overflow: 'hidden',
      background: dark ? '#0F172A' : '#FFFFFF',
      border: neonColor
        ? `2px solid ${neonColor}`
        : dark
          ? '1.5px solid rgba(148,163,184,0.28)'
          : '1.5px solid rgba(15,23,42,0.12)',
      boxShadow: neonColor
        ? `0 0 42px ${neonColor}44, 0 24px 60px rgba(0,0,0,0.55)`
        : '0 28px 64px rgba(15,23,42,0.14)',
      display: 'flex',
      flexDirection: 'column',
      ...style,
    }}
  >
    <div
      style={{
        height: 40,
        background: dark ? '#1E293B' : '#F1F5F9',
        borderBottom: dark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #E2E8F0',
        display: 'flex',
        alignItems: 'center',
        padding: '0 18px',
        gap: 9,
        flexShrink: 0,
      }}
    >
      <span style={{ width: 12, height: 12, borderRadius: '50%', background: '#EF4444' }} />
      <span style={{ width: 12, height: 12, borderRadius: '50%', background: '#F59E0B' }} />
      <span style={{ width: 12, height: 12, borderRadius: '50%', background: '#10B981' }} />
      <span
        style={{
          marginLeft: 12,
          fontFamily: 'MiSans',
          fontWeight: 500,
          fontSize: 15,
          color: dark ? '#94A3B8' : '#64748B',
        }}
      >
        {title}
      </span>
    </div>
    <div style={{ position: 'relative', flex: 1, overflow: 'hidden' }}>{children}</div>
  </div>
);

const SubtitleBar: React.FC<{
  scenes: SceneTiming[];
  variant: 'clean' | 'cyber' | 'warm';
}> = ({ scenes, variant }) => {
  const frame = useCurrentFrame();
  const cur = scenes.find((s) => frame >= s.from && frame < s.to);
  if (!cur) return null;
  const local = frame - cur.from;
  const dur = cur.to - cur.from;
  const op = Math.min(1, local / 8, (dur - local) / 8);

  const stylesByVariant: Record<'clean' | 'cyber' | 'warm', React.CSSProperties> = {
    clean: {
      background: 'rgba(15, 23, 42, 0.86)',
      color: '#FFFFFF',
      border: '1px solid rgba(255,255,255,0.16)',
      boxShadow: '0 12px 32px rgba(15,23,42,0.18)',
    },
    cyber: {
      background: 'rgba(7, 11, 25, 0.90)',
      color: '#F8FAFC',
      border: '1.5px solid rgba(34,211,238,0.55)',
      boxShadow: '0 0 28px rgba(34,211,238,0.28)',
    },
    warm: {
      background: 'rgba(28, 25, 23, 0.86)',
      color: '#FEF3C7',
      border: '1px solid rgba(251,191,36,0.35)',
      boxShadow: '0 12px 30px rgba(28,25,23,0.18)',
    },
  };

  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 34,
        display: 'flex',
        justifyContent: 'center',
        opacity: Math.max(0, op),
        pointerEvents: 'none',
        zIndex: 50,
      }}
    >
      <div
        style={{
          padding: '12px 34px',
          borderRadius: 999,
          fontFamily: 'MiSans',
          fontWeight: 900,
          fontSize: 30,
          letterSpacing: 1,
          backdropFilter: 'blur(12px)',
          ...stylesByVariant[variant],
        }}
      >
        {cur.caption}
      </div>
    </div>
  );
};

const TopBrandBadge: React.FC<{ dark?: boolean; accent?: string; tag: string }> = ({
  dark,
  accent = '#2563EB',
  tag,
}) => (
  <div
    style={{
      position: 'absolute',
      top: 36,
      left: 64,
      right: 64,
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      zIndex: 40,
      pointerEvents: 'none',
    }}
  >
    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
      <Img
        src={asset('brand/icon.png')}
        style={{ width: 52, height: 52, borderRadius: 14, boxShadow: '0 6px 18px rgba(0,0,0,0.15)' }}
      />
      <div>
        <div
          style={{
            fontFamily: 'MiSans',
            fontWeight: 900,
            fontSize: 28,
            color: dark ? '#F8FAFC' : '#0F172A',
            letterSpacing: 0.5,
          }}
        >
          喵学未来 · TypeNow
        </div>
        <div style={{ fontFamily: 'MiSans', fontWeight: 500, fontSize: 15, color: dark ? '#94A3B8' : '#64748B' }}>
          typenow.cn · 游戏化学英语，把英语练成肌肉记忆
        </div>
      </div>
    </div>
    <div
      style={{
        padding: '8px 22px',
        borderRadius: 999,
        background: accent,
        color: '#FFFFFF',
        fontFamily: 'MiSans',
        fontWeight: 900,
        fontSize: 18,
        letterSpacing: 1,
      }}
    >
      {tag}
    </div>
  </div>
);

// ============================================================================
// VIDEO 1: 极简科技发布会风 (Apple / FredTalk Bright Studio)
// ============================================================================
const V1Scene0: React.FC = () => {
  const e1 = useEnter(0);
  const e2 = useEnter(10);
  const frame = useCurrentFrame();
  const zoom = interpolate(frame, [0, 234], [1, 1.06]);
  return (
    <AbsoluteFill style={{ padding: '126px 72px 108px', display: 'grid', gridTemplateColumns: '1.08fr 0.92fr', gap: 48, alignItems: 'center' }}>
      <div style={{ opacity: e1.opacity, transform: `translateY(${e1.y}px)` }}>
        <div style={{ display: 'inline-block', padding: '8px 20px', borderRadius: 999, background: '#DBEAFE', color: '#1D4ED8', fontFamily: 'MiSans', fontWeight: 900, fontSize: 20 }}>
          INPUT ≠ OUTPUT · 告别哑巴英语
        </div>
        <h1 style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 72, lineHeight: 1.15, color: '#0F172A', margin: '22px 0 0' }}>
          看得懂英文，<br />
          却<span style={{ color: '#2563EB' }}>敲不出</span>完整一句？
        </h1>
        <p style={{ fontFamily: 'MiSans', fontWeight: 500, fontSize: 28, lineHeight: 1.6, color: '#475569', marginTop: 24 }}>
          喵学未来用「看中文 → 敲英文」的主动输出训练，把脑海里模糊的“认得”，变成指尖与嘴巴的条件反射。
        </p>
        <div style={{ display: 'flex', gap: 18, marginTop: 30 }}>
          {['每天免费练 30 分钟', '1,100+ 门精选课程', '免安装网页即开即练'].map((t, idx) => (
            <div key={idx} style={{ background: '#FFFFFF', border: '1.5px solid #BFDBFE', padding: '12px 22px', borderRadius: 16, fontFamily: 'MiSans', fontWeight: 900, fontSize: 20, color: '#1E3A8A', boxShadow: '0 10px 24px rgba(37,99,235,0.08)' }}>
              ✓ {t}
            </div>
          ))}
        </div>
      </div>
      <div style={{ opacity: e2.opacity, transform: `scale(${e2.scale})`, borderRadius: 32, overflow: 'hidden', height: 640, border: '2px solid #DBEAFE', boxShadow: '0 32px 72px rgba(37,99,235,0.16)' }}>
        <Img src={asset('ai-art/art-vid1-hero-desk.png')} style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${zoom})` }} />
      </div>
    </AbsoluteFill>
  );
};

const V1Scene1: React.FC = () => {
  const e1 = useEnter(0);
  const e2 = useEnter(8);
  return (
    <AbsoluteFill style={{ padding: '122px 68px 106px', display: 'grid', gridTemplateColumns: '1.22fr 0.78fr', gap: 36, alignItems: 'center' }}>
      <div style={{ opacity: e1.opacity, transform: `translateY(${e1.y}px)` }}>
        <BrowserFrame title="typenow.cn · 实拍练习：3D场景句图 + 逐词听写判分 + 指法引导" style={{ height: 660 }}>
          <OffthreadVideo src={asset('recordings/rec-02-practice-typing.mp4')} startFrom={0} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </BrowserFrame>
      </div>
      <div style={{ opacity: e2.opacity, transform: `translateY(${e2.y}px)`, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 42, color: '#0F172A', lineHeight: 1.2 }}>
          同一句话，<span style={{ color: '#2563EB' }}>四种练法</span>
        </div>
        {[
          { badge: '01 听写模式', desc: '看中文敲英文，逐词判分 + 键盘指法实时引导', color: '#2563EB' },
          { badge: '02 拼图模式', desc: '点选词块重组语序，零打字基础快速建立语感', color: '#4F46E5' },
          { badge: '03 学习模式', desc: '逐词国际音标、词性释义与全句语法精讲', color: '#0891B2' },
          { badge: '04 AI 口语跟读', desc: '逐词发音评分纠错，会员与合伙人不限次数', color: '#059669' },
        ].map((m, i) => (
          <div key={i} style={{ background: '#FFFFFF', borderRadius: 20, padding: '18px 24px', border: '1.5px solid #E2E8F0', boxShadow: '0 10px 24px rgba(15,23,42,0.05)' }}>
            <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 24, color: m.color }}>{m.badge}</div>
            <div style={{ fontFamily: 'MiSans', fontWeight: 500, fontSize: 19, color: '#475569', marginTop: 4 }}>{m.desc}</div>
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

const V1Scene2: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ padding: '122px 68px 106px', display: 'grid', gridTemplateColumns: '0.82fr 1.18fr', gap: 38, alignItems: 'center' }}>
      <div style={{ opacity: e1.opacity, transform: `translateY(${e1.y}px)`, display: 'flex', flexDirection: 'column', gap: 20 }}>
        <h2 style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 50, lineHeight: 1.18, color: '#0F172A', margin: 0 }}>
          从零基础音标<br />到 <span style={{ color: '#2563EB' }}>2026 课本同步</span><br />与考研雅思口语
        </h2>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          {[
            { n: '1,100+ 门', l: '全站精品课程矩阵' },
            { n: '22,500+ 张', l: '3D 场景句图助记' },
            { n: '3,322 张', l: '3D 高清核心词图' },
            { n: '30 分钟/天', l: '每天免费畅练全站' },
          ].map((s, i) => (
            <div key={i} style={{ background: '#FFFFFF', borderRadius: 20, padding: '20px 22px', border: '1.5px solid #DBEAFE', boxShadow: '0 12px 26px rgba(37,99,235,0.07)' }}>
              <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 36, color: '#2563EB' }}>{s.n}</div>
              <div style={{ fontFamily: 'MiSans', fontWeight: 500, fontSize: 18, color: '#475569', marginTop: 4 }}>{s.l}</div>
            </div>
          ))}
        </div>
        <div style={{ background: '#EFF6FF', borderRadius: 18, padding: '16px 22px', fontFamily: 'MiSans', fontWeight: 500, fontSize: 19, color: '#1E3A8A' }}>
          会员透明定价：月卡 ¥29 · 季卡 ¥79 · 年卡 ¥199（首购续费同价）
        </div>
      </div>
      <BrowserFrame title="typenow.cn · 实拍课程广场（1,102 门课）与 2026 新课标同步教材" style={{ height: 660 }}>
        <OffthreadVideo src={asset('recordings/rec-03-courses-textbook.mp4')} startFrom={0} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </BrowserFrame>
    </AbsoluteFill>
  );
};

const V1Scene3: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ padding: '124px 72px 108px', display: 'grid', gridTemplateColumns: '1.05fr 0.95fr', gap: 44, alignItems: 'center' }}>
      <div style={{ opacity: e1.opacity, transform: `translateY(${e1.y}px)`, background: 'linear-gradient(145deg, #0F172A, #1E3A8A)', color: '#FFFFFF', borderRadius: 34, padding: '44px 48px', boxShadow: '0 32px 72px rgba(15,23,42,0.22)' }}>
        <div style={{ display: 'inline-block', background: '#F59E0B', color: '#0F172A', fontFamily: 'MiSans', fontWeight: 900, fontSize: 19, padding: '6px 18px', borderRadius: 999 }}>
          推广期定额 500 席 · 一次买断 · 终身有效
        </div>
        <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 34, color: '#BFDBFE', marginTop: 22 }}>
          喵学未来 · 合伙人版
        </div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 18, marginTop: 10 }}>
          <span style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 104, color: '#FDE68A', lineHeight: 1 }}>¥699</span>
          <del style={{ fontFamily: 'MiSans', fontSize: 36, color: '#94A3B8' }}>¥1999</del>
        </div>
        <div style={{ marginTop: 26, display: 'flex', flexDirection: 'column', gap: 14, fontFamily: 'MiSans', fontSize: 23, color: '#F1F5F9' }}>
          <div>✓ <strong>畅学版全部终身学习权益</strong>（终身免续费）</div>
          <div>✓ <strong>AI 口语对练每天 50 局</strong> + 跟读评分不限次数</div>
          <div>✓ <strong>专属单级推广中心</strong>（链接/二维码/海报一键生成）</div>
          <div style={{ fontSize: 17, color: '#93C5FD', marginTop: 4 }}>※ 未购卡用户亦可在推广中心申请免费开通推广资格</div>
        </div>
      </div>
      <div style={{ borderRadius: 32, overflow: 'hidden', height: 640, border: '2px solid #BFDBFE', boxShadow: '0 26px 60px rgba(30,58,138,0.15)' }}>
        <Img src={asset('ai-art/art-vid1-partner-handshake.png')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </div>
    </AbsoluteFill>
  );
};

const V1Scene4: React.FC = () => {
  const e1 = useEnter(0);
  const e2 = useEnter(8);
  const e3 = useEnter(16);
  const cards = [
    { title: '会员卡首单佣金', rate: '60%', desc: '推荐 1 单 ¥199 年卡首购', highlight: '立得 ¥119.40 佣金', enter: e1, accent: '#2563EB' },
    { title: '会员卡续费佣金', rate: '50%', desc: '好友注册即长期绑定关系', highlight: '后续每次续费均享 50%', enter: e2, accent: '#4F46E5' },
    { title: '合伙人版订单佣金', rate: '50%', desc: '每单佣金 ¥349.50', highlight: '推荐 2 单合计 ¥699 即回本', enter: e3, accent: '#059669' },
  ];
  return (
    <AbsoluteFill style={{ padding: '126px 72px 110px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <div style={{ textAlign: 'center', marginBottom: 38 }}>
        <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 22, color: '#2563EB', letterSpacing: 2 }}>
          TRANSPARENT SINGLE-TIER COMMISSION · 仅宣传明面固定比例
        </div>
        <h2 style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 58, color: '#0F172A', margin: '10px 0 0' }}>
          明明白白三档比例 · <span style={{ color: '#059669' }}>推荐 2 单即回本</span>
        </h2>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 30 }}>
        {cards.map((c, idx) => (
          <div
            key={idx}
            style={{
              opacity: c.enter.opacity,
              transform: `translateY(${c.enter.y}px) scale(${c.enter.scale})`,
              background: '#FFFFFF',
              borderRadius: 30,
              padding: '42px 32px',
              textAlign: 'center',
              border: `2.5px solid ${c.accent}33`,
              boxShadow: '0 24px 54px rgba(15,23,42,0.08)',
            }}
          >
            <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 26, color: '#334155' }}>{c.title}</div>
            <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 106, color: c.accent, lineHeight: 1.08, margin: '16px 0' }}>
              {c.rate}
            </div>
            <div style={{ fontFamily: 'MiSans', fontWeight: 500, fontSize: 22, color: '#64748B' }}>{c.desc}</div>
            <div style={{ marginTop: 14, display: 'inline-block', background: `${c.accent}15`, color: c.accent, padding: '8px 20px', borderRadius: 999, fontFamily: 'MiSans', fontWeight: 900, fontSize: 22 }}>
              {c.highlight}
            </div>
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

const V1Scene5: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ padding: '124px 68px 108px', display: 'grid', gridTemplateColumns: '0.95fr 1.05fr', gap: 38, alignItems: 'center' }}>
      <div style={{ opacity: e1.opacity, transform: `translateY(${e1.y}px)`, background: 'linear-gradient(145deg, #064E3B, #047857)', color: '#FFFFFF', borderRadius: 32, padding: '42px 44px', boxShadow: '0 28px 64px rgba(5,150,105,0.22)' }}>
        <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 22, color: '#A7F3D0' }}>ZERO HIDDEN FEES · 100% 实算实发</div>
        <h2 style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 54, lineHeight: 1.18, margin: '14px 0 0', color: '#FFFFFF' }}>
          0 手续费 · 0 服务费<br />
          <span style={{ color: '#FDE68A' }}>全额到账不暗扣</span>
        </h2>
        <div style={{ marginTop: 26, display: 'grid', gap: 16, fontFamily: 'MiSans', fontSize: 22, color: '#ECFDF5' }}>
          <div>✓ 按好友实际成交金额 × 比例计算，不扣通道费</div>
          <div>✓ <strong>当日结算</strong>（0 天冷静期，付款即入账）</div>
          <div>✓ <strong>满 ¥10 即可提现</strong>，支付宝商家转账即时到账</div>
          <div>✓ <strong>严格仅单级推广</strong>（不拉人头、不设上下级抽成）</div>
        </div>
      </div>
      <BrowserFrame title="typenow.cn · 实拍合伙人招募中心（双零费率与透明规则公示）" style={{ height: 650 }}>
        <OffthreadVideo src={asset('recordings/rec-04-partner-qual.mp4')} startFrom={0} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </BrowserFrame>
    </AbsoluteFill>
  );
};

const V1Scene6: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ padding: '124px 68px 108px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 38, alignItems: 'center' }}>
      <div style={{ opacity: e1.opacity, transform: `translateY(${e1.y}px)`, display: 'grid', gap: 18 }}>
        <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 48, color: '#0F172A', lineHeight: 1.18 }}>
          正规北京科技企业直营<br /><span style={{ color: '#2563EB' }}>齐全资质公开可查</span>
        </div>
        {[
          ['运营主体', '北京喵学科技有限公司（在营开业企业）'],
          ['统一社会信用代码', '91110114MAKRU1LX8N（国家公示系统可查）'],
          ['企业注册资本', '100 万元人民币'],
          ['工信部 ICP 备案', '京ICP备2026079515号'],
          ['支付与协议合规', '微信/支付宝官方直连 · 电子《推广合作协议》'],
        ].map(([k, v], i) => (
          <div key={i} style={{ background: '#FFFFFF', borderRadius: 18, padding: '16px 24px', border: '1.5px solid #DBEAFE', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 20, color: '#2563EB' }}>{k}</span>
            <span style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 20, color: '#0F172A' }}>{v}</span>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
        <div style={{ borderRadius: 24, overflow: 'hidden', height: 310, border: '1.5px solid #BFDBFE' }}>
          <Img src={asset('ai-art/art-p08-trust-shield-building.png')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
        <BrowserFrame title="网站实拍 · 公司工商与备案资质公示卡" style={{ height: 310 }}>
          <Img src={asset('screenshots/11-company-qual-card.png')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </BrowserFrame>
      </div>
    </AbsoluteFill>
  );
};

const V1Scene7: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: '80px' }}>
      <div style={{ opacity: e1.opacity, transform: `scale(${e1.scale})`, background: 'linear-gradient(145deg, #0F172A, #1E3A8A)', color: '#FFFFFF', borderRadius: 40, padding: '56px 72px', width: 1560, display: 'flex', justifyContent: 'space-between', alignItems: 'center', boxShadow: '0 36px 84px rgba(15,23,42,0.28)' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
            <Img src={asset('brand/icon.png')} style={{ width: 68, height: 68, borderRadius: 16 }} />
            <span style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 44 }}>喵学未来 · TypeNow</span>
          </div>
          <h2 style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 64, margin: '24px 0 14px', color: '#60A5FA' }}>
            打开 typenow.cn 免费开练
          </h2>
          <p style={{ fontFamily: 'MiSans', fontSize: 26, color: '#E2E8F0', margin: 0 }}>
            每天免费畅练 30 分钟 · 1,100+ 门课程 · 合伙人 0 手续费 0 服务费
          </p>
          <p style={{ fontFamily: 'MiSans', fontSize: 18, color: '#94A3B8', marginTop: 18 }}>
            北京喵学科技有限公司 · 统一社会信用代码 91110114MAKRU1LX8N · 京ICP备2026079515号
          </p>
        </div>
        <div style={{ display: 'flex', gap: 22 }}>
          <div style={{ background: '#FFFFFF', padding: 16, borderRadius: 22, textAlign: 'center' }}>
            <Img src={asset('brand/qr-site.png')} style={{ width: 176, height: 176, display: 'block' }} />
            <div style={{ color: '#0F172A', fontFamily: 'MiSans', fontWeight: 900, fontSize: 18, marginTop: 8 }}>扫码即刻开练</div>
          </div>
          <div style={{ background: '#FFFFFF', padding: 16, borderRadius: 22, textAlign: 'center' }}>
            <Img src={asset('brand/wechat-kf.png')} style={{ width: 176, height: 176, objectFit: 'contain', display: 'block' }} />
            <div style={{ color: '#0F172A', fontFamily: 'MiSans', fontWeight: 900, fontSize: 18, marginTop: 8 }}>官方客服微信</div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const PromoV1Clean: React.FC = () => {
  const ready = usePackFonts();
  const tl = TIMELINES.v1;
  const comps = [V1Scene0, V1Scene1, V1Scene2, V1Scene3, V1Scene4, V1Scene5, V1Scene6, V1Scene7];
  return (
    <AbsoluteFill
      style={{
        background: 'radial-gradient(circle at 85% 15%, #DBEAFE 0%, #F8FAFC 48%, #EFF6FF 100%)',
      }}
    >
      <FontLoader />
      <Audio src={asset('audio/v1-audio.wav')} />
      <TopBrandBadge accent="#2563EB" tag="极简科技篇 · 2026" />
      {ready &&
        comps.map((Comp, i) => (
          <Sequence key={i} from={tl.scenes[i].from} durationInFrames={tl.scenes[i].to - tl.scenes[i].from}>
            <Comp />
          </Sequence>
        ))}
      <SubtitleBar scenes={tl.scenes} variant="clean" />
    </AbsoluteFill>
  );
};

// ============================================================================
// VIDEO 2: 高燃赛博闯关风 (Dark Esports Cyberpunk HUD)
// ============================================================================
const CyberBackdrop: React.FC = () => {
  const frame = useCurrentFrame();
  const shift = (frame * 1.5) % 64;
  return (
    <AbsoluteFill style={{ overflow: 'hidden', pointerEvents: 'none' }}>
      <div
        style={{
          position: 'absolute',
          inset: -64,
          backgroundImage:
            'linear-gradient(to right, rgba(34,211,238,0.07) 1px, transparent 1px), linear-gradient(to bottom, rgba(236,72,153,0.07) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
          transform: `translateY(${shift}px)`,
        }}
      />
      <div style={{ position: 'absolute', width: 680, height: 680, borderRadius: '50%', background: 'radial-gradient(circle, rgba(34,211,238,0.18), transparent 70%)', top: -180, right: -120 }} />
      <div style={{ position: 'absolute', width: 640, height: 640, borderRadius: '50%', background: 'radial-gradient(circle, rgba(236,72,153,0.16), transparent 70%)', bottom: -160, left: -120 }} />
    </AbsoluteFill>
  );
};

const V2Scene0: React.FC = () => {
  const e1 = useEnter(0);
  const frame = useCurrentFrame();
  const z = interpolate(frame, [0, 197], [1, 1.08]);
  return (
    <AbsoluteFill style={{ padding: '124px 70px 108px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 42, alignItems: 'center' }}>
      <div style={{ opacity: e1.opacity, transform: `translateY(${e1.y}px)` }}>
        <div style={{ display: 'inline-block', padding: '8px 22px', borderRadius: 999, border: '1.5px solid #FACC15', color: '#FACC15', fontFamily: 'MiSans', fontWeight: 900, fontSize: 20 }}>
          ⚡ COMBO ×100 · 告别死记硬背
        </div>
        <h1 style={{ fontFamily: 'SmileySans', fontSize: 88, lineHeight: 1.12, margin: '20px 0 0', background: 'linear-gradient(95deg, #22D3EE, #FFFFFF 50%, #F472B6)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
          游戏化学英语<br />像闯关一样上瘾！
        </h1>
        <p style={{ fontFamily: 'MiSans', fontSize: 26, lineHeight: 1.6, color: '#CBD5E1', marginTop: 22 }}>
          清脆机械键盘音效 · 逐词即时判分 · 错词当场重打 · 把每一句地道英语敲进肌肉记忆！
        </p>
      </div>
      <div style={{ borderRadius: 30, overflow: 'hidden', height: 640, border: '2.5px solid #22D3EE', boxShadow: '0 0 54px rgba(34,211,238,0.32)' }}>
        <Img src={asset('ai-art/art-p02-cyber-cat-gamer.png')} style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${z})` }} />
      </div>
    </AbsoluteFill>
  );
};

const V2Scene1: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ padding: '122px 68px 106px', display: 'grid', gridTemplateColumns: '1.25fr 0.75fr', gap: 34, alignItems: 'center' }}>
      <BrowserFrame title="HUD LIVE · 实拍 3D 场景听写连击闯关" dark neonColor="#22D3EE" style={{ height: 660 }}>
        <OffthreadVideo src={asset('recordings/rec-02-practice-typing.mp4')} startFrom={210} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </BrowserFrame>
      <div style={{ opacity: e1.opacity, transform: `translateY(${e1.y}px)`, display: 'grid', gap: 16 }}>
        {[
          ['⌨️ 听写试敲', '逐词判分 + 键盘指法高亮', '#22D3EE'],
          ['🧩 意群拼图', '点击词块极速重组句子', '#A855F7'],
          ['🔬 逐词精讲', '音标词性与语法结构透视', '#F472B6'],
          ['🎙️ AI 口语纠音', '逐词发音打分 · 错题自动回炉', '#FACC15'],
        ].map(([t, d, c], i) => (
          <div key={i} style={{ background: 'rgba(15,23,42,0.88)', border: `1.5px solid ${c}`, borderRadius: 22, padding: '20px 24px', boxShadow: `0 0 24px ${c}22` }}>
            <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 26, color: c }}>{t}</div>
            <div style={{ fontFamily: 'MiSans', fontSize: 19, color: '#CBD5E1', marginTop: 6 }}>{d}</div>
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

const V2Scene2: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ padding: '122px 68px 106px', display: 'grid', gridTemplateColumns: '0.88fr 1.12fr', gap: 36, alignItems: 'center' }}>
      <div style={{ opacity: e1.opacity, transform: `translateY(${e1.y}px)`, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ borderRadius: 24, overflow: 'hidden', height: 310, border: '2px solid #EC4899', boxShadow: '0 0 36px rgba(236,72,153,0.28)' }}>
          <Img src={asset('ai-art/art-vid2-cyber-portal.png')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          {[
            ['1,100+ 门', '2026同步/考级/口语', '#22D3EE'],
            ['22,500+ 张', '3D 场景句图助记', '#F472B6'],
            ['48 音标', '真人发音口型动画', '#A855F7'],
            ['30 分钟/天', '全站每天免费畅练', '#34D399'],
          ].map(([n, l, c], i) => (
            <div key={i} style={{ background: 'rgba(15,23,42,0.9)', border: `1.5px solid ${c}88`, borderRadius: 18, padding: '16px 20px' }}>
              <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 32, color: c }}>{n}</div>
              <div style={{ fontFamily: 'MiSans', fontSize: 17, color: '#CBD5E1', marginTop: 4 }}>{l}</div>
            </div>
          ))}
        </div>
      </div>
      <BrowserFrame title="HUD LIVE · 1,102 门课程广场与 2026 新教材同步" dark neonColor="#EC4899" style={{ height: 650 }}>
        <OffthreadVideo src={asset('recordings/rec-03-courses-textbook.mp4')} startFrom={150} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </BrowserFrame>
    </AbsoluteFill>
  );
};

const V2Scene3: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ padding: '124px 72px 108px', display: 'grid', gridTemplateColumns: '1.1fr 0.9fr', gap: 40, alignItems: 'center' }}>
      <div style={{ opacity: e1.opacity, transform: `scale(${e1.scale})`, background: 'rgba(15,23,42,0.92)', border: '2px solid #FACC15', borderRadius: 32, padding: '44px 48px', boxShadow: '0 0 56px rgba(250,204,21,0.22)' }}>
        <div style={{ color: '#FACC15', fontFamily: 'MiSans', fontWeight: 900, fontSize: 22 }}>👑 推广期定额 500 席 · 终身装备一次解锁</div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 18, marginTop: 16 }}>
          <span style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 108, color: '#FDE047', lineHeight: 1 }}>¥699</span>
          <del style={{ fontFamily: 'MiSans', fontSize: 36, color: '#64748B' }}>¥1999</del>
          <span style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 28, color: '#22D3EE' }}>/ 终身买断</span>
        </div>
        <div style={{ marginTop: 26, display: 'grid', gap: 14, fontFamily: 'MiSans', fontSize: 23, color: '#F8FAFC' }}>
          <div>⚡ 解锁全站终身会员权益（无需再续费）</div>
          <div>⚡ AI 口语每天 50 局 + 跟读评分无限次</div>
          <div>⚡ 附赠合规单级推广资格（亦支持免费申请通道）</div>
        </div>
      </div>
      <div style={{ borderRadius: 30, overflow: 'hidden', height: 620, border: '2px solid rgba(250,204,21,0.55)' }}>
        <Img src={asset('ai-art/art-p07-fintech-gold-partner.png')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </div>
    </AbsoluteFill>
  );
};

const V2Scene4: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const bars = [
    { label: '会员卡首单佣金', pct: 60, txt: '60%', sub: '¥199 年卡首购立得 ¥119.40', color: '#22D3EE' },
    { label: '会员卡续费佣金', pct: 50, txt: '50%', sub: '注册长期绑定 · 续费笔笔 50%', color: '#EC4899' },
    { label: '合伙人版佣金', pct: 50, txt: '50%', sub: '每单 ¥349.50 · 2 单直接回本', color: '#FACC15' },
  ];
  return (
    <AbsoluteFill style={{ padding: '126px 80px 112px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <h2 style={{ fontFamily: 'SmileySans', fontSize: 68, color: '#FFFFFF', textAlign: 'center', margin: '0 0 42px' }}>
        硬核透明分成 · <span style={{ color: '#FACC15' }}>推荐 2 单直接回本！</span>
      </h2>
      <div style={{ display: 'grid', gap: 28 }}>
        {bars.map((b, i) => {
          const prog = spring({ frame: Math.max(0, frame - i * 8), fps, config: { damping: 15, stiffness: 100 } });
          return (
            <div key={i} style={{ background: 'rgba(15,23,42,0.9)', border: `1.5px solid ${b.color}88`, borderRadius: 24, padding: '24px 34px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 14 }}>
                <div>
                  <span style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 30, color: '#FFFFFF' }}>{b.label}</span>
                  <span style={{ fontFamily: 'MiSans', fontSize: 22, color: '#94A3B8', marginLeft: 20 }}>{b.sub}</span>
                </div>
                <span style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 54, color: b.color }}>{b.txt}</span>
              </div>
              <div style={{ height: 22, background: '#1E293B', borderRadius: 999, overflow: 'hidden' }}>
                <div style={{ width: `${b.pct * 1.4 * prog}%`, height: '100%', background: b.color, borderRadius: 999, boxShadow: `0 0 20px ${b.color}` }} />
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

const V2Scene5: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: '110px 80px' }}>
      <div style={{ opacity: e1.opacity, transform: `scale(${e1.scale})`, width: '100%', background: 'linear-gradient(135deg, rgba(16,185,129,0.22), rgba(6,182,212,0.18))', border: '2.5px solid #34D399', borderRadius: 36, padding: '54px 64px', textAlign: 'center', boxShadow: '0 0 70px rgba(52,211,153,0.28)' }}>
        <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 24, color: '#6EE7B7', letterSpacing: 3 }}>
          NO PLATFORM CUT · 拒绝任何暗扣套路
        </div>
        <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 92, color: '#34D399', margin: '18px 0', textShadow: '0 0 36px rgba(52,211,153,0.45)' }}>
          0 手续费 · 0 服务费
        </div>
        <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 38, color: '#FFFFFF' }}>
          按实际成交金额全额计佣 · 当日结算 · 满 ¥10 支付宝秒级到账
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 24, marginTop: 34 }}>
          {['严格仅单级推广', '0 天冷静期当日入账', '支付宝官方商家转账', '电子协议合规保障'].map((t, i) => (
            <div key={i} style={{ background: 'rgba(7,11,25,0.85)', border: '1.5px solid #34D399', padding: '12px 26px', borderRadius: 999, fontFamily: 'MiSans', fontWeight: 900, fontSize: 21, color: '#A7F3D0' }}>
              ✓ {t}
            </div>
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const V2Scene6: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ padding: '122px 68px 106px', display: 'grid', gridTemplateColumns: '1.15fr 0.85fr', gap: 36, alignItems: 'center' }}>
      <BrowserFrame title="HUD VERIFIED · 实拍合伙人中心与公司资质公示" dark neonColor="#38BDF8" style={{ height: 650 }}>
        <OffthreadVideo src={asset('recordings/rec-04-partner-qual.mp4')} startFrom={210} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </BrowserFrame>
      <div style={{ opacity: e1.opacity, transform: `translateY(${e1.y}px)`, background: 'rgba(15,23,42,0.92)', border: '1.5px solid #38BDF8', borderRadius: 28, padding: '36px 34px', display: 'grid', gap: 18 }}>
        <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 36, color: '#38BDF8' }}>🛡️ 权威企业资质核验</div>
        {[
          ['运营主体', '北京喵学科技有限公司'],
          ['信用代码', '91110114MAKRU1LX8N'],
          ['注册资本', '100 万元人民币'],
          ['ICP 备案', '京ICP备2026079515号'],
          ['官方通道', '微信支付 / 支付宝官方直连'],
        ].map(([k, v], i) => (
          <div key={i} style={{ borderBottom: '1px solid rgba(148,163,184,0.2)', paddingBottom: 12 }}>
            <div style={{ fontFamily: 'MiSans', fontSize: 16, color: '#94A3B8' }}>{k}</div>
            <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 24, color: '#F8FAFC', marginTop: 2 }}>{v}</div>
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

const V2Scene7: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: 72 }}>
      <div style={{ opacity: e1.opacity, transform: `scale(${e1.scale})`, background: 'rgba(15,23,42,0.94)', border: '2.5px solid #22D3EE', borderRadius: 38, padding: '54px 68px', width: 1540, display: 'flex', justifyContent: 'space-between', alignItems: 'center', boxShadow: '0 0 72px rgba(34,211,238,0.32)' }}>
        <div>
          <div style={{ fontFamily: 'SmileySans', fontSize: 78, color: '#22D3EE' }}>立即开启第一关！</div>
          <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 38, color: '#FFFFFF', marginTop: 12 }}>
            浏览器访问 <span style={{ color: '#FACC15' }}>typenow.cn</span> · 每天免费畅练 30 分钟
          </div>
          <div style={{ fontFamily: 'MiSans', fontSize: 19, color: '#94A3B8', marginTop: 18 }}>
            北京喵学科技有限公司 · 91110114MAKRU1LX8N · 京ICP备2026079515号
          </div>
        </div>
        <div style={{ display: 'flex', gap: 20 }}>
          <div style={{ background: '#FFFFFF', padding: 14, borderRadius: 20, textAlign: 'center' }}>
            <Img src={asset('brand/qr-site.png')} style={{ width: 170, height: 170, display: 'block' }} />
            <div style={{ color: '#070B19', fontFamily: 'MiSans', fontWeight: 900, fontSize: 17, marginTop: 6 }}>扫码即开即练</div>
          </div>
          <div style={{ background: '#FFFFFF', padding: 14, borderRadius: 20, textAlign: 'center' }}>
            <Img src={asset('brand/wechat-kf.png')} style={{ width: 170, height: 170, objectFit: 'contain', display: 'block' }} />
            <div style={{ color: '#070B19', fontFamily: 'MiSans', fontWeight: 900, fontSize: 17, marginTop: 6 }}>官方客服微信</div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const PromoV2Cyber: React.FC = () => {
  const ready = usePackFonts();
  const tl = TIMELINES.v2;
  const comps = [V2Scene0, V2Scene1, V2Scene2, V2Scene3, V2Scene4, V2Scene5, V2Scene6, V2Scene7];
  return (
    <AbsoluteFill style={{ background: '#060916', color: '#F8FAFC' }}>
      <FontLoader />
      <CyberBackdrop />
      <Audio src={asset('audio/v2-audio.wav')} />
      <TopBrandBadge dark accent="#EC4899" tag="高燃闯关篇 · GAME ON" />
      {ready &&
        comps.map((Comp, i) => (
          <Sequence key={i} from={tl.scenes[i].from} durationInFrames={tl.scenes[i].to - tl.scenes[i].from}>
            <Comp />
          </Sequence>
        ))}
      <SubtitleBar scenes={tl.scenes} variant="cyber" />
    </AbsoluteFill>
  );
};

// ============================================================================
// VIDEO 3: 温暖人文信赖风 (Warm Documentary & Family / Prudent Partner Story)
// ============================================================================
const V3Scene0: React.FC = () => {
  const e1 = useEnter(0);
  const frame = useCurrentFrame();
  const zoom = interpolate(frame, [0, 311], [1, 1.07]);
  return (
    <AbsoluteFill style={{ padding: '124px 72px 108px', display: 'grid', gridTemplateColumns: '0.96fr 1.04fr', gap: 44, alignItems: 'center' }}>
      <div style={{ borderRadius: 32, overflow: 'hidden', height: 640, border: '3px solid #FDE68A', boxShadow: '0 26px 60px rgba(180,83,9,0.14)' }}>
        <Img src={asset('ai-art/art-vid3-warm-family.png')} style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${zoom})` }} />
      </div>
      <div style={{ opacity: e1.opacity, transform: `translateY(${e1.y}px)` }}>
        <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 21, color: '#B45309', letterSpacing: 2 }}>
          WARM STORY · 陪伴成长的长期主义
        </div>
        <h1 style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 64, lineHeight: 1.18, color: '#1C1917', margin: '18px 0 0' }}>
          最好的投资是投资自己<br />
          <span style={{ color: '#D97706' }}>把英语真正用出来</span>
        </h1>
        <p style={{ fontFamily: 'MiSans', fontSize: 26, lineHeight: 1.65, color: '#57534E', marginTop: 22 }}>
          无论是陪孩子同步校内新教材，还是成年人重拾口语与职场竞争力，每天 30 分钟安静敲句，让每一次输入都沉淀为真实能力。
        </p>
      </div>
    </AbsoluteFill>
  );
};

const V3Scene1: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ padding: '122px 68px 106px', display: 'grid', gridTemplateColumns: '1.18fr 0.82fr', gap: 36, alignItems: 'center' }}>
      <BrowserFrame title="温暖伴学 · 22,500+ 张 3D 场景句图 + 逐词听写与发音引导" style={{ height: 650 }}>
        <OffthreadVideo src={asset('recordings/rec-02-practice-typing.mp4')} startFrom={90} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </BrowserFrame>
      <div style={{ opacity: e1.opacity, transform: `translateY(${e1.y}px)`, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ borderRadius: 24, overflow: 'hidden', height: 290, border: '2px solid #FDE68A' }}>
          <Img src={asset('ai-art/art-p03-pixar-sunny-study.png')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
        <div style={{ background: '#FFFFFF', borderRadius: 24, padding: '26px 28px', border: '1.5px solid #FDE68A', boxShadow: '0 14px 32px rgba(180,83,9,0.07)' }}>
          <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 30, color: '#9A3412' }}>图文声手 · 四维伴学</div>
          <div style={{ fontFamily: 'MiSans', fontSize: 20, lineHeight: 1.7, color: '#57534E', marginTop: 10 }}>
            · 2026 新课标小初高同步课本<br />
            · 听写 / 拼图 / 语法精讲 / AI 口语跟读<br />
            · 48 个国际音标口型 + 智能错题回炉
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

const V3Scene2: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ padding: '122px 68px 106px', display: 'grid', gridTemplateColumns: '0.88fr 1.12fr', gap: 36, alignItems: 'center' }}>
      <div style={{ opacity: e1.opacity, transform: `translateY(${e1.y}px)`, background: '#FFFFFF', borderRadius: 30, padding: '38px 36px', border: '1.5px solid #E7E5E4', boxShadow: '0 18px 42px rgba(28,25,23,0.06)' }}>
        <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 22, color: '#047857' }}>TRY FIRST · 真诚体验驱动</div>
        <h2 style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 46, lineHeight: 1.2, color: '#1C1917', margin: '12px 0 18px' }}>
          每天免费练 30 分钟<br />1,100+ 门课完整开放
        </h2>
        <p style={{ fontFamily: 'MiSans', fontSize: 21, lineHeight: 1.65, color: '#57534E' }}>
          不设强制收费墙，先踏踏实实练出效果。需要不限时长畅学时，月卡 ¥29、季卡 ¥79、年卡 ¥199，首购与续费同价。
        </p>
      </div>
      <BrowserFrame title="实拍 · 全站课程广场与 2026 同步课本专区" style={{ height: 650 }}>
        <OffthreadVideo src={asset('recordings/rec-03-courses-textbook.mp4')} startFrom={60} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </BrowserFrame>
    </AbsoluteFill>
  );
};

const V3Scene3: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ padding: '124px 72px 108px', display: 'grid', gridTemplateColumns: '1.05fr 0.95fr', gap: 40, alignItems: 'center' }}>
      <div style={{ opacity: e1.opacity, transform: `translateY(${e1.y}px)`, background: '#1C1917', color: '#FEF3C7', borderRadius: 34, padding: '44px 48px', border: '2px solid #D97706' }}>
        <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 20, color: '#FBBF24' }}>一份陪伴全家终身的学习资产 · 推广期 500 席</div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 18, marginTop: 16 }}>
          <span style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 102, color: '#FDE68A', lineHeight: 1 }}>¥699</span>
          <del style={{ fontFamily: 'MiSans', fontSize: 34, color: '#A8A29E' }}>¥1999</del>
          <span style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 26, color: '#FCD34D' }}>一次买断 · 终身有效</span>
        </div>
        <div style={{ marginTop: 24, display: 'grid', gap: 14, fontFamily: 'MiSans', fontSize: 22, color: '#FAF7F2' }}>
          <div>✓ 终身解锁全站全部课程，后续新增课程免费学</div>
          <div>✓ AI 口语对话提升至每天 50 局 + 跟读评分不限次数</div>
          <div>✓ 同时获得合规单级推广资格（亦保留免费申请通道）</div>
        </div>
      </div>
      <div style={{ borderRadius: 30, overflow: 'hidden', height: 620, border: '2px solid #E7E5E4' }}>
        <Img src={asset('ai-art/art-p06-editorial-watercolor.png')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </div>
    </AbsoluteFill>
  );
};

const V3Scene4: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ padding: '124px 72px 108px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <div style={{ textAlign: 'center', marginBottom: 34 }}>
        <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 22, color: '#B45309' }}>先自己用明白，再真诚分享给身边朋友 · 严格仅单级推广</div>
        <h2 style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 54, color: '#1C1917', margin: '10px 0 0' }}>
          明面固定透明佣金 · <span style={{ color: '#047857' }}>分享 2 单合伙人即抵消开通成本</span>
        </h2>
      </div>
      <div style={{ opacity: e1.opacity, transform: `translateY(${e1.y}px)`, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 28 }}>
        {[
          ['会员卡首单佣金', '60%', '推荐 1 单 ¥199 年卡首购 = ¥119.40', '#B45309'],
          ['会员卡续费佣金', '50%', '注册即长期绑定 · 后续续费持续 50%', '#1D4ED8'],
          ['合伙人版佣金', '50%', '每单 ¥349.50 · 2 单合计 ¥699 即回本', '#047857'],
        ].map(([t, r, d, c], i) => (
          <div key={i} style={{ background: '#FFFFFF', borderRadius: 28, padding: '38px 30px', textAlign: 'center', border: '1.5px solid #E7E5E4', boxShadow: '0 18px 40px rgba(28,25,23,0.06)' }}>
            <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 26, color: '#44403C' }}>{t}</div>
            <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 98, color: c, lineHeight: 1.1, margin: '14px 0' }}>{r}</div>
            <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 21, color: '#57534E' }}>{d}</div>
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

const V3Scene5: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', padding: '110px 80px' }}>
      <div style={{ opacity: e1.opacity, transform: `scale(${e1.scale})`, width: '100%', background: '#FFFFFF', border: '2.5px solid #059669', borderRadius: 36, padding: '52px 64px', boxShadow: '0 26px 60px rgba(5,150,105,0.12)', textAlign: 'center' }}>
        <div style={{ display: 'inline-block', background: '#ECFDF5', color: '#047857', padding: '8px 24px', borderRadius: 999, fontFamily: 'MiSans', fontWeight: 900, fontSize: 22 }}>
          干净透明 · 不扣一分钱通道费与服务费
        </div>
        <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 84, color: '#047857', margin: '18px 0 12px' }}>
          0 手续费 · 0 服务费 · 全额到账
        </div>
        <p style={{ fontFamily: 'MiSans', fontSize: 28, color: '#334155', margin: 0 }}>
          当日结算（0 天冷静期） · 满 ¥10 即可提现 · 支付宝官方商家转账即时到账
        </p>
        <p style={{ fontFamily: 'MiSans', fontSize: 18, color: '#78716C', marginTop: 22 }}>
          ※ 严格仅单级推广，不发展下级、不拉人头；实际佣金按好友实付金额计算，因个人分享情况而异，不作固定收益承诺。
        </p>
      </div>
    </AbsoluteFill>
  );
};

const V3Scene6: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ padding: '122px 68px 106px', display: 'grid', gridTemplateColumns: '1.12fr 0.88fr', gap: 36, alignItems: 'center' }}>
      <BrowserFrame title="实拍 · 合伙人招募页与北京喵学科技有限公司资质公示" style={{ height: 650 }}>
        <OffthreadVideo src={asset('recordings/rec-04-partner-qual.mp4')} startFrom={150} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </BrowserFrame>
      <div style={{ opacity: e1.opacity, transform: `translateY(${e1.y}px)`, background: '#FFFFFF', borderRadius: 28, padding: '36px 34px', border: '1.5px solid #E7E5E4', display: 'grid', gap: 16 }}>
        <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 36, color: '#1C1917' }}>齐全证照 · 安心托付</div>
        {[
          ['企业名称', '北京喵学科技有限公司'],
          ['统一社会信用代码', '91110114MAKRU1LX8N'],
          ['注册资本', '100 万元人民币'],
          ['工信部备案号', '京ICP备2026079515号'],
          ['合规保障', '官方微信/支付宝直连 · 电子合作协议 · 依法报税'],
        ].map(([k, v], i) => (
          <div key={i} style={{ background: '#FAF7F2', padding: '14px 20px', borderRadius: 16 }}>
            <div style={{ fontFamily: 'MiSans', fontSize: 15, color: '#78716C' }}>{k}</div>
            <div style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 21, color: '#1C1917', marginTop: 2 }}>{v}</div>
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

const V3Scene7: React.FC = () => {
  const e1 = useEnter(0);
  return (
    <AbsoluteFill style={{ padding: '124px 72px 108px', display: 'grid', gridTemplateColumns: '0.9fr 1.1fr', gap: 40, alignItems: 'center' }}>
      <div style={{ borderRadius: 32, overflow: 'hidden', height: 620, border: '2px solid #FDE68A' }}>
        <Img src={asset('ai-art/art-vid3-sunrise-growth.png')} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </div>
      <div style={{ opacity: e1.opacity, transform: `translateY(${e1.y}px)`, background: '#1C1917', color: '#FAF7F2', borderRadius: 34, padding: '44px 48px' }}>
        <h2 style={{ fontFamily: 'MiSans', fontWeight: 900, fontSize: 50, color: '#FDE68A', margin: 0 }}>
          先免费练 30 分钟<br />感受把英语敲出来的踏实感
        </h2>
        <p style={{ fontFamily: 'MiSans', fontSize: 23, color: '#E7E5E4', marginTop: 16 }}>
          电脑 / 平板 / 手机直接访问：<strong>https://typenow.cn</strong>
        </p>
        <div style={{ display: 'flex', gap: 18, marginTop: 26 }}>
          {[
            ['brand/qr-site.png', '官网即开即练'],
            ['brand/wechat-kf.png', '官方客服微信'],
            ['brand/wechat-oa.jpeg', '官方公众号'],
          ].map(([img, lbl], i) => (
            <div key={i} style={{ background: '#FFFFFF', padding: 12, borderRadius: 18, textAlign: 'center' }}>
              <Img src={asset(img)} style={{ width: 136, height: 136, objectFit: 'contain', display: 'block' }} />
              <div style={{ color: '#1C1917', fontFamily: 'MiSans', fontWeight: 900, fontSize: 15, marginTop: 6 }}>{lbl}</div>
            </div>
          ))}
        </div>
        <div style={{ fontFamily: 'MiSans', fontSize: 15, color: '#A8A29E', marginTop: 18 }}>
          北京喵学科技有限公司 · 91110114MAKRU1LX8N · 京ICP备2026079515号
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const PromoV3Warm: React.FC = () => {
  const ready = usePackFonts();
  const tl = TIMELINES.v3;
  const comps = [V3Scene0, V3Scene1, V3Scene2, V3Scene3, V3Scene4, V3Scene5, V3Scene6, V3Scene7];
  return (
    <AbsoluteFill
      style={{
        background: 'linear-gradient(180deg, #FFFBF2 0%, #FEF3C7 52%, #FAF7F2 100%)',
        color: '#1C1917',
      }}
    >
      <FontLoader />
      <Audio src={asset('audio/v3-audio.wav')} />
      <TopBrandBadge accent="#B45309" tag="温暖信赖篇 · 长期主义" />
      {ready &&
        comps.map((Comp, i) => (
          <Sequence key={i} from={tl.scenes[i].from} durationInFrames={tl.scenes[i].to - tl.scenes[i].from}>
            <Comp />
          </Sequence>
        ))}
      <SubtitleBar scenes={tl.scenes} variant="warm" />
    </AbsoluteFill>
  );
};
