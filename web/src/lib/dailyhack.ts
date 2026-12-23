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

// Most source URLs are RansomLook group pages derivable from the group name;
// the client reconstructs those, so we drop them from the wire payload.
const RANSOMLOOK_GROUP = 'https://www.ransomlook.io/group/';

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

// Compact columnar payload for the public dashboard client. Shrinks the wire
// JSON (~510KB -> ~230KB raw) by: a shared sorted dates table referenced by
// index; status/type as 0/1 (only two values each exist in the feed); and a
// url field that is 0 when the source is the row's own RansomLook group page
// (reconstructed client-side), the literal URL otherwise. The client decodes
// this back into RadarRow before rendering.
// url: 0 = reconstruct RansomLook group page; '' = no source; string = literal.
export type RadarPackedRow = [string, string, string, string, 0 | 1, 0 | 1, number, 0 | string];
export interface RadarPayload { d: string[]; r: RadarPackedRow[]; }

export function loadRadarPayload(): RadarPayload {
  const rows = loadAllRadar();
  const d = [...new Set(rows.map((r) => r[6]))].sort();
  const dayIndex = new Map(d.map((day, i) => [day, i]));
  const r = rows.map((row): RadarPackedRow => {
    const group = row[1];
    const url = row[7];
    return [
      row[0], group, row[2], row[3],
      /^verif|^confirm/i.test(row[4]) ? 1 : 0,
      row[5] === 'ransomware' ? 0 : 1,
      dayIndex.get(row[6]) ?? 0,
      url && url === RANSOMLOOK_GROUP + encodeURIComponent(group) ? 0 : url,
    ];
  });
  return { d, r };
}
