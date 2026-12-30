/**
 * Imports the observed Deemo JSON subset used by MyDeemo.
 * Only play-area notes (-2 <= pos <= 2) enter the returned model.
 * Hidden/out-of-area records are deliberately not copied into the model.
 */
export function importDeemoChart(source, meta = {}) {
  if (!source || typeof source !== 'object' || !Array.isArray(source.notes)) {
    throw new Error('譜面JSONに notes 配列がありません。');
  }
  const rawNotes = source.notes;
  const noteById = new Map();
  const duplicateIds = [];
  for (const raw of rawNotes) {
    if (raw?.$id == null) continue;
    const id = String(raw.$id);
    if (noteById.has(id)) duplicateIds.push(id);
    else noteById.set(id, raw);
  }
  if (duplicateIds.length) throw new Error(`重複した $id があります: ${duplicateIds.slice(0, 8).join(', ')}`);

  const linkGroups = Array.isArray(source.links) ? source.links : [];
  const linkedIds = new Set();
  const slideGroups = [];
  const invalidRefs = [];
  const duplicateRefs = [];
  const seenRefs = new Set();

  for (let groupIndex = 0; groupIndex < linkGroups.length; groupIndex += 1) {
    const rawGroup = linkGroups[groupIndex];
    const refs = Array.isArray(rawGroup?.notes) ? rawGroup.notes : [];
    const playableIds = [];
    for (const ref of refs) {
      if (ref?.$ref == null) continue;
      const id = String(ref.$ref);
      if (!noteById.has(id)) invalidRefs.push({ groupIndex, id });
      if (seenRefs.has(id)) duplicateRefs.push(id);
      seenRefs.add(id);
      linkedIds.add(id);
      const rawNote = noteById.get(id);
      if (!rawNote) continue;
      const pos = Object.prototype.hasOwnProperty.call(rawNote, 'pos') ? rawNote.pos : 0;
      if (typeof pos === 'number' && Number.isFinite(pos) && pos >= -2 && pos <= 2) {
        playableIds.push(id);
      }
    }
    if (playableIds.length) {
      slideGroups.push({ id: `slide-${groupIndex + 1}`, sourceGroupIndex: groupIndex, noteIds: playableIds });
    }
  }

  const slideGroupByNoteId = new Map();
  for (const group of slideGroups) {
    for (const id of group.noteIds) slideGroupByNoteId.set(id, group.id);
  }

  const notes = [];
  const unclassified = [];
  const diagnostics = {
    rawRecordCount: rawNotes.length,
    missingPosCount: 0,
    outsidePlayAreaCount: 0,
    playableCandidateCount: 0,
    unclassifiedCount: 0,
    invalidRefs,
    duplicateRefs,
    linkedReferenceCount: seenRefs.size,
    linkGroupCount: linkGroups.length
  };

  for (const raw of rawNotes) {
    const hasPos = Object.prototype.hasOwnProperty.call(raw, 'pos');
    const pos = hasPos ? raw.pos : 0;
    if (!hasPos) diagnostics.missingPosCount += 1;
    if (typeof pos !== 'number' || !Number.isFinite(pos)) continue;
    if (pos < -2 || pos > 2) { diagnostics.outsidePlayAreaCount += 1; continue; }
    diagnostics.playableCandidateCount += 1;

    const id = raw?.$id == null ? `record-${notes.length + 1}` : String(raw.$id);
    let type;
    if (linkedIds.has(id)) type = 'slide';
    else if (!Object.prototype.hasOwnProperty.call(raw, 'sounds')) type = 'specialTap';
    else if (Array.isArray(raw.sounds) && raw.sounds.length > 0) type = 'tap';
    else {
      unclassified.push({ id, reason: raw.sounds === null ? 'sounds:null' : Array.isArray(raw.sounds) ? 'sounds:empty' : `sounds:${typeof raw.sounds}` });
      continue;
    }
    if (!Number.isFinite(raw._time)) {
      unclassified.push({ id, reason: '_time:missing-or-invalid' });
      continue;
    }
    const groupId = type === 'slide' ? (slideGroupByNoteId.get(id) ?? null) : null;
    notes.push({
      id,
      sourceId: raw?.$id == null ? null : String(raw.$id),
      time: raw._time,
      pos,
      size: Number.isFinite(raw.size) ? raw.size : 1,
      type,
      slideGroupId: groupId,
      positionWasMissing: !hasPos
    });
  }
  diagnostics.unclassifiedCount = unclassified.length;
  notes.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id, undefined, { numeric: true }));

  const counts = { tap: 0, specialTap: 0, slide: 0, total: notes.length };
  for (const note of notes) counts[note.type] += 1;
  const playableIds = new Set(notes.map(note => note.id));
  for (const group of slideGroups) group.noteIds = group.noteIds.filter(id => playableIds.has(id));
  const cleanGroups = slideGroups.filter(group => group.noteIds.length > 0);

  return {
    format: 'mydeemo-chart',
    version: 1,
    meta: {
      songId: meta.songId ?? 'custom',
      songTitle: meta.songTitle ?? '読み込んだ譜面',
      difficulty: meta.difficulty ?? 'normal',
      songOffsetSec: Number.isFinite(meta.songOffsetSec) ? meta.songOffsetSec : 0,
      audioPath: meta.audioPath ?? null,
      sourceFormat: 'deemo-json',
      sourceSpeed: Number.isFinite(source.speed) ? source.speed : null
    },
    notes,
    slideGroups: cleanGroups,
    counts,
    diagnostics,
    unclassified
  };
}
