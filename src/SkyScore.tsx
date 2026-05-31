import React from "react";
import {
  AbsoluteFill,
  Audio,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { Backdrop } from "./components/Backdrop";
import { ScoreSheet } from "./components/ScoreSheet";
import type { SkyScoreProps } from "./Root";
import { theme } from "./theme";

export const SkyScore: React.FC<SkyScoreProps> = ({ timeline, audio }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (!timeline) {
    return <AbsoluteFill style={{ background: theme.colors.night0 }} />;
  }

  const framesPerBeat = (60 / timeline.bpm) * fps;
  const nowBeat = frame / framesPerBeat; // current time (beats, float)

  return (
    <AbsoluteFill
      style={{
        fontFamily: theme.fonts.main,
        color: theme.colors.text,
        overflow: "hidden",
      }}
    >
      <Backdrop />
      {audio ? <Audio src={staticFile(audio)} /> : null}

      {/* Song title */}
      <div
        style={{
          position: "absolute",
          top: 30,
          left: 64,
          fontSize: 32,
          fontWeight: 700,
          color: theme.colors.text,
          letterSpacing: 2,
        }}
      >
        {timeline.name}
      </div>

      {/* Full-screen numbered-notation score (bottom-right keyboard removed; the score fills the whole screen) */}
      <AbsoluteFill
        style={{
          alignItems: "center",
          justifyContent: "center",
          padding: "96px 56px 44px",
        }}
      >
        <ScoreSheet
          columns={timeline.columns}
          chords={timeline.chords}
          beatsPerBar={timeline.beatsPerBar}
          nowBeat={nowBeat}
        />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
