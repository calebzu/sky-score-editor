import React from "react";
import { theme } from "../theme";

interface Props {
  /** Key numbers pressed on the current beat; empty array means a rest */
  keys: number[];
  /** Glow/scale intensity 0-1, strongest at beat onset then decaying */
  intensity: number;
}

/** Main visual: render the current beat's key numbers as large digits, chords side by side. A rest shows a dim dot. */
export const NumberDisplay: React.FC<Props> = ({ keys, intensity }) => {
  const glow = Math.max(0, Math.min(1, intensity));
  const scale = 0.92 + 0.12 * glow;

  if (keys.length === 0) {
    return (
      <div
        style={{
          fontSize: 200,
          color: theme.colors.dim,
          opacity: 0.3,
          fontFamily: theme.fonts.main,
        }}
      >
        ·
      </div>
    );
  }

  return (
    <div
      style={{
        display: "flex",
        gap: 56,
        transform: `scale(${scale})`,
      }}
    >
      {keys.map((k) => (
        <span
          key={k}
          style={{
            fontSize: 260,
            fontWeight: 800,
            lineHeight: 1,
            color: theme.colors.text,
            fontFamily: theme.fonts.main,
            textShadow: `0 0 ${26 + 44 * glow}px ${theme.colors.activeGlow}`,
          }}
        >
          {k}
        </span>
      ))}
    </div>
  );
};
