/**
 * Device-local song record handling.
 * Accuracy is the primary rating. A first-ever result is a record; later results
 * must strictly exceed the previous best accuracy to display NEW RECORD.
 * Best combo is retained independently for informational use.
 */
export function evaluateBestRecord(previous, result) {
  const savedAccuracy = Number(previous?.bestAccuracy ?? previous?.accuracy);
  const savedCombo = Number(previous?.bestCombo ?? previous?.maxCombo);
  const hasPrevious = Number.isFinite(savedAccuracy);
  const accuracy = Number(result?.accuracy) || 0;
  const combo = Math.max(0, Number(result?.maxCombo) || 0);
  return {
    isNewRecord: !hasPrevious || accuracy > savedAccuracy + 1e-9,
    bestAccuracy: hasPrevious ? Math.max(savedAccuracy, accuracy) : accuracy,
    bestCombo: Number.isFinite(savedCombo) ? Math.max(savedCombo, combo) : combo
  };
}

export function getResultStatusLabel(result) {
  if (result?.allCharming) return 'All Charming';
  if (result?.fullCombo) return 'Full Combo';
  return 'No Full Combo';
}

export function getAchievementBadge(result) {
  if (result?.allCharming) return 'all-charming';
  if (result?.fullCombo) return 'full-combo';
  return null;
}
