import { TUNING } from '../config.js';

export function classifyTiming(errorSec, tuning = TUNING) {
  if (errorSec >= -tuning.charmingFastSec && errorSec <= tuning.charmingLateSec) return 'Charming';
  if (errorSec >= -tuning.normalFastSec && errorSec <= tuning.normalLateSec) return 'Normal';
  return 'Miss';
}

export class JudgementSystem {
  constructor(chart) { this.reset(chart); }

  reset(chart) {
    this.chart = chart;
    for (const note of chart.notes) note.status = 'pending';
    this.stats = { charming: 0, normal: 0, miss: 0, combo: 0, maxCombo: 0, judged: 0 };
  }

  judge(note, chartTime) {
    if (!note || note.status !== 'pending') return null;
    const timingError = chartTime - note.time;
    let error = timingError;
    let result;
    if (note.type === 'slide') {
      // Slide is a contact judgement: contact within the allowed contact window
      // is represented as an exact-time Charming; an expired/uncontacted point
      // is Miss. This invariant prevents Normal Slide results at the source.
      const contactedInWindow = timingError >= -TUNING.normalFastSec && timingError <= TUNING.normalLateSec;
      result = contactedInWindow ? 'Charming' : 'Miss';
      error = contactedInWindow ? 0 : timingError;
    } else {
      result = classifyTiming(timingError);
    }
    note.status = result;
    note.judgement = result;
    note.errorSec = error;
    this.stats.judged += 1;
    if (result === 'Charming') {
      this.stats.charming += 1;
      this.stats.combo += 1;
    } else if (result === 'Normal') {
      this.stats.normal += 1;
      this.stats.combo += 1;
    } else {
      this.stats.miss += 1;
      this.stats.combo = 0;
    }
    this.stats.maxCombo = Math.max(this.stats.maxCombo, this.stats.combo);
    return { judgement: result, errorSec: error };
  }

  markExpired(chartTime) {
    const expired = [];
    for (const note of this.chart.notes) {
      if (note.status !== 'pending') continue;
      if (chartTime > note.time + TUNING.normalLateSec) {
        const result = this.judge(note, chartTime);
        if (result) expired.push(note);
      }
    }
    return expired;
  }

  /** Marks every remaining note as Miss when the player interrupts a song. */
  markPendingAsMisses() {
    const missed = [];
    for (const note of this.chart.notes) {
      if (note.status !== 'pending') continue;
      note.status = 'Miss';
      note.judgement = 'Miss';
      note.errorSec = null;
      this.stats.judged += 1;
      this.stats.miss += 1;
      this.stats.combo = 0;
      missed.push(note);
    }
    return missed;
  }

  getAccuracy() {
    const total = this.chart.notes.length;
    if (!total) return 0;
    return (this.stats.charming + this.stats.normal * TUNING.accuracyNormalWeight) / total * 100;
  }

  getResult() {
    const total = this.chart.notes.length;
    const { charming, normal, miss, maxCombo } = this.stats;
    return {
      total, charming, normal, miss, maxCombo,
      accuracy: this.getAccuracy(),
      fullCombo: miss === 0 && charming + normal === total,
      allCharming: charming === total && normal === 0 && miss === 0
    };
  }
}
