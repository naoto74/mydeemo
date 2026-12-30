import { recountChart, sortChart, validateInternalChart } from './chart-model.js';

/** Load the versioned MyDeemo chart format emitted by the debugger. */
export function importMyDeemoChart(source, fallbackMeta = {}) {
  if (source?.format !== 'mydeemo-chart' || source.version !== 1 || !Array.isArray(source.notes)) {
    throw new Error('対応していないMyDeemo譜面形式です。');
  }
  const embedded = source.meta && typeof source.meta === 'object' ? source.meta : {};
  const meta = {
    songId: fallbackMeta.songId ?? embedded.songId ?? 'custom',
    songTitle: fallbackMeta.songTitle ?? embedded.songTitle ?? '読み込んだ譜面',
    difficulty: fallbackMeta.difficulty ?? embedded.difficulty ?? 'normal',
    songOffsetSec: Number.isFinite(fallbackMeta.songOffsetSec) ? fallbackMeta.songOffsetSec : (Number.isFinite(embedded.songOffsetSec) ? embedded.songOffsetSec : 0),
    audioPath: fallbackMeta.audioPath ?? embedded.audioPath ?? null,
    sourceFormat: 'mydeemo-chart',
    sourceSpeed: Number.isFinite(embedded.sourceSpeed) ? embedded.sourceSpeed : null
  };
  const notes = source.notes.map((note, index) => ({
    id: String(note.id ?? `mydeemo-${index + 1}`),
    sourceId: note.sourceId == null ? null : String(note.sourceId),
    time: Number(note.time),
    pos: Number(note.pos),
    size: Number.isFinite(Number(note.size)) ? Number(note.size) : 1,
    type: note.type,
    slideGroupId: note.slideGroupId == null ? null : String(note.slideGroupId),
    positionWasMissing: Boolean(note.positionWasMissing)
  }));
  const slideGroups = (Array.isArray(source.slideGroups) ? source.slideGroups : []).map((group, index) => ({
    id: String(group.id ?? `slide-${index + 1}`),
    sourceGroupIndex: null,
    noteIds: Array.isArray(group.noteIds) ? group.noteIds.map(String) : []
  })).filter(group => group.noteIds.length > 0);
  const chart = {
    format: 'mydeemo-chart',
    version: 1,
    meta,
    notes,
    slideGroups,
    counts: { tap: 0, specialTap: 0, slide: 0, total: notes.length },
    diagnostics: {
      rawRecordCount: notes.length,
      missingPosCount: notes.filter(note => note.positionWasMissing).length,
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
  if (errors.length) throw new Error(`MyDeemo譜面に問題があります: ${errors.join(' / ')}`);
  recountChart(chart);
  return chart;
}
