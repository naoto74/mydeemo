import { DEFAULT_DISPLAY_TUNING, LOGICAL_WIDTH, REFERENCE_LOGICAL_HEIGHT, TUNING } from '../config.js';
import { clamp, lerp } from '../utils.js';

export function logicalHeightForOptions(options = {}) {
  const height = Number(options.logicalHeight ?? REFERENCE_LOGICAL_HEIGHT);
  return Number.isFinite(height) && height > 100 ? height : REFERENCE_LOGICAL_HEIGHT;
}

/**
 * Convert an actual landscape viewport into the game's reference coordinate
 * system. The logical width stays at 950 units; height follows the real aspect
 * ratio so the canvas can fill 20:9, 19.5:9 and other landscape displays without
 * cropping or stretching. REFERENCE_LOGICAL_HEIGHT is only the reference/fallback height.
 */
export function logicalSizeForViewport(viewportWidth, viewportHeight) {
  const width = Number(viewportWidth);
  const height = Number(viewportHeight);
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) {
    return { width: LOGICAL_WIDTH, height: REFERENCE_LOGICAL_HEIGHT };
  }
  const logicalHeight = LOGICAL_WIDTH * height / width;
  return {
    width: LOGICAL_WIDTH,
    height: Number.isFinite(logicalHeight) && logicalHeight > 100 ? logicalHeight : REFERENCE_LOGICAL_HEIGHT
  };
}

export function getCanvasLogicalSize(canvas) {
  const rect = canvas?.getBoundingClientRect?.();
  return logicalSizeForViewport(rect?.width, rect?.height);
}

/** Map client pointer coordinates into the exact logical canvas coordinates. */
export function clientToLogicalPoint(clientX, clientY, rect, logicalSize) {
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return { x: 0, y: 0 };
  return {
    x: (Number(clientX) - rect.left) / rect.width * logicalSize.width,
    y: (Number(clientY) - rect.top) / rect.height * logicalSize.height
  };
}

export function getCanvasBackingSize(logicalSize, mode = 'standard') {
  const width = mode === 'high' ? 2670 : LOGICAL_WIDTH;
  const scale = width / LOGICAL_WIDTH;
  return { width, height: Math.max(1, Math.round(logicalSize.height * scale)), scale };
}

export function judgementLineY(options = {}) {
  const logicalHeight = logicalHeightForOptions(options);
  const ratio = logicalHeight / REFERENCE_LOGICAL_HEIGHT;
  const base = logicalHeight * (1 - TUNING.judgementLineFromBottomByHeight);
  const offset = clamp(Number(options.judgementLineOffsetPx ?? 0) || 0, 0, TUNING.judgementLineOffsetMax) * ratio;
  return Math.min(logicalHeight - 12 * ratio, base + offset);
}

export function getVanishingPointY(options = {}) {
  // Display-tuning values are specified in 950x427 reference units, then
  // scaled with the live logical height so the vanishing point keeps the same
  // normalized vertical placement on different device aspect ratios.
  const verticalScale = logicalHeightForOptions(options) / REFERENCE_LOGICAL_HEIGHT;
  const value = Number(options.vanishingPointY ?? DEFAULT_DISPLAY_TUNING.vanishingPointY);
  const base = Number.isFinite(value) ? value : DEFAULT_DISPLAY_TUNING.vanishingPointY;
  return clamp(base * verticalScale, TUNING.vanishingPointYMin * verticalScale, TUNING.vanishingPointYMax * verticalScale);
}


/** The exact hit-line X mapping shared by lanes, notes and pointer judgement. */
export function positionToX(pos, fieldWidthScale = 1) {
  const widthScale = clamp(Number(fieldWidthScale) || 1, 0.55, 1);
  const rawX = lerp(
    TUNING.fieldBottomLeft,
    TUNING.fieldBottomRight,
    (clamp(Number(pos) || 0, -2, 2) + 2) / 4
  );
  return LOGICAL_WIDTH / 2 + (rawX - LOGICAL_WIDTH / 2) * widthScale;
}

export function noteSpeedToTravelTime(speedMultiplier = 1) {
  const speed = clamp(Number(speedMultiplier) || 1, TUNING.noteSpeedMin, TUNING.noteSpeedMax);
  return TUNING.noteTravelTimeSec / speed;
}

