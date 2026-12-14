// Post-production wrapper for a finished demo mp4: an animated intro card, the recording itself (its own narration audio
// untouched), an optional chapter progress bar, and an outro card. The recording keeps its in-page camera, captions and chapter
// titles; Remotion only adds what the recorder cannot draw before the first narration or after the last one.
// Brand colours, name and logo come from props (wrap.sh fills them from the props JSON and demo.config.json).
import { Video } from '@remotion/media';
import { linearTiming, TransitionSeries } from '@remotion/transitions';
import { fade } from '@remotion/transitions/fade';
import React from 'react';
import {
  AbsoluteFill,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

export type Chapter = { label: string; at?: number };

export type Brand = {
  name?: string;
  accent?: string;
  // Three colours of the radial background, light to dark.
  background?: [string, string, string];
  // File name inside public/ (wrap.sh copies brand.logoFile there). Without it a monogram of `name` is drawn.
  logo?: string;
};

export type DemoWrapProps = {
  src: string;
  durationSec: number;
  kicker: string;
  title: string;
  subtitle: string;
  chapters: Chapter[];
  outroTitle: string;
  outroPoints: string[];
  footer: string;
  // Card lengths in seconds (defaults 4 and 5). Shorter cards keep a short video short.
  introSec?: number;
  outroSec?: number;
  brand?: Brand;
};

export const FPS = 30;
export const introFrames = (p: DemoWrapProps) => Math.round((p.introSec ?? 4) * FPS);
export const outroFrames = (p: DemoWrapProps) => Math.round((p.outroSec ?? 5) * FPS);
export const FADE = 15;

/** Total frames: transitions overlap the scenes they join, so each one is subtracted. */
export const totalFrames = (p: DemoWrapProps) =>
  introFrames(p) + Math.ceil(p.durationSec * FPS) + outroFrames(p) - 2 * FADE;

const FONT = '-apple-system, "Segoe UI", sans-serif';

const palette = (b?: Brand) => {
  const bg = b?.background ?? ['#2a2f9e', '#151a66', '#0b1033'];
  return {
    accent: b?.accent ?? '#f5b301',
    bg: `radial-gradient(ellipse at 50% 40%, ${bg[0]} 0%, ${bg[1]} 45%, ${bg[2]} 100%)`,
    dark: bg[2],
  };
};

/** The brand logo, or a monogram circle with the first letter of the name. */
const Logo: React.FC<{ width: number; brand?: Brand }> = ({ width, brand }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 14 } });
  const { accent, dark } = palette(brand);
  if (brand?.logo) return <Img src={staticFile(brand.logo)} style={{ width, transform: `scale(${pop})` }} />;
  return (
    <div
      style={{
        width, height: width, borderRadius: '50%', background: accent, color: dark, display: 'grid', placeItems: 'center',
        fontSize: width * 0.5, fontWeight: 800, fontFamily: FONT, transform: `scale(${pop})`,
      }}
    >
      {(brand?.name ?? '?').slice(0, 1).toUpperCase()}
    </div>
  );
};

/** Fades and lifts a block in after `delay` frames. */
const Up: React.FC<{ delay: number; children: React.ReactNode }> = ({ delay, children }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = spring({ frame: frame - delay, fps, config: { damping: 200 } });
  return <div style={{ opacity: p, transform: `translateY(${(1 - p) * 24}px)` }}>{children}</div>;
};

// The cards were laid out for 1440x900; `zoom` scales them with the composition height so 1080p keeps the same look.
const useCardZoom = () => useVideoConfig().height / 900;

