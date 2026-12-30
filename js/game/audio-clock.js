/** Audio is the sole gameplay clock. Animation frames never accumulate music time. */
export function getChartTime(audio, songOffsetSec = 0, globalOffsetSec = 0) {
  const audioTime = Number.isFinite(audio?.currentTime) ? audio.currentTime : 0;
  return audioTime - songOffsetSec - globalOffsetSec;
}

/** During the 5-second READY sequence, the preview clock runs from -duration to 0. */
export function getIntroChartTime(elapsedSec, introDurationSec = 5, songOffsetSec = 0, globalOffsetSec = 0) {
  const audioEquivalentTime = Math.max(-introDurationSec, Math.min(0, Number(elapsedSec) - introDurationSec));
  return audioEquivalentTime - songOffsetSec - globalOffsetSec;
}

export function getAudioTimeForChartTime(chartTime, songOffsetSec = 0, globalOffsetSec = 0) {
  return chartTime + songOffsetSec + globalOffsetSec;
}

export function seekToChartTime(audio, chartTime, songOffsetSec = 0, globalOffsetSec = 0) {
  const target = Math.max(0, getAudioTimeForChartTime(chartTime, songOffsetSec, globalOffsetSec));
  audio.currentTime = target;
  return target;
}
