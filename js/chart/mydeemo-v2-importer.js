import { recountChart, sortChart, validateInternalChart } from './chart-model.js';

function readPoint(point, where) {
  if (!point || typeof point !== 'object' || Array.isArray(point)) {
    throw new Error(`${where}: ノーツはオブジェクトで指定してください。`);
  }
  const time = point.time;
  const pos = point.pos;
  const size = point.size === undefined ? 1 : point.size;
  if (!Number.isFinite(time) || time < 0) throw new Error(`${where}: timeは0以上の秒数で指定してください。`);
  if (!Number.isFinite(pos) || pos < -2 || pos > 2) throw new Error(`${where}: posは-2〜2の数値で指定してください。`);
  if (!Number.isFinite(size) || size <= 0) throw new Error(`${where}: sizeは正の数値で指定してください。`);
  return { time, pos, size };
}

/** Import the compact, author-friendly MyDeemo Chart v2 format. */
export function importMyDeemoChartV2(source, fallbackMeta = {}) {
  if (source?.format !== 'mydeemo-chart' || source.version !== 2 || !Array.isArray(source.notes) || !Array.isArray(source.slides)) {
    throw new Error('MyDeemo Chart v2ではformat / version / notes / slidesが必要です。');
  }

  const notes = [];
  source.notes.forEach((raw, index) => {
    const where = `notes[${index}]`;
    const point = readPoint(raw, where);
    if (!['tap', 'specialTap'].includes(raw.type)) {
      throw new Error(`${where}: typeは"tap"または"specialTap"を指定してください。Slide点はslidesに記述します。`);
    }
    notes.push({
      id: `note-${String(index + 1).padStart(5, '0')}`,
      sourceId: null,
      ...point,
      type: raw.type,
      slideGroupId: null,
      positionWasMissing: false
    });
  });

  const slideGroups = [];
  source.slides.forEach((rawGroup, groupIndex) => {
    if (!Array.isArray(rawGroup) || rawGroup.length === 0) {
      throw new Error(`slides[${groupIndex}]: Slideグループは1点以上の配列にしてください。`);
    }
    const groupId = `slide-${String(groupIndex + 1).padStart(4, '0')}`;
    const noteIds = [];
    rawGroup.forEach((rawPoint, pointIndex) => {
      const point = readPoint(rawPoint, `slides[${groupIndex}][${pointIndex}]`);
      const id = `${groupId}-point-${String(pointIndex + 1).padStart(4, '0')}`;
      notes.push({
        id,
        sourceId: null,
        ...point,
        type: 'slide',
        slideGroupId: groupId,
        positionWasMissing: false
      });
      noteIds.push(id);
    });
    slideGroups.push({ id: groupId, sourceGroupIndex: groupIndex, noteIds });
  });

  const chart = {
    format: 'mydeemo-chart',
    version: 2,
    meta: {
      songId: fallbackMeta.songId ?? 'custom',
      songTitle: fallbackMeta.songTitle ?? '読み込んだ譜面',
      difficulty: fallbackMeta.difficulty ?? 'normal',
      songOffsetSec: Number.isFinite(fallbackMeta.songOffsetSec) ? fallbackMeta.songOffsetSec : 0,
      audioPath: fallbackMeta.audioPath ?? null,
      sourceFormat: 'mydeemo-chart-v2',
      sourceSpeed: null
    },
    notes,
    slideGroups,
    counts: { tap: 0, specialTap: 0, slide: 0, total: notes.length },
    diagnostics: {
      rawRecordCount: notes.length,
      missingPosCount: 0,
      outsidePlayAreaCount: 0,
      playableCandidateCount: notes.length,
      unclassifiedCount: 0,
      invalidRefs: [],
      duplicateRefs: [],
      linkedReferenceCount: slideGroups.reduce((sum, group) => sum + group.noteIds.length, 0),
      linkGroupCount: slideGroups.length
    },
    unclassified: []
  };

  sortChart(chart);
  const errors = validateInternalChart(chart);
  if (errors.length) throw new Error(`MyDeemo Chart v2に問題があります: ${errors.join(' / ')}`);
  recountChart(chart);
  return chart;
}
