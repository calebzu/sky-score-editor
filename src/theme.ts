/** Visual tokens: colors and fonts. Components must not hardcode color values; always pull from here. */
export const theme = {
  colors: {
    bg0: "#0b1026",
    bg1: "#1b2358",
    text: "#eaf0ff",
    dim: "#5b6699",
    key: "#222a55",
    keyBorder: "#3a4480",
    active: "#ffd479",
    activeGlow: "rgba(255, 212, 121, 0.75)",
    current: "#9ecbff",
    nowBar: "rgba(158, 203, 255, 0.12)",

    // Step 9 palette: Sky's ethereal aesthetic
    night0: "#0e0826",
    night1: "#2d1b5a",
    night2: "#4a2d8a",
    mountainFar: "#0a0820",
    mountainNear: "#1a0e3a",
    star: "#e8d5ff",
    candle: "#ffb86c",
    candleGlow: "rgba(255, 184, 108, 0.45)",
  },
  fonts: {
    main: '"Segoe UI", "Microsoft YaHei", system-ui, sans-serif',
  },
} as const;