export function getProjectionBlend(depth, projectionMode = DEFAULT_DISPLAY_TUNING.projectionMode, options = {}) {
  const d = clamp(Number(depth) || 0, 0, 1);
  if (d <= 0) return 0;
  if (d >= 1) return 1;
  if (projectionMode === 'linear') return d;

  const strengthValue = Number(options.projectionStrength ?? DEFAULT_DISPLAY_TUNING.projectionStrength);
  const strength = clamp(Number.isFinite(strengthValue) ? strengthValue : TUNING.projectionExponent,
    TUNING.projectionStrengthMin, TUNING.projectionStrengthMax);

  if (projectionMode === 'power') return Math.pow(d, strength);
  if (projectionMode === 'exponential') {
    return Math.expm1(strength * d) / Math.expm1(strength);
  }
  if (projectionMode === 'camera') {
    // Perspective camera model: camera distance decreases linearly with time,
    // then screen displacement is proportional to reciprocal distance.
    const nearValue = Number(options.cameraNearRatio ?? DEFAULT_DISPLAY_TUNING.cameraNearRatio);
    const nearRatio = clamp(Number.isFinite(nearValue) ? nearValue : DEFAULT_DISPLAY_TUNING.cameraNearRatio,
      TUNING.cameraNearRatioMin, TUNING.cameraNearRatioMax);
    const cameraDistance = 1 - d * (1 - nearRatio);
    const projected = 1 / cameraDistance;
    return clamp((projected - 1) / (1 / nearRatio - 1), 0, 1);
  }
  return Math.pow(d, strength);
}

/**
 * The lane, note and judgement calculations share one projection:
 *   q = getProjectionBlend(depth, mode, tuning)
 *   x = vanishingX + (hitLineX(pos) - vanishingX) * q
 *   y = vanishingY + (judgementLineY - vanishingY) * q
 * The lane renderer uses this same function for every guide position. Therefore
 * the note lies exactly on its lane at every rendered depth and reaches its
 * pos coordinate on the judgement line.
 */
export function projectNote(note, chartTime, travelTime = TUNING.noteTravelTimeSec, options = {}) {
  const safeTravelTime = Math.max(0.001, Number(travelTime) || TUNING.noteTravelTimeSec);
  const delta = note.time - chartTime;
  const progress = 1 - delta / safeTravelTime;
  const depth = clamp(progress, 0, 1);
  const projectionDepth = getProjectionBlend(depth, options.projectionMode ?? DEFAULT_DISPLAY_TUNING.projectionMode, options);
  const widthValue = Number(options.fieldWidthScale ?? DEFAULT_DISPLAY_TUNING.fieldWidthScale);
  const fieldWidthScale = clamp(Number.isFinite(widthValue) ? widthValue : DEFAULT_DISPLAY_TUNING.fieldWidthScale, 0.55, 1);
  const vanishingY = getVanishingPointY(options);
  const lineY = judgementLineY(options);
  const x = lerp(LOGICAL_WIDTH / 2, positionToX(note.pos, fieldWidthScale), projectionDepth);
  const y = lerp(vanishingY, lineY, projectionDepth);
  const scale = 0.22 + 0.78 * projectionDepth;
  return {
    delta,
    progress,
    depth,
    perspectiveDepth: projectionDepth,
    projectionDepth,
    x,
    y,
    width: TUNING.noteBaseWidth * Math.max(0.35, note.size) * scale * fieldWidthScale,
    height: TUNING.noteBaseHeight * scale,
    scale
  };
}

