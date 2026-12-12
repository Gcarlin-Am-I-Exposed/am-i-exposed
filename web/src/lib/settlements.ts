// Settlement page composition, ported faithfully from tools/build-settlement-pages.py
// render(). Data comes from the Python pipeline (data/settlements-content.json),
// which is untrusted scraper output: every dynamic value is HTML-escaped and every
// URL is validated (http/https only) before it reaches the page.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Lang } from '../i18n/strings';

const DOM = 'https://www.am-i-exposed.com';

export interface SettlementRecord {
  tipo: string;
  slug: string;
  empresa: string;
  fondo: number | null;
  pago: number | null;
  premio: string | null;
  elegible: string | null;
  plazo: string | null;
  audiencia: string | null;
  sitio: string | null;
  caso: string | null;
  fuente: string;
  fuente_nombre: string;
  fuente_cao?: string | null;
  datos: string | string[] | null;
  estado_sede: string | null;
  desc?: string | null;
  fecha?: string | null;
  publicado?: string | null;
  afectados?: number | null;
  nacional?: boolean | null;
  estados_notificados?: string[] | null;
  comprobante?: string | null;
  filtracion?: boolean | null;
  hibp?: { cuentas: number } | null;
  claim_href: string | null;
  claim_display: string | null;
}

export interface FaqItem { q: string; a: string; }
export interface FactRow { k: string; v: string; }
export interface SettlementPage {
  slug: string;
  url: string;
  empresa: string;
  tipo: string;
  title: string;
  desc: string;
  h1: string;
  ledeHtml: string;
  facts: FactRow[];
  coveredHtml: string | null;
  exposed: string[];
  onRecordHtml: string | null;
  publishedHtml: string | null;
  claimHtml: string;
  esRealHtml: string | null;
  sourceHtml: string;
  faq: FaqItem[];
  caveatHtml: string;
  ctaHtml: string;
  hibp: boolean;
  jsonld: unknown;
  // listing helpers
  pago: number | null;
  fondo: number | null;
  plazo: string | null;
  abierto: boolean;
}

// ---- helpers ported from the builder ----
export function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

export function money(n: number | null | undefined): string | null {
  if (!n) return null;
  n = Math.trunc(n);
  if (n >= 1_000_000 && n % 100_000 === 0) {
    const v = n / 1_000_000;
    let s = `$${v.toFixed(1)}`.replace(/0+$/, '').replace(/\.$/, '');
    return s + ' million';
  }
  return '$' + n.toLocaleString('en-US');
}

export function fechaLarga(d: string | null | undefined, lang: Lang = 'en'): string {
  if (!d) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return d;
  const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString(lang === 'es' ? 'es-ES' : 'en-US', {
    month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  });
}

// Short date for <title> tags, e.g. "Jan 15, 2027".
export function fechaCorta(d: string | null | undefined, lang: Lang = 'en'): string {
  if (!d) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return '';
  const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString(lang === 'es' ? 'es-ES' : 'en-US', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  });
}

// p.fecha ("November 2026") and p.publicado ("December 2, 2026") arrive from the
// Python pipeline as English strings, so fechaLarga/fechaCorta (ISO-only) leave
// them untouched. For /es/ translate just the English month to Spanish; any
// string that doesn't match the two known shapes passes through unchanged so
// nothing is invented or dropped.
const MESES_EN_ES: Record<string, string> = {
  january: 'enero', february: 'febrero', march: 'marzo', april: 'abril',
  may: 'mayo', june: 'junio', july: 'julio', august: 'agosto',
  september: 'septiembre', october: 'octubre', november: 'noviembre', december: 'diciembre',
};

export function fechaInglesaEs(s: string | null | undefined, lang: Lang = 'en'): string {
  if (!s) return '';
  if (lang !== 'es') return s;
  // "Month D, YYYY" -> "D de mes de YYYY"
  let m = /^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/.exec(s);
  if (m) {
    const mes = MESES_EN_ES[m[1].toLowerCase()];
    if (mes) return `${Number(m[2])} de ${mes} de ${m[3]}`;
  }
  // "Month YYYY" -> "mes de YYYY"
  m = /^([A-Za-z]+)\s+(\d{4})$/.exec(s);
  if (m) {
    const mes = MESES_EN_ES[m[1].toLowerCase()];
    if (mes) return `${mes} de ${m[2]}`;
  }
  return s;
}

// Drop trailing legal-entity suffixes (Llc, Inc, Corp, P A ...) so a long
// company name can fit a title. Only touches the tail, never the core name.
function abreviarEmpresa(emp: string): string {
  let e = emp;
  for (let i = 0; i < 3; i++) {
    const n = e.replace(
      /[ ,]+(P\.?\s?A\.?|P\.?L\.?L\.?C\.?|L\.?L\.?C\.?|L\.?L\.?P\.?|P\.?C\.?|Inc\.?|Corp\.?|Co\.?|Ltd\.?|Llc|Llp|Pllc)$/i,
      '',
    ).trim();
    if (n === e) break;
    e = n;
  }
  return e;
}

// Fit a page <title> into 60 chars. Build it as {company}{resto} + optional
// {tail}. Shrink in this order so the company name is cut last: drop the tail,
// then strip the company's legal suffix, then truncate the company at a word
// boundary. The result is always <= 60.
function ajustarTitulo(emp: string, resto: string, tail: string): string {
  if ((emp + resto + tail).length <= 60) return emp + resto + tail;
  if ((emp + resto).length <= 60) return emp + resto;
  const abbr = abreviarEmpresa(emp);
  if ((abbr + resto).length <= 60) return abbr + resto;
  const maxEmp = Math.max(1, 60 - resto.length - 1);
  let cut = abbr.slice(0, maxEmp);
  const word = cut.replace(/\s+\S*$/, '').trim();
  cut = word.length >= 4 ? word : cut.trim();
  return cut + '…' + resto;
}

function plazoPasado(plazo: string | null | undefined, today: Date): boolean | null {
  if (!plazo) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(plazo);
  if (!m) return null;
  const d = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const t = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return d < t;
}

function safeUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  return /^https?:\/\//i.test(u) ? u : null;
}

