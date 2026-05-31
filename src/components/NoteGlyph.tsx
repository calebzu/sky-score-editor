import React from "react";
import type { Octave } from "../parser/types";
import { theme } from "../theme";

interface Props {
  degree: number;
  octave: Octave;
  /** Digit font size in px */
  size: number;
  color: string;
  /** Accidental: 1=♯ / -1=♭ */
  accidental?: 1 | -1;
}

/** A single numbered-notation (jianpu) note: digit + octave dot (high = dot above / low = dot below / mid = no dot). */
export const NoteGlyph: React.FC<Props> = ({ degree, octave, size, color, accidental }) => {
  const dotSize = Math.round(size * 0.14);
  const slot = Math.round(size * 0.22);
  const dot = (
    <span
      style={{
        display: "block",
        width: dotSize,
        height: dotSize,
        borderRadius: "50%",
        background: color,
      }}
    />
  );

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        lineHeight: 1,
      }}
    >
      <div style={{ height: slot, display: "flex", alignItems: "flex-end" }}>
        {octave === "high" ? dot : null}
      </div>
      <span
        style={{
          fontSize: size,
          fontWeight: 700,
          color,
          fontFamily: theme.fonts.main,
        }}
      >
        {accidental === 1 ? (
          <span style={{ fontSize: size * 0.6 }}>♯</span>
        ) : accidental === -1 ? (
          <span style={{ fontSize: size * 0.6 }}>♭</span>
        ) : null}
        {degree}
      </span>
      <div style={{ height: slot, display: "flex", alignItems: "flex-start" }}>
        {octave === "low" ? dot : null}
      </div>
    </div>
  );
};
