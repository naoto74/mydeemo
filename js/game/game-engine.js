import { DEFAULT_DISPLAY_TUNING, TUNING } from '../config.js';
import { clamp } from '../utils.js';
import { getChartTime } from './audio-clock.js';
import { drawGameFrame, getCanvasLogicalSize, noteSpeedToTravelTime, positionToX, prepareCanvas } from './renderer.js';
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

  addEffect(note, judgement) {
    if (!note) return;
    this.effects.push({
      at: performance.now(),
      x: positionToX(note.pos, this.settings.fieldWidthScale ?? DEFAULT_DISPLAY_TUNING.fieldWidthScale),
      width: TUNING.noteBaseWidth * Math.max(0.35, Number(note.size) || 1) * (this.settings.fieldWidthScale ?? DEFAULT_DISPLAY_TUNING.fieldWidthScale),
      judgement
    });
    // Keep a defensive cap in case a low-end device accumulates effects while backgrounded.
    if (this.effects.length > 80) this.effects.splice(0, this.effects.length - 80);
  }

  tryHit(note, chartTime, point, zone = 'tap') {
    if (!this.isPlaying() || !note || note.status !== 'pending') return false;
    const error = chartTime - note.time;
    // Slide points now use the same timing judgement as every other note.
    // Their continuous-contact behaviour is handled by InputController, not by a
    // wider endpoint/path timing exception.
    if (error < -TUNING.normalFastSec || error > TUNING.normalLateSec) return false;
    const result = this.judgement.judge(note, chartTime);
    if (!result) return false;
    this.addEffect(note, result.judgement);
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
        expired.forEach(note => this.addEffect(note, 'Miss'));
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
