import React, { useMemo } from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { theme } from "../theme";

/**
 * Sky's ethereal backdrop layer (Step 9 criteria 1-2; criterion 3 candle dropped on 2026-05-28):
 *  - Deep purple-blue night-sky radial gradient
 *  - 64 stars drifting slowly per frame + faint twinkle
 *  - 2 soft distant mountain layers (Bezier curves + top feathered gradient blending into the sky)
 *
 * Key discipline: all motion computed per frame via useCurrentFrame() + sin();
 * no CSS animation / transition (Remotion captures frame by frame, so CSS transitions never apply).
 */

const STAR_COUNT = 64;

interface Star {
  x: number;
  y: number;
  r: number;
  phaseX: number;
  phaseY: number;
  twinkle: number;
  baseAlpha: number;
}

function rand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function makeStars(w: number, h: number): Star[] {
  return Array.from({ length: STAR_COUNT }, (_, i) => ({
    x: rand(i * 7) * w,
    y: rand(i * 7 + 1) * h * 0.78,
    r: 0.6 + rand(i * 7 + 2) * 1.8,
    phaseX: rand(i * 7 + 3) * Math.PI * 2,
    phaseY: rand(i * 7 + 4) * Math.PI * 2,
    twinkle: rand(i * 7 + 5) * Math.PI * 2,
    baseAlpha: 0.4 + rand(i * 7 + 6) * 0.5,
  }));
}

/**
 * Connect ridge points (vertical offsets) into a soft mountain ridge using cubic Beziers.
 * Control points sit between adjacent points offset by step*0.4 (horizontal), giving S-shaped transitions with no sharp corners.
 */
function mountainPath(w: number, h: number, baseY: number, ridges: number[]): string {
  const step = w / (ridges.length - 1);
  const y = (i: number) => (baseY + ridges[i]!) * h;
  let d = `M 0 ${y(0)}`;
  for (let i = 0; i < ridges.length - 1; i++) {
    const x0 = i * step;
    const x1 = (i + 1) * step;
    const cx0 = x0 + step * 0.4;
    const cx1 = x1 - step * 0.4;
    d += ` C ${cx0} ${y(i)}, ${cx1} ${y(i + 1)}, ${x1} ${y(i + 1)}`;
  }
  d += ` L ${w} ${h} L 0 ${h} Z`;
  return d;
}

export const Backdrop: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const t = frame / fps;

  const stars = useMemo(() => makeStars(width, height), [width, height]);

  // Distant mountain ridge vertical offsets (relative to baseY, in screen-height ratio).
  const farRidges = useMemo(
    () => [-0.04, -0.08, -0.03, -0.10, -0.04, -0.11, -0.06, -0.09, -0.05],
    [],
  );
  const nearRidges = useMemo(
    () => [0.0, -0.05, 0.01, -0.07, -0.02, -0.04, -0.01, -0.06, 0.0],
    [],
  );

  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      {/* Night-sky radial gradient */}
      <AbsoluteFill
        style={{
          background: `radial-gradient(140% 100% at 50% 0%, ${theme.colors.night2} 0%, ${theme.colors.night1} 38%, ${theme.colors.night0} 100%)`,
        }}
      />

      {/* Stars: slow per-frame drift + faint twinkle */}
      <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
        {stars.map((s, i) => {
          const dx = Math.sin(t * 0.15 + s.phaseX) * 10;
          const dy = Math.sin(t * 0.10 + s.phaseY) * 6;
          const twinkle = (Math.sin(t * 0.6 + s.twinkle) + 1) / 2;
          const alpha = s.baseAlpha * (0.55 + twinkle * 0.45);
          return (
            <circle
              key={i}
              cx={s.x + dx}
              cy={s.y + dy}
              r={s.r}
              fill={theme.colors.star}
              opacity={alpha}
            />
          );
        })}
      </svg>

      {/* 2 distant mountain layers: soft Bezier curves + top feathered gradient (mountainFar behind, mountainNear in front) */}
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        style={{ position: "absolute", inset: 0 }}
      >
        <defs>
          <linearGradient id="mt-far-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={theme.colors.mountainFar} stopOpacity="0" />
            <stop offset="35%" stopColor={theme.colors.mountainFar} stopOpacity="0.35" />
            <stop offset="100%" stopColor={theme.colors.mountainFar} stopOpacity="0.7" />
          </linearGradient>
          <linearGradient id="mt-near-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={theme.colors.mountainNear} stopOpacity="0" />
            <stop offset="40%" stopColor={theme.colors.mountainNear} stopOpacity="0.55" />
            <stop offset="100%" stopColor={theme.colors.mountainNear} stopOpacity="0.95" />
          </linearGradient>
        </defs>
        <path d={mountainPath(width, height, 0.82, farRidges)} fill="url(#mt-far-grad)" />
        <path d={mountainPath(width, height, 0.92, nearRidges)} fill="url(#mt-near-grad)" />
      </svg>
    </AbsoluteFill>
  );
};
