import { DEFAULT_DISPLAY_TUNING, TUNING } from '../config.js';
import { clamp } from '../utils.js';
import { getChartTime } from './audio-clock.js';
import { drawGameFrame, getCanvasLogicalSize, judgementLineY, noteSpeedToTravelTime, positionToX, prepareCanvas } from './renderer.js';
import { JudgementSystem } from './judgement.js';

export class GameEngine {
  constructor(canvas, audio, settings = {}) {
    this.canvas = canvas;
    this.audio = audio;
    this.settings = settings;
    this.chart = null;
    this.judgement = null;
    this.noteById = new Map();
    this.songOffsetSec = 0;
    this.globalOffsetSec = Number(settings.globalOffsetSec) || 0;
    this.state = 'idle';
    this.logicalSize = getCanvasLogicalSize(canvas);
    this.effects = [];
    this.onStats = () => {};
    this.ctx = prepareCanvas(canvas, settings.renderMode ?? 'standard', this.logicalSize.height);
  }

  loadChart(chart, songOffsetSec = 0) {
    this.chart = chart;
    this.songOffsetSec = Number(songOffsetSec) || 0;
    this.judgement = new JudgementSystem(chart);
    this.noteById = new Map(chart.notes.map(note => [String(note.id), note]));
    this.state = 'ready';
    this.effects = [];
  }

  setSettings(settings = {}) {
    this.settings = { ...this.settings, ...settings };
    this.globalOffsetSec = Number(this.settings.globalOffsetSec) || 0;
    this.refreshCanvasMetrics(true);
  }

  refreshCanvasMetrics(force = false) {
    const next = getCanvasLogicalSize(this.canvas);
    const changed = force
      || Math.abs(next.width - this.logicalSize.width) > 0.5
      || Math.abs(next.height - this.logicalSize.height) > 0.5;
    if (changed) {
      this.logicalSize = next;
      this.ctx = prepareCanvas(this.canvas, this.settings.renderMode ?? 'standard', this.logicalSize.height);
    }
    return this.logicalSize;
  }

  getLogicalSize() { return this.refreshCanvasMetrics(); }

  setGlobalOffset(value) { this.globalOffsetSec = Number(value) || 0; }
  setState(state) { this.state = state; }
  isPlaying() { return this.state === 'playing' && this.chart && this.judgement; }
  getChartTime() { return getChartTime(this.audio, this.songOffsetSec, this.globalOffsetSec); }
  getTravelTime() { return noteSpeedToTravelTime(this.settings.noteSpeedMultiplier ?? 1); }
  getStats() { return this.judgement?.stats ?? null; }
  getResult() { return this.judgement?.getResult() ?? null; }

  addEffect(note, judgement, point = null, zone = 'tap') {
    if (!note) return;
    const widthScale = this.settings.fieldWidthScale ?? DEFAULT_DISPLAY_TUNING.fieldWidthScale;
    const lineY = judgementLineY({ ...this.settings, logicalHeight: this.getLogicalSize().height });
    // Tap feedback stays at the actual pointer height. Slide feedback is tied
    // to the judgement line because Slide contacts are evaluated on that line.
    const y = zone === 'slide'
      ? lineY
      : (Number.isFinite(point?.y) ? point.y : lineY);
    this.effects.push({
      at: performance.now(),
      x: positionToX(note.pos, widthScale),
      y,
      width: TUNING.noteBaseWidth * Math.max(0.35, Number(note.size) || 1) * widthScale,
      judgement
    });
    // Keep a defensive cap in case a low-end device accumulates effects while backgrounded.
    if (this.effects.length > 80) this.effects.splice(0, this.effects.length - 80);
  }

  tryHit(note, chartTime, point, zone = 'tap') {
    if (!this.isPlaying() || !note || note.status !== 'pending') return false;
    const error = chartTime - note.time;
    // A held Slide contact only needs to overlap the point's normal contact
    // window. Once contacted, it is scored as an exact-time Charming hit so a
    // continuously held finger is never downgraded to Normal by frame timing.
    if (error < -TUNING.normalFastSec || error > TUNING.normalLateSec) return false;
    const judgementTime = zone === 'slide' ? note.time : chartTime;
    const result = this.judgement.judge(note, judgementTime);
    if (!result) return false;
    this.addEffect(note, result.judgement, point, zone);
    this.onStats(this.judgement.stats, this.judgement.getAccuracy(), { ...result, note });
    return true;
  }

  update(chartTimeOverride = null) {
    this.refreshCanvasMetrics();
    if (!this.chart || !this.judgement) return;
    const time = Number.isFinite(chartTimeOverride) ? chartTimeOverride : this.getChartTime();
    if (this.state === 'playing') {
      const expired = this.judgement.markExpired(time);
      if (expired.length) {
        expired.forEach(note => this.addEffect(note, 'Miss', null, 'timeout'));
        const note = expired[expired.length - 1];
        this.onStats(this.judgement.stats, this.judgement.getAccuracy(), { judgement: 'Miss', note });
      }
    }
    const now = performance.now();
    this.effects = this.effects.filter(effect => now - effect.at <= TUNING.judgementEffectDurationMs);
    drawGameFrame(this.ctx, this.chart, time, {
      travelTime: this.getTravelTime(),
      effects: this.effects,
      fieldWidthScale: this.settings.fieldWidthScale ?? DEFAULT_DISPLAY_TUNING.fieldWidthScale,
      laneStyle: this.settings.laneStyle ?? DEFAULT_DISPLAY_TUNING.laneStyle,
      projectionMode: this.settings.projectionMode ?? DEFAULT_DISPLAY_TUNING.projectionMode,
      vanishingPointY: this.settings.vanishingPointY,
      judgementLineOffsetPx: this.settings.judgementLineOffsetPx,
      projectionStrength: this.settings.projectionStrength,
      cameraNearRatio: this.settings.cameraNearRatio,
      logicalHeight: this.logicalSize.height
    });
  }

  resetForRetry() {
    if (this.chart) this.judgement.reset(this.chart);
    this.noteById = new Map((this.chart?.notes ?? []).map(note => [String(note.id), note]));
    this.effects = [];
    this.state = 'ready';
    this.onStats(this.judgement?.stats, 0);
  }
}
