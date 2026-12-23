// Daily Hack ("who got hacked today") data, from the Python radar pipeline.
// daily-hack.json = the aggregate summary; data/radar.json = the raw items.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface DHSummary {
  date: string; new: number; week: number; from: string; to: string;
  latam: number; latam_countries: [string, number][]; peru: string[];
  us: number; groups: number; top_groups: [string, number][];
  top_sectors: [string, number][]; gov: number; sources: string[];
}

function root(file: string): string {
  return join(process.cwd(), '..', file);
}

let _sum: DHSummary | null = null;
export function loadSummary(): DHSummary {
  if (!_sum) _sum = JSON.parse(readFileSync(root('daily-hack.json'), 'utf-8'));
  return _sum!;
}

// Trimmed row layout shared with the public radar dashboard client:
// [victim, group, sector, country, status, type, day, sourceUrl].
export type RadarRow = [string, string, string, string, string, string, string, string];

export function loadAllRadar(): RadarRow[] {
  const all = JSON.parse(readFileSync(root('data/radar.json'), 'utf-8')).items as any[];
  return all
    .filter((it) => it.victim)
    .map((it): RadarRow => [
      String(it.victim || '').trim(),
      String(it.group || '').trim(),
      String(it.sector || '').trim(),
      String(it.country || '').trim(),
      String(it.status || '').trim(),
      String(it.type || '').trim(),
      String(it.day || '').trim(),
      /^https?:\/\//i.test(it.sourceUrl || '') ? it.sourceUrl : '',
    ]);
}
