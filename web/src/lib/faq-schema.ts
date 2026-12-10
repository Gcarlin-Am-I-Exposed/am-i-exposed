// Build FAQPage JSON-LD from the <details><summary>Q</summary><p>A</p></details>
// blocks in a content HTML string, so the standalone FAQ page is eligible for
// the FAQ rich result. Pure parsing of content we already publish — no new
// answers are invented.

function strip(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&lsquo;|&apos;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&middot;/g, '·')
    .replace(/&hellip;/g, '…')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function faqPageJsonLd(html: string, lang: 'en' | 'es'): unknown | null {
  const items: { q: string; a: string }[] = [];
  const blocks = html.match(/<details[\s\S]*?<\/details>/gi) || [];
  for (const b of blocks) {
    const sm = b.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i);
    if (!sm) continue;
    const q = strip(sm[1]);
    const a = [...b.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
      .map((m) => strip(m[1]))
      .filter(Boolean)
      .join(' ');
    if (q && a) items.push({ q, a });
  }
  if (!items.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    inLanguage: lang,
    mainEntity: items.map((it) => ({
      '@type': 'Question',
      name: it.q,
      acceptedAnswer: { '@type': 'Answer', text: it.a },
    })),
  };
}
