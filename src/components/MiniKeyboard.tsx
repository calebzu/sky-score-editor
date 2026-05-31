import React from "react";
import { COLS, ROWS, TOTAL_KEYS } from "../parser/keymap";
import { theme } from "../theme";

interface Props {
  /** Currently pressed key numbers, 1-15 */
  activeKeys: number[];
  /** Glow intensity 0-1, decays with progress within the beat */
  intensity: number;
  /** Diamond diagonal footprint (cell side length) in px */
  cell?: number;
}

/**
 * Sky-style diamond keyboard: 3x5 rotated squares (diamonds), emitting a warm glow when pressed.
 * Pure presentational component; animation is driven per frame from the parent.
 */
export const MiniKeyboard: React.FC<Props> = ({
  activeKeys,
  intensity,
  cell = 66,
}) => {
  const active = new Set(activeKeys);
  const keys = Array.from({ length: TOTAL_KEYS }, (_, i) => i + 1);
  const glow = Math.max(0, Math.min(1, intensity));
  const diamond = Math.round(cell * 0.7);

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(${COLS}, ${cell}px)`,
        gridTemplateRows: `repeat(${ROWS}, ${cell}px)`,
        placeItems: "center",
        padding: 26,
        borderRadius: 26,
        background:
          "linear-gradient(160deg, rgba(36,44,92,0.55), rgba(12,16,40,0.65))",
        border: "1px solid rgba(170,190,255,0.18)",
        boxShadow:
          "0 18px 50px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.06)",
        backdropFilter: "blur(2px)",
      }}
    >
      {keys.map((k) => {
        const on = active.has(k);
        const scale = on ? 1 + 0.08 * glow : 1;
        return (
          <div
            key={k}
            style={{
              width: diamond,
              height: diamond,
              borderRadius: diamond * 0.26,
              transform: `rotate(45deg) scale(${scale})`,
              background: on
                ? `radial-gradient(circle at 50% 45%, #fff0c8 0%, ${theme.colors.active} 55%, #e9a13c 100%)`
                : "linear-gradient(135deg, #2c3672 0%, #161d44 100%)",
              border: on
                ? "1.5px solid #ffe6a0"
                : "1.5px solid rgba(150,170,255,0.28)",
              boxShadow: on
                ? `0 0 ${20 + 26 * glow}px ${4 + 8 * glow}px ${theme.colors.activeGlow}, inset 0 0 10px rgba(255,255,255,0.5)`
                : "inset 0 1px 2px rgba(255,255,255,0.10), inset 0 -2px 4px rgba(0,0,0,0.35)",
            }}
          />
        );
      })}
    </div>
  );
};