function collapse(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

// Localize the free-text "premio" (what the settlement pays) to Spanish.
// Dollar amounts are preserved verbatim. Common forms (money, ranges,
// "Up to $X", "Varies"/"TBD", documented-losses + cash-payment families) are
// translated cleanly; anything that still reads as English legal prose after
// the pass is returned unchanged (English) rather than shown half-translated.
// Never invents or restates amounts; build-time only.
const PREMIO_TOKENS: Record<string, string> = {
  varies: 'Varía', tbd: 'Por definir', unknown: 'Desconocido',
  'n/a': 'No disponible', na: 'No disponible', none: 'Ninguno',
  pending: 'Pendiente', 'potential award text': 'Por definir',
};
const PREMIO_PHRASES: [RegExp, string | ((...m: string[]) => string)][] = [
  [/\bup to\b/gi, 'hasta'],
  [/\bat least\b/gi, 'al menos'],
  [/\bfree credit[\s-]monitoring services\b/gi, 'servicios gratuitos de monitoreo de crédito'],
  [/\bfree credit[\s-]monitoring\b/gi, 'monitoreo de crédito gratuito'],
  [/\bfree identity (theft )?protection( services)?\b/gi, 'protección gratuita contra robo de identidad'],
  [/\bfree\b/gi, 'gratis'],
  [/\bordinary (cash )?reimbursement\b/gi, 'reembolso ordinario'],
  [/\bextraordinary (cash )?reimbursement\b/gi, 'reembolso extraordinario'],
  [/\bordinary expenses?\b/gi, 'gastos ordinarios'],
  [/\bextraordinary expenses?\b/gi, 'gastos extraordinarios'],
  [/\bordinary losses?\b/gi, 'pérdidas ordinarias'],
  [/\bextraordinary losses?\b/gi, 'pérdidas extraordinarias'],
  [/\bfor documented monetary losses\b/gi, 'por pérdidas monetarias documentadas'],
  [/\bfor documented out-of-pocket expenses\b/gi, 'por gastos de bolsillo documentados'],
  [/\b(for|in) documented loss(?:es)?\b/gi, (_m, p1) => (p1.toLowerCase() === 'for' ? 'por' : 'en') + ' pérdidas documentadas'],
  [/\b(for|in) documented expenses\b/gi, (_m, p1) => (p1.toLowerCase() === 'for' ? 'por' : 'en') + ' gastos documentados'],
  [/\b(for|in) undocumented losses\b/gi, (_m, p1) => (p1.toLowerCase() === 'for' ? 'por' : 'en') + ' pérdidas no documentadas'],
  [/\bunreimbursed expenses\b/gi, 'gastos no reembolsados'],
  [/\bunreimbursed\b/gi, 'no reembolsados'],
  [/\bout-of-pocket (?:losses|expenses)\b/gi, 'gastos de bolsillo'],
  [/\botherwise estimated at\b/gi, 'o un estimado de'],
  [/\bpro[\s-]?rata (?:\$[\d,]+ )?(?:alternate |alternative )?cash (?:payout|payment)\b/gi, 'pago en efectivo prorrateado'],
  [/\bpro[\s-]?rata payment\b/gi, 'pago prorrateado'],
  [/\bpro[\s-]?rata\b/gi, 'prorrateado'],
  [/\b(?:alternate|alternative) cash (?:payout|payment)\b/gi, 'pago en efectivo alternativo'],
  [/\bin (?:alternate|alternative) cash\b/gi, 'en efectivo alternativo'],
  [/\bcash (?:payout|payment|pay out)\b/gi, 'pago en efectivo'],
  [/\bcash award\b/gi, 'pago en efectivo'],
  [/\bcash\b/gi, 'en efectivo'],
  [/\bmedical data monitoring\b/gi, 'monitoreo de datos médicos'],
  [/\bidentity theft protection\b/gi, 'protección contra robo de identidad'],
  [/\bidentity monitoring\b/gi, 'monitoreo de identidad'],
  [/\breimbursement\b/gi, 'reembolso'],
  [/\bexpenses\b/gi, 'gastos'],
  [/\bexpense\b/gi, 'gasto'],
  [/\blosses\b/gi, 'pérdidas'],
  [/\bloss\b/gi, 'pérdida'],
  [/\blost time\b/gi, 'tiempo perdido'],
  [/\bestimated\b/gi, 'estimado'],
  [/\bper person\b/gi, 'por persona'],
  [/\bper claimant\b/gi, 'por reclamante'],
  [/\byears?\b/gi, 'años'],
  [/\bmonths?\b/gi, 'meses'],
  [/\bplus\b/gi, 'más'],
  [/\band\/or\b/gi, 'y/o'],
  [/\bor\b/gi, 'o'],
  [/\band\b/gi, 'y'],
  [/\bfor\b/gi, 'por'],
  [/\bin\b/gi, 'en'],
];
// If any of these English markers survive the pass, treat the value as prose
// and keep the English original instead of showing a half-translated string.
const PREMIO_ENGLISH = /\b(the|a|an|of|to|with|will|be|is|are|may|can|each|all|your|you|their|they|class|member|members|settlement|through|available|receive|provide|provides|following|out|pocket|identity|theft|monitoring|fund|net|payment|payments|payout|per|hour|hours|include|includes|including|eligible|documented|undocumented|cash|offered|those|who|incurred|under|terms|depending|number|valid|claims|filed|reasonable|proof|alternate|alternative|flat|benefits|benefit|compensation|options|option|award|awards|services|service|plan|protection|data|breach|three|two|one|four|increased|better|additional|training|records|statutory|residents|california|subclass|discount|purchase|insurance|also|seek|related|but|double|tier|qualify|timely|submit)\b/i;

export function premioEs(raw: string): string {
  const original = collapse(raw);
  const token = original.toLowerCase().replace(/[.\s]+$/, '');
  if (PREMIO_TOKENS[token]) return PREMIO_TOKENS[token];
  let s = original;
  for (const [re, rep] of PREMIO_PHRASES) {
    s = typeof rep === 'function' ? s.replace(re, rep as (...a: string[]) => string) : s.replace(re, rep);
  }
  if (PREMIO_ENGLISH.test(s)) return original;
  // Capitalize the first letter so the cell doesn't start lowercase ("hasta" -> "Hasta").
  return s.replace(/\p{L}/u, (c) => c.toUpperCase());
}

// Localize an exposed-data label (one item of p.datos) to Spanish. These are
// short, enumerable data-type labels. Unknown items are returned unchanged
// (English) so a rare variant never shows half-translated. Build-time only.
const DATO_ES: Record<string, string> = {
  'social security number': 'Número de Seguro Social', 'social security numbers': 'Números de Seguro Social',
  'social security number (last 4 digits)': 'Número de Seguro Social (últimos 4 dígitos)',
  name: 'Nombre', names: 'Nombres', 'full name': 'Nombre completo', 'full names': 'Nombres completos',
  'date of birth': 'Fecha de nacimiento', 'dates of birth': 'Fechas de nacimiento',
  address: 'Dirección', addresses: 'Direcciones', 'mailing address': 'Dirección postal',
  'health insurance information': 'Información del seguro médico', 'health insurance': 'Seguro médico',
  'health insurance id': 'ID del seguro médico', 'medical insurance information': 'Información del seguro médico',
  'medical information': 'Información médica', 'medical record number': 'Número de historia clínica',
  'medical records': 'Historias clínicas', 'medical record': 'Historia clínica', 'medical history': 'Historial médico',
  'medical history information': 'Información del historial médico', 'medical treatment information': 'Información del tratamiento médico',
  'medical treatment/procedure information': 'Información de tratamiento/procedimiento médico',
  'medical condition': 'Condición médica', 'medical diagnosis': 'Diagnóstico médico', 'medical billing information': 'Información de facturación médica',
  'medical dates of service': 'Fechas de atención médica', 'date of treatment': 'Fecha de tratamiento', 'treatment notes': 'Notas de tratamiento',
  "driver's license number": 'Número de licencia de conducir', "driver's license": 'Licencia de conducir',
  "driver's license/state id number": 'Número de licencia de conducir o identificación estatal',
  "driver's license or state identification number": 'Número de licencia de conducir o identificación estatal',
  "driver's license/state id": 'Licencia de conducir o identificación estatal',
  "driver's license/state id information": 'Información de licencia de conducir o identificación estatal',
  "driver's license/government id": 'Licencia de conducir o identificación gubernamental',
  "driver's license information": 'Información de la licencia de conducir',
  'financial account information': 'Información de cuenta financiera', 'financial information': 'Información financiera',
  'financial account number': 'Número de cuenta financiera', 'financial account': 'Cuenta financiera', 'financial account code': 'Código de cuenta financiera',
  'passport number': 'Número de pasaporte', 'passport/government id information': 'Información de pasaporte o identificación gubernamental',
  diagnosis: 'Diagnóstico', 'diagnosis/conditions information': 'Información de diagnóstico/condiciones',
  'diagnosis/condition': 'Diagnóstico/condición', 'diagnosis information': 'Información de diagnóstico', 'treatment information': 'Información del tratamiento',
  'phone number': 'Número de teléfono', 'email address': 'Correo electrónico', 'email address with password': 'Correo electrónico con contraseña',
  'government-issued id number': 'Número de identificación gubernamental', 'government id number': 'Número de identificación gubernamental',
  'government-issued id': 'Identificación gubernamental', 'government id': 'Identificación gubernamental', 'government-issued identifier': 'Identificador gubernamental',
  'contact information': 'Información de contacto', 'payment card information': 'Información de tarjeta de pago',
  'payment card number': 'Número de tarjeta de pago', 'prescription information': 'Información de recetas',
  'prescription/medication information': 'Información de recetas/medicamentos', prescriptions: 'Recetas',
  'health information': 'Información de salud', 'protected health information (phi)': 'Información de salud protegida (PHI)',
  'protected health information': 'Información de salud protegida', 'health-related information': 'Información relacionada con la salud',
  'taxpayer identification number': 'Número de identificación del contribuyente', 'tax identification number': 'Número de identificación tributaria',
  'taxpayer id number': 'Número de identificación del contribuyente', 'tax id number': 'Número de identificación tributaria',
  'demographic information': 'Información demográfica', 'state id number': 'Número de identificación estatal',
  'provider name': 'Nombre del proveedor', 'medical provider name': 'Nombre del proveedor médico', 'provider information': 'Información del proveedor',
  'patient account number': 'Número de cuenta del paciente', 'patient id number': 'Número de identificación del paciente',
  'username and password': 'Nombre de usuario y contraseña', username: 'Nombre de usuario', password: 'Contraseña', 'login credentials': 'Credenciales de acceso',
  'lab results': 'Resultados de laboratorio', 'date of service': 'Fecha de atención', 'dates of service': 'Fechas de atención', 'biometric data': 'Datos biométricos',
  'clinical information': 'Información clínica', 'clinical/treatment information': 'Información clínica/de tratamiento', 'credit and debit account info': 'Información de cuentas de crédito y débito',
  'digital signature': 'Firma digital', 'electronic signature': 'Firma electrónica', 'electronic/digital signature': 'Firma electrónica/digital',
  'credit/debit card number': 'Número de tarjeta de crédito/débito', 'credit/debit card information': 'Información de tarjeta de crédito/débito',
  'credit card information': 'Información de tarjeta de crédito', 'credit or debit card number': 'Número de tarjeta de crédito o débito',
  'health insurance policy number': 'Número de póliza de seguro médico', 'health insurance policy information': 'Información de póliza de seguro médico',
  'health insurance claims information': 'Información de reclamos del seguro médico', 'health insurance plan number': 'Número de plan de seguro médico',
  'health plan beneficiary number': 'Número de beneficiario del plan de salud', 'health insurance number/member id': 'Número de seguro médico/ID de miembro',
  'claims information': 'Información de reclamos', 'billing information': 'Información de facturación',
  medications: 'Medicamentos', 'medication information': 'Información de medicamentos', 'bank account information': 'Información de cuenta bancaria',
  'bank account number': 'Número de cuenta bancaria', 'treatment location': 'Lugar de tratamiento', 'personal information': 'Información personal',
  'insurance information': 'Información del seguro', 'insurance policy number': 'Número de póliza de seguro', 'subscriber number': 'Número de suscriptor',
  'account number': 'Número de cuenta', 'account information': 'Información de la cuenta', 'policy number': 'Número de póliza', 'policy information': 'Información de la póliza', 'group number': 'Número de grupo',
  'military id number': 'Número de identificación militar', 'medicare/medicaid id number': 'Número de Medicare/Medicaid',
  'medicare/medicaid id numbers': 'Números de Medicare/Medicaid', 'medicare/medicaid number': 'Número de Medicare/Medicaid', 'medicare number': 'Número de Medicare',
  'birth certificate': 'Acta de nacimiento', 'marriage certificate': 'Acta de matrimonio', 'alien registration number': 'Número de registro de extranjero',
  'mental or physical condition': 'Condición física o mental', photograph: 'Fotografía', 'treatment cost': 'Costo del tratamiento',
  'routing number': 'Número de ruta bancaria', 'health record': 'Expediente de salud', 'employment-related information': 'Información laboral',
  "mother's maiden name": 'Apellido de soltera de la madre', 'credit card expiration date': 'Fecha de vencimiento de la tarjeta de crédito',
  'security questions and answers': 'Preguntas y respuestas de seguridad', 'guarantor information': 'Información del garante', gender: 'Género', other: 'Otros',
};
export function datoEs(tok: string): string {
  const clean = collapse(tok);
  return DATO_ES[clean.toLowerCase()] || clean;
}

// Localize a case citation (p.caso) to Spanish. Party names, case numbers,
// "v." and "et al." are kept verbatim; only the federal-court boilerplate is
// translated. State-court citations, headlines, or anything that still reads as
// English after the pass are returned unchanged, to avoid awkward word order.
const CASO_STATES: Record<string, string> = {
  'new york': 'Nueva York', 'new jersey': 'Nueva Jersey', 'new mexico': 'Nuevo México', 'new hampshire': 'Nuevo Hampshire',
  'north carolina': 'Carolina del Norte', 'south carolina': 'Carolina del Sur', 'north dakota': 'Dakota del Norte', 'south dakota': 'Dakota del Sur',
  'pennsylvania': 'Pensilvania', 'west virginia': 'Virginia Occidental',
};
const CASO_DIRS: Record<string, string> = { eastern: 'Este', western: 'Oeste', northern: 'Norte', southern: 'Sur', central: 'Central', middle: 'Medio' };
const CASO_PHRASES: [RegExp, string | ((...m: string[]) => string)][] = [
  [/\bCase Nos?\.?/gi, 'Caso n.º'],
  [/\b(both )?in the (?:U\.S\.|United States) District Court for the\b/gi, (_m, both) => (both ? 'ambos ' : '') + 'en el Tribunal de Distrito de EE. UU. para el'],
  [/\b(Eastern|Western|Northern|Southern|Central|Middle) District of\b/gi, (_m, d: string) => 'Distrito ' + CASO_DIRS[d.toLowerCase()] + ' de'],
  [/\bDistrict of\b/gi, 'Distrito de'],
];
const CASO_ENGLISH = /\b(Court|District|County|Circuit|Division|Judicial|Settlement|Lawsuit|Wraps|Concludes|resolve|agreed|incident|breach|in the|for the|in and for)\b/i;
export function casoEs(raw: string): string {
  const original = collapse(raw);
  let s = original;
  for (const [re, rep] of CASO_PHRASES) {
    s = typeof rep === 'function' ? s.replace(re, rep as (...a: string[]) => string) : s.replace(re, rep);
  }
  for (const [en, esName] of Object.entries(CASO_STATES)) {
    s = s.replace(new RegExp('\\b' + en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi'), esName);
  }
  return CASO_ENGLISH.test(s) ? original : s;
}

function stripTags(s: string): string {
  return collapse(s.replace(/<[^>]+>/g, ''));
}

// ---- data loading (build time) ----
let _cache: SettlementRecord[] | null = null;
export function loadRecords(): SettlementRecord[] {
  if (_cache) return _cache;
  const path = join(process.cwd(), '..', 'data', 'settlements-content.json');
  _cache = JSON.parse(readFileSync(path, 'utf-8')) as SettlementRecord[];
  return _cache;
}

// ---- state landing pages ----
// Group settlements by the company's home state (estado_sede). This is a
// company-HQ signal, not claimant eligibility: most data breach settlements are
// open to residents of any U.S. state, which the landing copy makes explicit.
export function stateSlug(name: string): string {
  return collapse(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
export interface StateGroup { slug: string; name: string; records: SettlementRecord[]; }
let _stateCache: StateGroup[] | null = null;
export function settlementStates(): StateGroup[] {
  if (_stateCache) return _stateCache;
  const by = new Map<string, StateGroup>();
  for (const r of loadRecords()) {
    const raw = r.estado_sede ? collapse(r.estado_sede) : '';
    if (!raw) continue;
    const slug = stateSlug(raw);
    if (!slug) continue;
    let g = by.get(slug);
    if (!g) { g = { slug, name: raw, records: [] }; by.set(slug, g); }
    g.records.push(r);
  }
  _stateCache = [...by.values()].sort((a, b) => b.records.length - a.records.length || a.name.localeCompare(b.name));
  return _stateCache;
}

// ---- related settlements (internal linking) ----
export interface RelatedLink { name: string; href: string; }

function datosSet(raw: unknown): Set<string> {
  if (!raw) return new Set();
  const list = Array.isArray(raw)
    ? raw.map((x) => String(x).trim())
    : String(raw).split(/[,;]/).map((x) => x.trim());
  return new Set(list.map((x) => x.toLowerCase()).filter(Boolean));
}

// Pick up to n related cases for the internal-link block. Relevance first
// (cases that exposed the same kinds of data), then currently-open settlements
// (high intent, concentrates link authority on the money pages), then the
// remaining cases alphabetically. Fully deterministic; every link is a real
// case from the same dataset. Excludes the page itself.
export function relatedSettlements(rec: SettlementRecord, lang: Lang = 'en', n = 6): RelatedLink[] {
  const all = loadRecords();
  const base = lang === 'es' ? '/es' : '';
  const mine = datosSet(rec.datos);
  const others = all.filter((r) => r.slug !== rec.slug);

  const shared = others
    .map((r) => ({ r, k: [...datosSet(r.datos)].filter((d) => mine.has(d)).length }))
    .filter((x) => x.k > 0)
    .sort((a, b) => b.k - a.k || a.r.slug.localeCompare(b.r.slug))
    .map((x) => x.r);
  const open = others
    .filter((r) => r.tipo === 'abierto')
    .sort((a, b) => a.slug.localeCompare(b.slug));
  const rest = others.slice().sort((a, b) => a.slug.localeCompare(b.slug));

  const out: RelatedLink[] = [];
  const seen = new Set<string>([rec.slug]);
  for (const r of [...shared, ...open, ...rest]) {
    if (seen.has(r.slug)) continue;
    seen.add(r.slug);
    out.push({ name: r.empresa, href: `${base}/settlements/${r.slug}/` });
    if (out.length >= n) break;
  }
  return out;
}

// ---- the port of render() ----
export function composePage(p: SettlementRecord, today = new Date(), lang: Lang = 'en'): SettlementPage {
  const es = lang === 'es';
  const emp = p.empresa;
  const esAbierto = p.tipo === 'abierto';
  const esAcuerdo = p.tipo === 'acuerdo' || esAbierto;
  const url = `${DOM}${es ? '/es' : ''}/settlements/${p.slug}/`;
  const fondo = money(p.fondo);
  const pago = money(p.pago);
  const pasado = plazoPasado(p.plazo, today);

  // h1
  let h1: string;
  if (esAbierto) {
    const asunto = p.filtracion ? 'data breach' : 'class action';
    h1 = es
      ? (p.filtracion
          ? `Acuerdo por la filtración de datos de ${emp}: cómo reclamar`
          : `Acuerdo de la demanda colectiva contra ${emp}: cómo reclamar`)
      : `${emp} ${asunto} settlement: how to claim`;
  } else if (esAcuerdo) {
    h1 = es ? `Acuerdo por la filtración de datos de ${emp}` : `${emp} data breach settlement`;
  } else {
    h1 = es ? `Demanda por la filtración de datos de ${emp}` : `${emp} data breach lawsuit`;
  }

  // <title> + meta description: conversion-first and data-driven.
  //  - a live claim leads with the money and the deadline;
  //  - a closed settlement pivots to the free check instead of announcing the
  //    deadline passed (that killed the click on half the catalog);
  //  - a lawsuit with no settlement yet offers the free alert.
  // Kept to <=60 / <=155 chars, site name dropped (Google already shows it).
  // Every value comes from the record; nothing is invented. <h1> is untouched.
  const asunto = p.filtracion === false ? 'class action' : 'data breach';
  const acuerdoEs = p.filtracion === false ? 'acuerdo de demanda colectiva' : 'acuerdo por filtración de datos';
  const demandaEs = p.filtracion === false ? 'demanda colectiva' : 'demanda por filtración de datos';
  const fechaT = fechaCorta(p.plazo, lang);
  const claimable = esAbierto || (esAcuerdo && pasado === false && !!p.plazo);
  const descLiveEn = (f: string) => `See if your email was in the ${emp} breach in seconds. Free link to the official claim form.${f ? ` Deadline ${f}.` : ''}`;
  const descLiveEs = (f: string) => `Revisa en segundos si tu email estuvo en la filtración de ${emp}. Enlace gratis al formulario oficial.${f ? ` Cierra el ${f}.` : ''}`;
  let title: string, desc: string;
  if (claimable && pago && fechaT) {
    title = es
      ? ajustarTitulo(emp, `: acuerdo hasta ${pago}`, ` · reclama antes del ${fechaT}`)
      : ajustarTitulo(emp, ` settlement: up to ${pago}`, ` · Claim by ${fechaT}`);
    desc = es ? descLiveEs(fechaT) : descLiveEn(fechaT);
  } else if (claimable && pago) {
    title = es
      ? ajustarTitulo(emp, `: acuerdo hasta ${pago}`, ' · cómo reclamar')
      : ajustarTitulo(emp, ` settlement: up to ${pago}`, ' · How to claim');
    desc = es ? descLiveEs('') : descLiveEn('');
  } else if (claimable && fechaT) {
    title = es
      ? ajustarTitulo(emp, ': acuerdo', ` · reclama antes del ${fechaT}`)
      : ajustarTitulo(emp, ' settlement', ` · Claim by ${fechaT}`);
    desc = es ? descLiveEs(fechaT) : descLiveEn(fechaT);
  } else if (claimable) {
    title = es
      ? ajustarTitulo(emp, ': acuerdo', ' · cómo reclamar')
      : ajustarTitulo(emp, ' settlement', ' · How to claim');
    desc = es ? descLiveEs('') : descLiveEn('');
  } else if (esAcuerdo) {
    title = es
      ? ajustarTitulo(emp, `: ${acuerdoEs}`, ' · quién calificó')
      : ajustarTitulo(emp, ` ${asunto} settlement`, ' · who qualified');
    desc = es
      ? 'El plazo de reclamo cerró. Revisa en segundos si tu email está en una filtración que aún paga — gratis.'
      : 'This claim window closed. Check in seconds if your email is in a breach that still pays — free.';
  } else {
    title = es
      ? ajustarTitulo(emp, `: ${demandaEs}`, ': estado y qué se filtró')
      : ajustarTitulo(emp, ` ${asunto} lawsuit`, ': status & what leaked');
    desc = es
      ? 'Aún no hay pago. Revisa si tu email quedó expuesto y recibe una alerta gratis cuando se abra un acuerdo.'
      : 'No payout yet. Check if your email was exposed and get a free alert the day a settlement opens.';
  }
  if (desc.length > 155) desc = desc.slice(0, 155).replace(/\s+\S*$/, '').trim();

  // pasado_txt
  let pasadoTxt = '';
  if (pasado === true) {
    pasadoTxt = es
      ? ` El plazo de reclamo <strong>cerró el ${esc(fechaLarga(p.plazo, lang))}</strong>, así que este ya no se puede reclamar &mdash; pero constantemente se abren nuevos acuerdos, y algunos están pagando ahora mismo. La revisión gratis te dice en segundos si tu email está en una filtración que aún paga.`
      : ` The claim window <strong>closed on ${esc(fechaLarga(p.plazo))}</strong>, so this one can no longer be claimed &mdash; but new settlements open all the time, and some are paying out right now. The free check tells you in seconds whether your email is in a breach that still pays.`;
  } else if (pasado === false) {
    pasadoTxt = es
      ? ` Se aceptan reclamos hasta el <strong>${esc(fechaLarga(p.plazo, lang))}</strong>.`
      : ` Claims are accepted until <strong>${esc(fechaLarga(p.plazo))}</strong>.`;
  }

  // lede
  let lede: string;
  if (esAbierto) {
    const cuanto = es
      ? (pago ? `hasta <strong>${esc(pago)} por persona</strong>` : (fondo ? `un fondo de <strong>${esc(fondo)}</strong>` : 'una compensación'))
      : (pago ? `up to <strong>${esc(pago)} per person</strong>` : (fondo ? `a <strong>${esc(fondo)}</strong> fund` : 'compensation'));
    const cierra = es
      ? (p.plazo ? `El plazo cierra el <strong>${esc(fechaLarga(p.plazo, lang))}</strong>.` : 'Aún no se ha publicado una fecha de cierre.')
      : (p.plazo ? `Claims close <strong>${esc(fechaLarga(p.plazo))}</strong>.` : 'No closing date has been published yet.');
    const sinPrueba = (p.comprobante || '').startsWith('n')
      ? (es ? ' No se exige comprobante de compra.' : ' No proof of purchase is required.')
      : '';
    lede = es
      ? `${esc(emp)} está pagando ${cuanto}, y el plazo de reclamo sigue <strong>abierto</strong>. ${cierra}${sinPrueba}`
      : `${esc(emp)} is paying ${cuanto}, and the claim window is <strong>still open</strong>. ${cierra}${sinPrueba}`;
  } else if (esAcuerdo) {
    if (es) {
      if (pago && fondo) lede = `${esc(emp)} resolvió un reclamo por filtración de datos por ${esc(fondo)}, con hasta <strong>${esc(pago)} por persona</strong>.${pasadoTxt}`;
      else if (pago) lede = `${esc(emp)} resolvió un reclamo por filtración de datos que pagó hasta <strong>${esc(pago)} por persona</strong>.${pasadoTxt}`;
      else if (fondo) lede = `${esc(emp)} resolvió un reclamo por filtración de datos por <strong>${esc(fondo)}</strong>.${pasadoTxt}`;
      else lede = `${esc(emp)} resolvió un reclamo por filtración de datos.${pasadoTxt}`;
    } else {
      if (pago && fondo) lede = `${esc(emp)} settled a data breach claim for ${esc(fondo)}, with up to <strong>${esc(pago)} per person</strong>.${pasadoTxt}`;
      else if (pago) lede = `${esc(emp)} settled a data breach claim that paid up to <strong>${esc(pago)} per person</strong>.${pasadoTxt}`;
      else if (fondo) lede = `${esc(emp)} settled a data breach claim for <strong>${esc(fondo)}</strong>.${pasadoTxt}`;
      else lede = `${esc(emp)} settled a data breach claim.${pasadoTxt}`;
    }
  } else {
    const vivo = p.tipo === 'investigacion abierta';
    const cuando = es
      ? (p.fecha ? ` tras la filtración reportada en ${esc(fechaInglesaEs(p.fecha, lang))}` : '')
      : (p.fecha ? ` after the breach reported in ${esc(p.fecha)}` : '');
    lede = es
      ? `Hay abogados ${vivo ? 'investigando' : 'presentando'} reclamos contra ${esc(emp)}${cuando}. Aún no se ha anunciado un acuerdo, así que todavía no hay nada que reclamar.`
      : `Lawyers are ${vivo ? 'currently investigating' : 'pursuing'} claims against ${esc(emp)}${cuando}. No settlement has been announced, so there is nothing to claim yet.`;
  }

  // facts table
  const facts: FactRow[] = [];
  if (fondo) facts.push({ k: es ? 'Fondo del acuerdo' : 'Settlement fund', v: esc(fondo) });
  if (pago) facts.push({ k: es ? 'Máximo por persona' : 'Maximum per person', v: esc(pago) });
  if (p.premio) facts.push({ k: es ? 'Cómo pagan' : 'What it covered', v: esc(es ? premioEs(p.premio) : collapse(p.premio)) });
  if (p.plazo) facts.push({ k: es ? (pasado ? 'Fecha límite (vencida)' : 'Fecha límite') : (pasado ? 'Claim deadline (passed)' : 'Claim deadline'), v: esc(fechaLarga(p.plazo, lang)) });
  if (p.audiencia) facts.push({ k: es ? 'Audiencia de aprobación final' : 'Final approval hearing', v: esc(fechaLarga(p.audiencia, lang)) });
  if (p.caso) facts.push({ k: es ? 'Caso' : 'Case', v: esc((es ? casoEs(p.caso) : collapse(p.caso)).slice(0, 160)) });
  if (p.estado_sede) {
    const stSlug = stateSlug(p.estado_sede);
    const stHref = `${es ? '/es' : ''}/settlements/state/${stSlug}/`;
    const stVal = stSlug ? `<a href="${stHref}">${esc(p.estado_sede)}</a>` : esc(p.estado_sede);
    facts.push({ k: es ? 'Presentado en' : 'Filed in', v: stVal });
  }

  // who was covered
  // The eligibility text is free-form English legal prose, one unique sentence
  // per record, so it cannot be machine-translated reliably. On /es/ we compose
  // a generic Spanish sentence from structured data (company, and the breach
  // date when it localizes cleanly) instead of showing the English prose.
  // English pages keep the original source sentence unchanged.
  let coveredHtml: string | null = null;
  if (es && p.elegible && emp) {
    const fechaEs = p.fecha ? fechaInglesaEs(p.fecha, lang) : '';
    const fechaLocalizada = !!fechaEs && fechaEs !== p.fecha;
    coveredHtml = fechaLocalizada
      ? `Personas cuya información personal se vio comprometida en la filtración de datos de ${esc(collapse(emp))}, reportada en ${esc(fechaEs)}.`
      : `Personas cuya información personal se vio comprometida en la filtración de datos de ${esc(collapse(emp))}.`;
  } else if (p.elegible) {
    coveredHtml = esc(collapse(p.elegible));
  }

  // what was exposed
  let exposed: string[] = [];
  if (p.datos) {
    const raw = p.datos;
    const list = Array.isArray(raw)
      ? raw.map((x) => String(x).trim()).filter(Boolean)
      : String(raw).split(/[,;]/).map((x) => x.trim()).filter(Boolean);
    exposed = list.slice(0, 12).map((x) => esc(es ? datoEs(x) : x));
  }

  // what is on the record
  const hechos: string[] = [];
  if (p.fecha) hechos.push(es ? `El incidente está registrado como ${esc(fechaInglesaEs(p.fecha, lang))}` : `The incident is recorded as ${esc(p.fecha)}`);
  if (p.afectados != null) {
    const n = Number(p.afectados);
    if (Number.isFinite(n) && n > 0) hechos.push(es ? `unas ${n.toLocaleString('es-ES')} personas se vieron afectadas` : `about ${n.toLocaleString('en-US')} people were affected`);
  }
  if (p.estado_sede) hechos.push(es ? `la empresa tiene su sede en ${esc(p.estado_sede)}` : `the company is based in ${esc(p.estado_sede)}`);
  const nEst = (p.estados_notificados || []).length;
  if (p.nacional) hechos.push(es ? 'la filtración se reportó a nivel nacional' : 'the breach was reported nationally');
  else if (nEst) hechos.push(es ? `se notificó a los fiscales generales de ${nEst} ${nEst === 1 ? 'estado' : 'estados'}` : `notice went to attorneys general in ${nEst} ${nEst === 1 ? 'state' : 'states'}`);
  let onRecordHtml: string | null = null;
  if (hechos.length) {
    const y = es ? ', y ' : ', and ';
    let frase: string;
    if (hechos.length > 2) frase = hechos.slice(0, -1).join(', ') + y + hechos[hechos.length - 1];
    else frase = hechos[0] + (hechos.length > 1 ? y + hechos[hechos.length - 1] : '');
    onRecordHtml = `${frase}.`;
  }

  // published line
  let publishedHtml: string | null = null;
  if (p.publicado) {
    const estadoTxt = (es
      ? {
          'investigacion abierta': 'En ese momento los abogados aún aceptaban reclamos.',
          'acuerdo': 'Después se llegó a un acuerdo.',
          'demanda presentada': 'Ya se había presentado una demanda.',
        }
      : {
          'investigacion abierta': 'Lawyers were still taking claims at that point.',
          'acuerdo': 'A settlement followed.',
          'demanda presentada': 'A complaint had been filed.',
        })[p.tipo] || '';
    publishedHtml = es
      ? `El caso se publicó por primera vez el ${esc(fechaInglesaEs(p.publicado, lang))}. ${estadoTxt}`
      : `The case was first listed on ${esc(p.publicado)}. ${estadoTxt}`;
  }

  // where to claim
  const href = safeUrl(p.claim_href);
  const sitio = p.claim_display || '';
  const link = (h: string, t: string) => `<a href="${esc(h)}" rel="nofollow noopener">${esc(t)}</a>`;
  let claimHtml: string;
  if (href) {
    if (esAbierto) {
      claimHtml = es
        ? `Reclama en ${link(href, sitio)}, el sitio que administra la persona designada por el tribunal. Es el único lugar donde un reclamo cuenta, es gratis, y nadie debería cobrarte por presentarlo.`
        : `File at ${link(href, sitio)}, the site run by the administrator the court appointed. That is the only place a claim counts, it is free, and nobody should ever charge you to file one.`;
    } else if (pasado === true) {
      claimHtml = es
        ? `El sitio del administrador es ${link(href, sitio)}. El plazo está cerrado, así que está ahí para referencia, no para presentar un reclamo.`
        : `The administrator&rsquo;s site is ${link(href, sitio)}. The window is closed, so it is there for the record, not to file.`;
    } else {
      claimHtml = es
        ? `Los reclamos se tramitan a través del administrador designado por el tribunal, en ${link(href, sitio)}. Es el único lugar donde un reclamo cuenta. Nadie debería cobrarte por presentarlo.`
        : `Claims go through the court-appointed administrator, at ${link(href, sitio)}. That is the only place a claim counts. Nobody should ever charge you to file one.`;
    }
  } else {
    claimHtml = es
      ? 'No tenemos registrado un sitio del administrador para este caso. La página del caso de abajo es la fuente principal que usamos, y cualquier sitio de reclamo se nombraría ahí.'
      : 'We do not have an administrator&rsquo;s site on record for this one. The case page below is the primary source we used, and any claim site would be named there.';
  }
  const fuenteHref = safeUrl(p.fuente);
  const sourceHtml = `${es ? 'Fuente' : 'Source'}: ${fuenteHref ? `<a href="${esc(fuenteHref)}" rel="nofollow noopener">${esc(p.fuente_nombre)}</a>` : esc(p.fuente_nombre)}` +
    (p.fuente_cao && safeUrl(p.fuente_cao) ? ` &middot; <a href="${esc(p.fuente_cao)}" rel="nofollow noopener">ClassAction.org</a>` : '');

  // FAQ
  const fl = esc(fechaLarga(p.plazo, lang));
  const faq: FaqItem[] = [];
  if (esAbierto) {
    if (p.plazo && pasado === false) faq.push(es ? { q: `¿El acuerdo de ${emp} sigue abierto?`, a: `Sí. Los reclamos están abiertos hasta el <strong>${fl}</strong>.` } : { q: `Is the ${emp} settlement still open?`, a: `Yes. Claims are open until <strong>${fl}</strong>.` });
    else if (pasado === true) faq.push(es ? { q: `¿Todavía puedes reclamar el acuerdo de ${emp}?`, a: `No. El plazo de reclamo cerró el <strong>${fl}</strong>.` } : { q: `Can you still claim the ${emp} settlement?`, a: `No. The claim window closed on <strong>${fl}</strong>.` });
    else faq.push(es ? { q: `¿El acuerdo de ${emp} sigue abierto?`, a: 'Sí, el plazo de reclamo está abierto.' } : { q: `Is the ${emp} settlement still open?`, a: 'Yes, the claim window is open.' });
  } else if (esAcuerdo) {
    if (pasado === true) faq.push(es ? { q: `¿Todavía puedes reclamar el acuerdo de ${emp}?`, a: `No. El plazo de reclamo cerró el <strong>${fl}</strong>.` } : { q: `Can you still claim the ${emp} settlement?`, a: `No. The claim window closed on <strong>${fl}</strong>.` });
    else if (p.plazo && pasado === false) faq.push(es ? { q: `¿El acuerdo de ${emp} sigue abierto?`, a: `Sí. Se aceptan reclamos hasta el <strong>${fl}</strong>.` } : { q: `Is the ${emp} settlement still open?`, a: `Yes. Claims are accepted until <strong>${fl}</strong>.` });
    else faq.push(es ? { q: `¿Qué fue el acuerdo por filtración de datos de ${emp}?`, a: `${esc(emp)} resolvió un reclamo por filtración de datos. El monto y el sitio oficial de reclamo están más arriba.` } : { q: `What was the ${emp} data breach settlement?`, a: `${esc(emp)} settled a data breach claim. The amount and the official claim site are listed above.` });
  } else {
    faq.push(es ? { q: `¿Ya puedes reclamar dinero del caso de ${emp}?`, a: 'Todavía no. No se ha anunciado un acuerdo, así que no hay nada que reclamar. Esta es la etapa en la que conviene saber que tus datos están involucrados, para que una carta de notificación no te tome por sorpresa más adelante.' } : { q: `Can you claim money from the ${emp} case yet?`, a: 'Not yet. No settlement has been announced, so there is nothing to claim. This is the stage at which it is worth knowing your data is involved, so you are not surprised by a notice letter later.' });
  }
  if (pago) {
    let aMonto = es ? `Hasta <strong>${esc(pago)} por persona</strong>.` : `Up to <strong>${esc(pago)} per person</strong>.`;
    if (fondo) aMonto += es ? ` El fondo total del acuerdo fue de ${esc(fondo)}.` : ` The total settlement fund was ${esc(fondo)}.`;
    faq.push({ q: es ? `¿Cuánto puedes recibir del acuerdo de ${emp}?` : `How much can you get from the ${emp} settlement?`, a: aMonto });
  } else if (fondo) {
    faq.push({ q: es ? `¿De cuánto fue el acuerdo de ${emp}?` : `How much was the ${emp} settlement?`, a: es ? `Un fondo de <strong>${esc(fondo)}</strong>.` : `A <strong>${esc(fondo)}</strong> fund.` });
  }
  if (exposed.length) {
    faq.push({ q: es ? `¿Qué información expuso la filtración de ${emp}?` : `What information did the ${emp} breach expose?`, a: exposed.slice(0, 8).join(', ') + '.' });
  }
  if (href && pasado !== true) {
    faq.push({ q: es ? `¿Dónde se presenta un reclamo de ${emp}?` : `Where do you file a ${emp} claim?`, a: es ? `En el sitio oficial del administrador designado por el tribunal, ${link(href, sitio)}. Es el único lugar donde un reclamo cuenta, y presentarlo siempre es gratis.` : `On the court-appointed administrator&rsquo;s official site, ${link(href, sitio)}. It is the only place a claim counts, and filing is always free.` });
  }

  // "Is it real?" — for the people who get a check or a letter and search
  // whether it is legit. Only built when we have an official administrator site
  // to point them to; every claim comes from the record above.
  let esRealHtml: string | null = null;
  if (href) {
    const sitTxt = esc(sitio);
    let answer: string;
    if (pasado === true) {
      answer = es
        ? `Sí, el acuerdo por filtración de datos de <strong>${esc(emp)}</strong> fue real, y el sitio oficial del administrador fue ${link(href, sitio)}. El plazo de reclamo cerró el <strong>${fl}</strong>, así que cualquier carta, correo o mensaje que ahora te diga que &ldquo;reclames tu acuerdo de ${esc(emp)}&rdquo; y te pida pagar una tarifa o dar datos bancarios es una estafa.`
        : `Yes &mdash; the <strong>${esc(emp)}</strong> data breach settlement was real, and the official administrator site was ${link(href, sitio)}. The claim window closed on <strong>${fl}</strong>, so any letter, email, or text now telling you to &ldquo;claim your ${esc(emp)} settlement&rdquo; and pay a fee or share bank details is a scam.`;
    } else if ((esAbierto || esAcuerdo) && p.plazo && pasado === false) {
      answer = es
        ? `Sí, el acuerdo por filtración de datos de <strong>${esc(emp)}</strong> es real. El sitio oficial de reclamo es ${link(href, sitio)}, y los reclamos están abiertos hasta el <strong>${fl}</strong>. Presentarlo es gratis, y ningún administrador real te cobra ni te pide dinero para entregarte un pago.`
        : `Yes &mdash; the <strong>${esc(emp)}</strong> data breach settlement is real. The official claim site is ${link(href, sitio)}, and claims are open until <strong>${fl}</strong>. Filing is free, and no real administrator ever charges you or asks for money to release a payout.`;
    } else {
      answer = es
        ? `Sí, el acuerdo por filtración de datos de <strong>${esc(emp)}</strong> es real. El sitio oficial de reclamo es ${link(href, sitio)}. Es el único lugar donde un reclamo cuenta, presentarlo es gratis, y ningún administrador real te pide dinero para entregarte un pago.`
        : `Yes &mdash; the <strong>${esc(emp)}</strong> data breach settlement is real. The official claim site is ${link(href, sitio)}. That is the only place a claim counts, filing is free, and no real administrator ever asks you to pay to receive a payout.`;
    }
    const warns = es
      ? [
          'Un administrador real nunca te pide pagar para recibir tu dinero.',
          'Nunca te piden tu número de Seguro Social completo ni tu banca en línea por correo o mensaje.',
          `El único sitio oficial de este caso es <strong>${sitTxt}</strong>. Si una carta, correo o mensaje te manda a otro lado, trátalo como una estafa.`,
        ]
      : [
          'A real administrator never asks you to pay a fee to receive your money.',
          'They never ask for your full Social Security number or bank login by email or text.',
          `The only official site for this case is <strong>${sitTxt}</strong>. If a letter, email, or text points anywhere else, treat it as a scam.`,
        ];
    esRealHtml = `<p>${answer}</p><ul class="exposed">${warns.map((w) => `<li>${w}</li>`).join('')}</ul>`;

    // Lead the FAQ (and the FAQ schema) with the "is it real" question.
    const aReal = es
      ? (pasado === true
          ? `Sí. Fue un acuerdo real supervisado por un tribunal; el sitio oficial fue ${sitTxt}. El plazo ya cerró, así que cualquiera que ahora te pida pagar para reclamarlo está haciendo una estafa.`
          : `Sí. Es un acuerdo real supervisado por un tribunal, y el sitio oficial de reclamo es ${sitTxt}. Presentarlo siempre es gratis; cualquiera que te pida pagar para reclamar está haciendo una estafa.`)
      : (pasado === true
          ? `Yes. It was a real court-supervised settlement; the official site was ${sitTxt}. The window has closed, so anyone now asking you to pay to claim it is running a scam.`
          : `Yes. It is a real court-supervised settlement, and the official claim site is ${sitTxt}. Filing is always free; anyone asking you to pay to claim it is running a scam.`);
    faq.unshift(es
      ? { q: `¿Es real el acuerdo por filtración de datos de ${emp}?`, a: aReal }
      : { q: `Is the ${emp} data breach settlement real?`, a: aReal });
  }

  const caveatHtml = es
    ? 'Estar en la filtración no es lo mismo que ser parte de la demanda colectiva. La pertenencia a la clase suele depender de haber recibido la carta de notificación de la propia empresa, y solo el administrador del acuerdo puede confirmarlo. No somos abogados, no cobramos nada por ningún reclamo, y nunca presentamos un reclamo en nombre de nadie.'
    : 'Being in the breach is not the same as being in the class. Class membership usually turns on having received the company&rsquo;s own notice letter, and only the settlement administrator can confirm it. We are not lawyers, we take no fee from any claim, and we never file on anyone&rsquo;s behalf.';

  // CTA bridge to the free check
  let ctaHtml: string;
  if (p.hibp) {
    const n = Number(p.hibp.cuentas);
    const nTxt = Number.isFinite(n) ? n.toLocaleString(es ? 'es-ES' : 'en-US') : '?';
    ctaHtml = es
      ? `Este caso está en los datos de filtraciones que revisamos: ${nTxt} cuentas. La revisión es gratis, toma segundos, no requiere cuenta, y no guardamos el email que revisas.`
      : `This one is in the breach data we check against: ${nTxt} accounts. The check is free, takes seconds, needs no account, and we do not store your address.`;
  } else {
    ctaHtml = es
      ? 'Gratis, sin cuenta, y no guardamos el email que revisas. Si una empresa que filtró tus datos termina pagando, así te enteras a tiempo.'
      : 'Free, no account, and we do not store your address. If a company that leaked your data ends up paying, that is how you find out in time.';
  }

  // JSON-LD
  const base = `${DOM}${es ? '/es' : ''}`;
  const listUrl = `${base}/settlements/`;
  const graph: unknown[] = [
    {
      '@type': 'Article', headline: h1, description: desc, inLanguage: es ? 'es' : 'en',
      url, mainEntityOfPage: url, about: { '@type': 'Organization', name: emp },
      isPartOf: { '@type': 'CollectionPage', name: es ? 'Acuerdos por filtración de datos' : 'Data breach settlements', url: listUrl },
    },
    {
      '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: es ? 'Inicio' : 'Home', item: base + '/' },
        { '@type': 'ListItem', position: 2, name: es ? 'Acuerdos' : 'Settlements', item: listUrl },
        { '@type': 'ListItem', position: 3, name: emp, item: url },
      ],
    },
  ];
  if (faq.length) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: stripTags(f.a) } })),
    });
  }
  const jsonld = { '@context': 'https://schema.org', '@graph': graph };

  return {
    slug: p.slug, url, empresa: emp, tipo: p.tipo, title, desc, h1,
    ledeHtml: lede, facts, coveredHtml, exposed, onRecordHtml, publishedHtml,
    claimHtml, esRealHtml, sourceHtml, faq, caveatHtml, ctaHtml, hibp: !!p.hibp, jsonld,
    pago: p.pago, fondo: p.fondo, plazo: p.plazo, abierto: esAbierto,
  };
}
