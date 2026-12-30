export function cloneChart(chart) {
  return structuredClone(chart);
}

export function recountChart(chart) {
  const counts = { tap: 0, specialTap: 0, slide: 0, total: chart.notes.length };
  for (const note of chart.notes) {
    if (note.type in counts && note.type !== 'total') counts[note.type] += 1;
  }
  chart.counts = counts;
  return counts;
}

export function sortChart(chart) {
  chart.notes.sort((a, b) => a.time - b.time || String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
  const byId = new Map(chart.notes.map(note => [String(note.id), note]));
  for (const group of chart.slideGroups) {
    group.noteIds = group.noteIds.filter(id => byId.has(String(id)));
    // Keep source link-reference order: it defines the Slide route.
    for (const id of group.noteIds) {
      const note = byId.get(String(id));
      note.type = 'slide';
      note.slideGroupId = group.id;
    }
  }
  recountChart(chart);
  return chart;
}

export function validateInternalChart(chart) {
  const errors = [];
  const ids = new Set();
  for (const note of chart.notes) {
    if (ids.has(String(note.id))) errors.push(`重複ID: ${note.id}`);
    ids.add(String(note.id));
    if (!Number.isFinite(note.time) || !Number.isFinite(note.pos) || !Number.isFinite(note.size)) errors.push(`数値が不正: ${note.id}`);
    if (!['tap', 'specialTap', 'slide'].includes(note.type)) errors.push(`種別が不正: ${note.id}`);
  }
  const groupedIds = new Set();
  const groupIds = new Set();
  for (const group of chart.slideGroups) {
    if (groupIds.has(String(group.id))) errors.push(`重複SlideグループID: ${group.id}`);
    groupIds.add(String(group.id));
    for (const id of group.noteIds) {
      if (!ids.has(String(id))) errors.push(`Slide参照先がありません: ${id}`);
      if (groupedIds.has(String(id))) errors.push(`Slideノーツの重複所属: ${id}`);
      groupedIds.add(String(id));
    }
  }
  for (const note of chart.notes) {
    if (note.type === 'slide' && !groupedIds.has(String(note.id))) errors.push(`Slideグループ未所属: ${note.id}`);
    if (note.type !== 'slide' && groupedIds.has(String(note.id))) errors.push(`Slide以外のノーツがグループに所属: ${note.id}`);
  }
  return errors;
}

function compactPoint(note) {
  const point = { time: note.time, pos: note.pos };
  // size=1 is the default in v2 and is omitted to keep authored charts compact.
  if (note.size !== 1) point.size = note.size;
  return point;
}

/** Export the canonical, compact MyDeemo Chart v2 format. */
export function toMyDeemoExport(chart) {
  const byId = new Map(chart.notes.map(note => [String(note.id), note]));
  return {
    format: 'mydeemo-chart',
    version: 2,
    notes: chart.notes
      .filter(note => note.type !== 'slide')
      .map(note => ({ ...compactPoint(note), type: note.type })),
    // A Slide is a sequence of independent scored points. Nesting the points
    // preserves route order without repeating IDs, type labels, or references.
    slides: chart.slideGroups
      .map(group => group.noteIds.map(id => byId.get(String(id))).filter(Boolean).map(compactPoint))
      .filter(group => group.length > 0)
  };
}
