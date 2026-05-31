import React from "react";
import { Composition, staticFile } from "remotion";
import { SkyScore } from "./SkyScore";
import { parseScore } from "./parser/parseScore";
import type { Timeline } from "./parser/types";

const FPS = 30;
const WIDTH = 1280;
const HEIGHT = 720;
/** The score to render, as a path relative to public/. Change songs by editing this. */
const SONG = "songs/twinkle.txt";
/** Companion audio (the same-named .wav produced by `node scripts/synth.mjs <score>`). */
const AUDIO = SONG.replace(/\.txt$/, ".wav");

// Use type rather than interface: Remotion requires props assignable to Record<string, unknown>,
// which interfaces do not satisfy but a type literal does.
export type SkyScoreProps = {
  /** Injected by calculateMetadata; null initially */
  timeline: Timeline | null;
  /** Score static-asset path (relative to public/) */
  song: string;
  /** Companion audio path (relative to public/); empty string means no audio */
  audio: string;
};

/** Compute total video frames from the score's beat count and bpm. */
function durationFromTimeline(tl: Timeline, fps: number): number {
  const framesPerBeat = (60 / tl.bpm) * fps;
  return Math.max(1, Math.ceil(tl.totalBeats * framesPerBeat));
}

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="SkyScore"
      component={SkyScore}
      durationInFrames={300}
      fps={FPS}
      width={WIDTH}
      height={HEIGHT}
      defaultProps={{ timeline: null, song: SONG, audio: AUDIO } satisfies SkyScoreProps}
      calculateMetadata={async ({ props }) => {
        const res = await fetch(staticFile(props.song));
        const text = await res.text();
        const timeline = parseScore(text, FPS);
        return {
          durationInFrames: durationFromTimeline(timeline, FPS),
          props: { ...props, timeline },
        };
      }}
    />
  );
};
