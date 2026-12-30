import { DEFAULT_DISPLAY_TUNING, TUNING } from '../config.js';
import { judgementLineY, positionToX } from './renderer.js';

/**
 * Pointer handling for taps and continuous Slide contacts.
 * A Slide pointer is a contact, not a required start-to-end gesture: it can be
 * placed before a point reaches the judgement line and can join a group midway.
 */
export class InputController {
  constructor(canvas, engine) {
    this.canvas = canvas;
    this.engine = engine;
    this.active = new Map();
    this.maxPointers = 5;
    this.onDown = this.onDown.bind(this);
    this.onMove = this.onMove.bind(this);
    this.onUp = this.onUp.bind(this);
    this.onCancel = this.onCancel.bind(this);
    this.onLostCapture = this.onCancel.bind(this);
    this.onBlur = this.cancelAll.bind(this);
    canvas.addEventListener('pointerdown', this.onDown, { passive: false });
    canvas.addEventListener('pointermove', this.onMove, { passive: false });
    canvas.addEventListener('pointerup', this.onUp, { passive: false });
    canvas.addEventListener('pointercancel', this.onCancel, { passive: false });
    canvas.addEventListener('lostpointercapture', this.onLostCapture, { passive: false });
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.cancelAll(); });
  }

  destroy() {
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.canvas.removeEventListener('pointercancel', this.onCancel);
    this.canvas.removeEventListener('lostpointercapture', this.onLostCapture);
    window.removeEventListener('blur', this.onBlur);
    this.cancelAll();
  }

  toLogical(event) {
    const rect = this.canvas.getBoundingClientRect();
    const size = this.engine.getLogicalSize();
    return {
      x: (event.clientX - rect.left) / rect.width * size.width,
      y: (event.clientY - rect.top) / rect.height * size.height
    };
  }

  onDown(event) {
    if (!this.engine.isPlaying() || this.active.has(event.pointerId) || this.active.size >= this.maxPointers) return;
    event.preventDefault();
    const point = this.toLogical(event);
    const logicalSize = this.engine.getLogicalSize();
    if (point.x < 0 || point.x > logicalSize.width || point.y < 0 || point.y > logicalSize.height) return;
    try { this.canvas.setPointerCapture(event.pointerId); } catch {}

    const chartTime = this.engine.getChartTime();
    const tap = this.findTapTarget(point, chartTime);

    // Every pointer becomes a held contact until pointerup/cancel. A successful
    // Tap does not consume the contact: the same finger may continue into Slide
    // points, including points belonging to a different/unlinked Slide group.
    const contact = { kind: 'hold', ...point, tapStartNoteId: null };
    this.active.set(event.pointerId, contact);
    if (tap && this.engine.tryHit(tap.note, chartTime, point, 'tap')) {
      contact.tapStartNoteId = String(tap.note.id);
    }
    this.updateHeldContacts(chartTime);
  }

  findTapTarget(point, chartTime) {
    if (Math.abs(point.y - judgementLineY({ ...this.engine.settings, logicalHeight: this.engine.getLogicalSize().height })) > TUNING.tapHitVerticalRadiusPx) return null;
    const widthScale = this.engine.settings.fieldWidthScale ?? DEFAULT_DISPLAY_TUNING.fieldWidthScale;
    const candidates = [];
    for (const note of this.engine.chart.notes) {
      if (note.type === 'slide' || note.status !== 'pending') continue;
      const error = chartTime - note.time;
      if (error < -TUNING.normalFastSec || error > TUNING.normalLateSec) continue;
      const radius = Math.max(TUNING.tapHitRadiusPx, note.size * TUNING.noteBaseWidth * TUNING.noteHitWidthScale) * widthScale;
      const dx = Math.abs(point.x - positionToX(note.pos, widthScale));
      if (dx > radius) continue;
      const timeScore = Math.abs(error) / TUNING.normalFastSec;
      candidates.push({ note, score: timeScore * 0.55 + (dx / radius) * 0.45 });
    }
    candidates.sort((a, b) => a.score - b.score);
    return candidates[0] ?? null;
  }

  onMove(event) {
    if (!this.active.has(event.pointerId)) return;
    event.preventDefault();
    const active = this.active.get(event.pointerId);
    const point = this.toLogical(event);
    active.x = point.x;
    active.y = point.y;
    const logicalSize = this.engine.getLogicalSize();
    if (point.x < 0 || point.x > logicalSize.width || point.y < 0 || point.y > logicalSize.height) {
      this.active.delete(event.pointerId);
      return;
    }
    if (active.kind === 'hold') {
      this.updateHeldContacts();
    }
  }

  /** Called every game update so a stationary held finger can hit future points. */
  updateHeldContacts(chartTime = this.engine.getChartTime()) {
    if (!this.engine.isPlaying()) return;
    const lineY = judgementLineY({ ...this.engine.settings, logicalHeight: this.engine.getLogicalSize().height });
    const widthScale = this.engine.settings.fieldWidthScale ?? DEFAULT_DISPLAY_TUNING.fieldWidthScale;
    for (const active of this.active.values()) {
      if (active.kind !== 'hold') continue;
      if (Math.abs(active.y - lineY) > TUNING.slideContactVerticalRadiusPx) continue;

      const candidates = [];
      for (const note of this.engine.chart.notes) {
        if (note.type !== 'slide' || note.status !== 'pending') continue;
        const error = chartTime - note.time;
        // Every Slide point, including the first and last, uses the same timing window.
        if (error < -TUNING.normalFastSec || error > TUNING.normalLateSec) continue;
        const baseRadius = Math.max(TUNING.tapHitRadiusPx, note.size * TUNING.noteBaseWidth * TUNING.noteHitWidthScale);
        const radius = baseRadius * TUNING.slideContactWidthScale * widthScale;
        const dx = Math.abs(active.x - positionToX(note.pos, widthScale));
        if (dx > radius) continue;
        const timeScore = Math.abs(error) / Math.max(TUNING.normalFastSec, TUNING.normalLateSec);
        candidates.push({ note, score: timeScore * 0.55 + (dx / radius) * 0.45 });
      }
      candidates.sort((a, b) => a.score - b.score);
      const candidate = candidates[0];
      if (!candidate) continue;
      const hit = this.engine.tryHit(candidate.note, chartTime, { x: active.x, y: active.y }, 'slide');
      // Do not lock the held pointer to one Slide group. Adjacent Slide
      // sequences may be unlinked in the source chart but remain continuous
      // under one uninterrupted finger contact.
      if (hit) active.lastSlideNoteId = String(candidate.note.id);
    }
  }

  onUp(event) {
    if (this.active.has(event.pointerId)) {
      event.preventDefault();
      this.active.delete(event.pointerId);
    }
  }

  onCancel(event) {
    if (this.active.has(event.pointerId)) {
      event.preventDefault();
      this.active.delete(event.pointerId);
    }
  }

  cancelAll() { this.active.clear(); }
}