const Intro: React.FC<DemoWrapProps> = (p) => {
  const frame = useCurrentFrame();
  const zoom = useCardZoom();
  const { accent, bg } = palette(p.brand);
  const push = interpolate(frame, [0, introFrames(p)], [1, 1.05]);
  return (
    <AbsoluteFill style={{ background: bg, color: '#fff', fontFamily: FONT, alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22, transform: `scale(${push})`, textAlign: 'center', zoom }}>
        <Logo width={110} brand={p.brand} />
        <Up delay={12}>
          <div style={{ font: '800 18px/1 ui-monospace, Menlo, monospace', letterSpacing: '0.32em', color: accent }}>{p.kicker}</div>
        </Up>
        <Up delay={20}>
          <div style={{ fontSize: 68, fontWeight: 800, lineHeight: 1.08, maxWidth: 1100 }}>{p.title}</div>
        </Up>
        <Up delay={28}>
          <div style={{ width: 72, height: 5, borderRadius: 3, background: accent, margin: '0 auto' }} />
        </Up>
        <Up delay={32}>
          <div style={{ fontSize: 26, opacity: 0.85, maxWidth: 1000 }}>{p.subtitle}</div>
        </Up>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center', maxWidth: 1150, marginTop: 14 }}>
          {p.chapters.map((c, i) => (
            <Up key={c.label} delay={44 + i * 6}>
              <div style={{ fontSize: 19, fontWeight: 600, padding: '8px 16px', borderRadius: 999, background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.22)' }}>
                <span style={{ color: accent, marginRight: 8 }}>{String(i + 1).padStart(2, '0')}</span>
                {c.label}
              </div>
            </Up>
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** A thin bar along the bottom edge, with a tick at each chapter that has an `at` second. */
const Progress: React.FC<DemoWrapProps> = (p) => {
  const frame = useCurrentFrame();
  const { accent, dark } = palette(p.brand);
  const total = p.durationSec * FPS;
  const marks = p.chapters.filter((c) => typeof c.at === 'number');
  if (!marks.length) return null;
  return (
    <AbsoluteFill style={{ justifyContent: 'flex-end', pointerEvents: 'none' }}>
      <div style={{ position: 'relative', height: 6, background: `${dark}59` }}>
        <div style={{ position: 'absolute', inset: 0, width: `${Math.min(1, frame / total) * 100}%`, background: accent }} />
        {marks.map((c) => (
          <div key={c.label} style={{ position: 'absolute', top: 0, bottom: 0, width: 3, left: `${((c.at as number) / p.durationSec) * 100}%`, background: '#fff' }} />
        ))}
      </div>
    </AbsoluteFill>
  );
};

const Outro: React.FC<DemoWrapProps> = (p) => {
  const { accent, bg } = palette(p.brand);
  return (
    <AbsoluteFill style={{ background: bg, color: '#fff', fontFamily: FONT, alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 26, textAlign: 'center', zoom: useCardZoom() }}>
        <Up delay={4}>
          <div style={{ fontSize: 60, fontWeight: 800 }}>{p.outroTitle}</div>
        </Up>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'flex-start' }}>
          {p.outroPoints.map((t, i) => (
            <Up key={t} delay={14 + i * 7}>
              <div style={{ fontSize: 26, display: 'flex', gap: 14, alignItems: 'center' }}>
                <span style={{ width: 12, height: 12, borderRadius: 3, background: accent, flex: 'none' }} />
                {t}
              </div>
            </Up>
          ))}
        </div>
        <Up delay={14 + p.outroPoints.length * 7 + 6}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 18, opacity: 0.8, fontSize: 20 }}>
            <Logo width={48} brand={p.brand} />
            {p.footer}
          </div>
        </Up>
      </div>
    </AbsoluteFill>
  );
};

export const DemoWrap: React.FC<DemoWrapProps> = (p) => {
  const main = Math.ceil(p.durationSec * FPS);
  const { dark } = palette(p.brand);
  return (
    <AbsoluteFill style={{ background: dark }}>
      <TransitionSeries>
        <TransitionSeries.Sequence name="Intro" durationInFrames={introFrames(p)}>
          <Intro {...p} />
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: FADE })} />
        <TransitionSeries.Sequence name="Recording" durationInFrames={main}>
          <AbsoluteFill>
            <Video src={staticFile(p.src)} />
            <Progress {...p} />
          </AbsoluteFill>
        </TransitionSeries.Sequence>
        <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: FADE })} />
        <TransitionSeries.Sequence name="Outro" durationInFrames={outroFrames(p)}>
          <Outro {...p} />
        </TransitionSeries.Sequence>
      </TransitionSeries>
    </AbsoluteFill>
  );
};
