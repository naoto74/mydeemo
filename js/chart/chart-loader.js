import { importDeemoChart } from './deemo-importer.js';
import { importMyDeemoChart } from './mydeemo-importer.js';
import { importMyDeemoChartV2 } from './mydeemo-v2-importer.js';

export function loadChartData(source, meta = {}) {
  if (source?.format === 'mydeemo-chart') {
    if (source.version === 2) return importMyDeemoChartV2(source, meta);
    if (source.version === 1) return importMyDeemoChart(source, meta);
    throw new Error(`未対応のMyDeemo譜面バージョンです: ${source.version}`);
  }
  return importDeemoChart(source, meta);
}
