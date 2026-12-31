export const APP_VERSION = '1.3.0';
export const SW_PROTOCOL_VERSION = '1';
export const PRIVATE_DATA_REPO = Object.freeze({ owner: 'naoto74', repo: 'mydeemo_data', branch: 'main' });
// Canonical horizontal coordinate space; it is scaled uniformly to the live viewport.
export const LOGICAL_WIDTH = 950;
// Reference/fallback height for the original 20:9 layout, not a fixed game height.
export const REFERENCE_LOGICAL_HEIGHT = 427;

// MyDeemo tuning values. These are implementation defaults, not asserted Deemo internals.
export const TUNING = Object.freeze({
  noteTravelTimeSec: 3.0,
  introDurationSec: 5.0,
  noteSpeedMin: 1,
  noteSpeedMax: 10,
  projectionExponent: 2.2,
  projectionStrengthMin: 1.0,
  projectionStrengthMax: 4.0,
  cameraNearRatioMin: 0.08,
  cameraNearRatioMax: 0.65,
  vanishingPointYMin: -220,
  vanishingPointYMax: 140,
  judgementLineOffsetMax: 90,
  topY: 66,
  judgementLineFromBottomByHeight: 1 / 10,
  fieldBottomLeft: 20,
  fieldBottomRight: 930,
  noteBaseWidth: 96, // v0.6: display width doubled
  noteBaseHeight: 15,
  noteHitWidthScale: 0.72,
  tapHitRadiusPx: 66, // v0.6: horizontal hit radius doubled
  tapHitVerticalRadiusPx: 82,
  slideContactWidthScale: 1.65,
  slideContactVerticalRadiusPx: 42,
  charmingFastSec: 0.055,
  charmingLateSec: 0.045,
  normalFastSec: 0.155,
  normalLateSec: 0.115,
  renderMissAfterLateSec: 0.115,
  accuracyNormalWeight: 0.5,
  judgementEffectDurationMs: 920,
  fpsDefault: 'device',
  fpsOptions: ['device', 60, 90, 120]
});

export const STORAGE_KEYS = Object.freeze({
  settings: 'mydeemo:settings:v2',
  progress: 'mydeemo:progress:v1',
  lastSelection: 'mydeemo:last-selection:v1'
});

export const DEFAULT_SETTINGS = Object.freeze({
  globalOffsetSec: 0,
  bgmVolume: 0.8,
  fpsCap: 'device',
  renderMode: 'standard',
  noteSpeedMultiplier: 1
});

// Temporary visual diagnostics. These are deliberately not persisted to localStorage.
export const DEFAULT_DISPLAY_TUNING = Object.freeze({
  fieldWidthScale: 0.75,
  laneStyle: 'keyboard',
  projectionMode: 'camera',
  vanishingPointY: -20,
  judgementLineOffsetPx: 0,
  projectionStrength: 2.2,
  cameraNearRatio: 0.18
});
