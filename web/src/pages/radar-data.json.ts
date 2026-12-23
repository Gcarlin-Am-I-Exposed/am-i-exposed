// Trimmed radar dataset for the public dashboard, emitted as a static file at
// build time (/radar-data.json). The dashboard client fetches it; same-origin,
// allowed by the site CSP connect-src 'self'. Regenerated on every build from
// data/radar.json, so it stays in step with the daily pipeline.
import type { APIRoute } from 'astro';
import { loadRadarPayload } from '../lib/dailyhack';

export const GET: APIRoute = () =>
  new Response(JSON.stringify(loadRadarPayload()), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
