/** Return whether a frame should be drawn for the selected FPS policy.
 * 'device' imposes no additional cap and follows requestAnimationFrame cadence.
 */
export function shouldDrawFrame(now, lastDrawAt, fpsCap) {
  if (fpsCap === 'device') return true;
  const fps = Math.max(30, Math.min(120, Number(fpsCap) || 60));
  return now - lastDrawAt >= 1000 / fps;
}
