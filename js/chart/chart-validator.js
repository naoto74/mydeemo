import { validateInternalChart } from './chart-model.js';

export function compareExpected(chart, expected) {
  const actual = chart.counts;
  const fields = ['tap', 'specialTap', 'slide', 'total'];
  const differences = fields
    .filter(key => Number(expected?.[key]) !== Number(actual?.[key]))
    .map(key => ({ key, expected: expected?.[key] ?? null, actual: actual?.[key] ?? null }));
  return { pass: differences.length === 0, differences };
}

export function validateImportedChart(chart) {
  return {
    errors: validateInternalChart(chart),
    warnings: [
      ...(chart.diagnostics.invalidRefs.length ? [`未解決リンク参照: ${chart.diagnostics.invalidRefs.length}件`] : []),
      ...(chart.diagnostics.duplicateRefs.length ? [`重複リンク参照: ${chart.diagnostics.duplicateRefs.length}件`] : []),
      ...(chart.unclassified.length ? [`未分類プレイ候補: ${chart.unclassified.length}件`] : [])
    ]
  };
}