function drawBackground(ctx, options = {}) {
  const w = LOGICAL_WIDTH, h = logicalHeightForOptions(options), lineY = judgementLineY(options);
  const centerX = LOGICAL_WIDTH / 2;
  const vanishingY = getVanishingPointY(options);
  const fieldWidthScale = clamp(Number(options.fieldWidthScale) || 1, 0.55, 1);
  const projectionMode = options.projectionMode ?? DEFAULT_DISPLAY_TUNING.projectionMode;
  const laneStyle = options.laneStyle ?? 'keyboard';
  const bottomLeft = positionToX(-2, fieldWidthScale);
  const bottomRight = positionToX(2, fieldWidthScale);

  ctx.fillStyle = '#090b11';
  ctx.fillRect(0, 0, w, h);

  const topInset = 20 * (h / REFERENCE_LOGICAL_HEIGHT);
  const haze = ctx.createLinearGradient(0, topInset, 0, h);
  haze.addColorStop(0, '#151c2a');
  haze.addColorStop(0.48, '#0d1420');
  haze.addColorStop(1, '#080a10');
  ctx.fillStyle = haze;
  ctx.fillRect(0, topInset, w, h - topInset);

  // The play surface narrows to the same vanishing point used by projectNote().
  ctx.beginPath();
  ctx.moveTo(centerX, vanishingY);
  ctx.lineTo(bottomRight, lineY);
  ctx.lineTo(bottomLeft, lineY);
  ctx.closePath();
  ctx.fillStyle = 'rgba(43,57,78,0.20)';
  ctx.fill();

  const vanishingGlow = ctx.createRadialGradient(centerX, vanishingY + 4, 3, centerX, vanishingY + 4, 280);
  vanishingGlow.addColorStop(0, 'rgba(152,180,221,0.14)');
  vanishingGlow.addColorStop(1, 'rgba(152,180,221,0)');
  ctx.fillStyle = vanishingGlow;
  ctx.fillRect(180, 0, 590, lineY);

  ctx.save();
  ctx.lineWidth = 1;
  // Lane style can be changed live for visual debugging.
  const divisions = laneStyle === 'outline' ? 2 : laneStyle === 'minimal' ? 10 : 26;
  for (let i = 0; i <= divisions; i += 1) {
    const t = i / divisions;
    const pos = -2 + 4 * t;
    const hitX = positionToX(pos, fieldWidthScale);
    const outer = i === 0 || i === divisions;
    const middle = Math.abs(pos) < 0.001;
    ctx.strokeStyle = outer
      ? 'rgba(161,179,207,0.25)'
      : middle
        ? 'rgba(161,179,207,0.12)'
        : `rgba(148,164,189,${laneStyle === 'outline' ? 0.04 : (i % 2 === 0 ? 0.115 : 0.052)})`;
    ctx.beginPath();
    ctx.moveTo(centerX, vanishingY);
    ctx.lineTo(hitX, lineY);
    ctx.stroke();
  }

  // Transverse guides use the same projection blend as the notes.
  for (const depth of [0.10, 0.20, 0.33, 0.48, 0.65, 0.82, 0.96]) {
    if (laneStyle === 'outline' && depth < 0.48) continue;
    const q = getProjectionBlend(depth, projectionMode, options);
    const y = lerp(vanishingY, lineY, q);
    const left = lerp(centerX, bottomLeft, q);
    const right = lerp(centerX, bottomRight, q);
    ctx.strokeStyle = `rgba(145,160,184,${0.025 + depth * 0.045})`;
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(145,166,199,0.25)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(centerX, vanishingY); ctx.lineTo(bottomLeft, lineY);
  ctx.moveTo(centerX, vanishingY); ctx.lineTo(bottomRight, lineY);
  ctx.stroke();

  const glow = ctx.createLinearGradient(0, lineY - 24, 0, lineY + 25);
  glow.addColorStop(0, 'rgba(140,174,218,0)');
  glow.addColorStop(0.5, 'rgba(164,193,230,0.19)');
  glow.addColorStop(1, 'rgba(140,174,218,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, lineY - 24, w, 49);
}

function drawSlidePaths(ctx, chart, chartTime, travelTime, projectionOptions) {
  const byId = new Map(chart.notes.map(note => [String(note.id), note]));
  for (const group of chart.slideGroups ?? []) {
    const points = group.noteIds
      .map(id => byId.get(String(id)))
      .filter(Boolean)
      .map(note => ({ note, p: projectNote(note, chartTime, travelTime, projectionOptions) }));
    if (points.length < 2) continue;
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(236,184,92,0.30)'; ctx.lineWidth = 2.2;
    ctx.beginPath();
    let started = false;
    for (const item of points) {
      if (item.p.delta > travelTime + 0.3 || item.p.delta < -0.3) continue;
      if (!started) { ctx.moveTo(item.p.x, item.p.y); started = true; }
      else ctx.lineTo(item.p.x, item.p.y);
    }
    if (started) ctx.stroke();
    ctx.restore();
  }
}

function notePalette(type) {
  if (type === 'slide') return { fill: '#b98136', stroke: '#f1c77d', glow: 'rgba(241,190,106,.32)' };
  if (type === 'specialTap') return { fill: '#d9e0e8', stroke: '#ffffff', glow: 'rgba(229,240,255,.32)' };
  return { fill: '#7d8999', stroke: '#c2cfdd', glow: 'rgba(164,184,210,.23)' };
}

function drawNote(ctx, note, projection) {
  const palette = notePalette(note.type);
  const w = projection.width;
  const h = projection.height;
  const x = projection.x, y = projection.y;
  ctx.save();
  ctx.globalAlpha = clamp(0.52 + projection.progress * 0.48, 0.28, 1);
  ctx.shadowColor = palette.glow;
  ctx.shadowBlur = 7 + projection.scale * 8;
  ctx.beginPath();
  const radius = Math.min(6, h * 0.42);
  ctx.roundRect(x - w / 2, y - h / 2, w, h, radius);
  ctx.fillStyle = palette.fill; ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = Math.max(1, projection.scale * 1.5);
  ctx.strokeStyle = palette.stroke; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.27)';
  ctx.fillRect(x - w * 0.32, y - h * 0.12, w * 0.64, Math.max(1, h * 0.15));
  if (note.type === 'slide') {
    ctx.strokeStyle = 'rgba(255,239,208,.72)'; ctx.lineWidth = Math.max(1, projection.scale);
    ctx.beginPath(); ctx.moveTo(x - w * .36, y); ctx.lineTo(x + w * .36, y); ctx.stroke();
  }
  ctx.restore();
}

function drawJudgementEffects(ctx, effects = [], now = performance.now(), options = {}) {
  const lineY = judgementLineY(options);
  for (const effect of effects) {
    const ageMs = now - effect.at;
    const duration = TUNING.judgementEffectDurationMs;
    if (ageMs < 0 || ageMs > duration) continue;
    const t = ageMs / duration;
    const fade = 1 - t;
    const isMiss = effect.judgement === 'Miss';
    const x = effect.x;
    const y = Number.isFinite(effect.y) ? effect.y : lineY;
    const width = Math.max(30, effect.width || TUNING.noteBaseWidth);

    ctx.save();
    ctx.globalCompositeOperation = isMiss ? 'source-over' : 'lighter';

    // A brief white afterimage at the captured judgement position.
    if (!isMiss) {
      const whiteFade = Math.max(0, 1 - ageMs / 230);
      const bar = ctx.createLinearGradient(0, y - 14, 0, y + 14);
      bar.addColorStop(0, 'rgba(255,255,255,0)');
      bar.addColorStop(0.5, `rgba(255,255,255,${0.62 * whiteFade})`);
      bar.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = bar;
      ctx.fillRect(x - width * 0.58, y - 14, width * 1.16, 28);

      const halo = ctx.createRadialGradient(x, y, 2, x, y, width * (0.85 + t * 1.2));
      halo.addColorStop(0, `rgba(255,239,190,${0.28 * fade})`);
      halo.addColorStop(0.45, `rgba(255,199,92,${0.14 * fade})`);
      halo.addColorStop(1, 'rgba(255,180,60,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(x - width * 2, y - 65, width * 4, 100);
    }

    // Expanding ripples and a moving golden arc provide a readable judgement trace.
    const ringRadius = 12 + t * (isMiss ? 54 : 86);
    ctx.globalAlpha = fade;
    ctx.lineWidth = isMiss ? 2 : 2.5;
    ctx.strokeStyle = isMiss ? 'rgba(238,112,112,.9)' : 'rgba(255,211,118,.95)';
    ctx.beginPath();
    ctx.ellipse(x, y, ringRadius * 1.28, ringRadius * 0.42, 0, 0, Math.PI * 2);
    ctx.stroke();
    if (!isMiss) {
      ctx.strokeStyle = `rgba(255,239,190,${0.7 * fade})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(x, y - 2, ringRadius * 0.82, ringRadius * 0.25, -0.12 + t * 0.24, Math.PI * 0.12 + t, Math.PI * 1.72 + t);
      ctx.stroke();

      // Small light streaks rise from the judgement point like a short-lived afterimage.
      for (let i = 0; i < 7; i += 1) {
        const phase = (i / 7) * Math.PI * 2;
        const travel = t * (22 + (i % 3) * 9);
        const px = x + Math.cos(phase + t * 2.2) * (width * (0.25 + t * 0.55));
        const py = y - 8 - travel - Math.sin(phase) * (4 + t * 8);
        ctx.fillStyle = `rgba(255,218,137,${0.82 * fade})`;
        ctx.beginPath(); ctx.arc(px, py, Math.max(0.7, 2.2 * fade), 0, Math.PI * 2); ctx.fill();
      }
    }

    if (isMiss && ageMs < 480) {
      ctx.globalAlpha = 1 - ageMs / 480;
      ctx.fillStyle = '#ef9292';
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('MISS', x, y - 27 - t * 7);
    }
    ctx.restore();
  }
}

export function drawGameFrame(ctx, chart, chartTime, options = {}) {
  const travelTime = options.travelTime ?? TUNING.noteTravelTimeSec;
  const projectionOptions = {
    logicalHeight: logicalHeightForOptions(options),
    projectionMode: options.projectionMode ?? DEFAULT_DISPLAY_TUNING.projectionMode,
    fieldWidthScale: options.fieldWidthScale ?? DEFAULT_DISPLAY_TUNING.fieldWidthScale,
    vanishingPointY: options.vanishingPointY ?? DEFAULT_DISPLAY_TUNING.vanishingPointY,
    judgementLineOffsetPx: options.judgementLineOffsetPx ?? DEFAULT_DISPLAY_TUNING.judgementLineOffsetPx,
    projectionStrength: options.projectionStrength ?? DEFAULT_DISPLAY_TUNING.projectionStrength,
    cameraNearRatio: options.cameraNearRatio ?? DEFAULT_DISPLAY_TUNING.cameraNearRatio
  };
  drawBackground(ctx, { ...projectionOptions, laneStyle: options.laneStyle ?? 'keyboard' });
  drawSlidePaths(ctx, chart, chartTime, travelTime, projectionOptions);

  // Draw far/older notes first so nearer notes remain visually in front.
  const visible = chart.notes
    .filter(note => !note.status || note.status === 'pending')
    .map(note => ({ note, p: projectNote(note, chartTime, travelTime, projectionOptions) }))
    .filter(({ p }) => p.delta <= travelTime + 0.12 && p.delta >= -0.28)
    .sort((a, b) => b.note.time - a.note.time);
  for (const item of visible) drawNote(ctx, item.note, item.p);

  const lineY = judgementLineY(projectionOptions);
  ctx.save();
  ctx.strokeStyle = 'rgba(220,230,244,0.78)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(18, lineY); ctx.lineTo(LOGICAL_WIDTH - 18, lineY); ctx.stroke();
  ctx.strokeStyle = 'rgba(160,182,213,0.16)'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(18, lineY + 4); ctx.lineTo(LOGICAL_WIDTH - 18, lineY + 4); ctx.stroke();
  ctx.restore();

  drawJudgementEffects(ctx, options.effects ?? [], performance.now(), projectionOptions);
}

export function prepareCanvas(canvas, mode = 'standard', logicalHeight = null) {
  const measured = getCanvasLogicalSize(canvas);
  const heightLogical = Number.isFinite(Number(logicalHeight)) && Number(logicalHeight) > 100
    ? Number(logicalHeight) : measured.height;
  const backing = getCanvasBackingSize({ width: LOGICAL_WIDTH, height: heightLogical }, mode);
  const { width, height, scale } = backing;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d', { alpha: false });
  // Uniform coordinate scaling: the logical height follows the device aspect
  // ratio while logical width remains stable, avoiding vertical clipping and
  // keeping note proportions identical on different landscape displays.
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  return ctx;
}
