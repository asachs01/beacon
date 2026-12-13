/**
 * True when `Accept` prefers `text/markdown` over `text/html`.
 * Equal quality keeps HTML, including a bare `* / *` (curl's default).
 * An explicit `text/markdown` beats HTML that is only matched by a wildcard.
 */
export function prefersMarkdown(acceptHeader) {
  const markdown = mediaQuality(acceptHeader, 'text/markdown');
  const html = mediaQuality(acceptHeader, 'text/html');
  if (!(markdown.q > 0)) return false;
  if (markdown.q !== html.q) return markdown.q > html.q;
  return markdown.specificity > html.specificity;
}

export function mediaQuality(acceptHeader, mediaType) {
  let bestSpec = 0;
  let q = 0;
  for (const range of parseAccept(acceptHeader)) {
    const spec = specificity(range.type, mediaType);
    if (spec > bestSpec) {
      bestSpec = spec;
      q = range.q;
    } else if (spec === bestSpec && spec > 0) {
      q = Math.max(q, range.q);
    }
  }
  return bestSpec === 0 ? { q: 0, specificity: 0 } : { q, specificity: bestSpec };
}

function parseAccept(header) {
  if (!header || typeof header !== 'string') return [];
  return header
    .split(',')
    .map((part) => {
      const [typePart, ...params] = part.split(';');
      const type = typePart.trim().toLowerCase();
      let q = 1;
      for (const param of params) {
        const eq = param.indexOf('=');
        if (eq === -1) continue;
        const key = param.slice(0, eq).trim().toLowerCase();
        if (key !== 'q') continue;
        const value = Number(param.slice(eq + 1).trim());
        if (!Number.isNaN(value)) q = value;
      }
      return { type, q };
    })
    .filter((item) => item.type);
}

function specificity(range, media) {
  if (range === media) return 3;
  const slash = range.indexOf('/');
  if (slash === -1) return 0;
  const rangeType = range.slice(0, slash);
  const rangeSub = range.slice(slash + 1);
  const mediaType = media.slice(0, media.indexOf('/'));
  if (rangeType === mediaType && rangeSub === '*') return 2;
  if (range === '*/*') return 1;
  return 0;
}

export function appendVary(headers, token) {
  const current = headers.get('Vary');
  if (!current) {
    headers.set('Vary', token);
    return;
  }
  const present = current.split(',').some((part) => part.trim().toLowerCase() === token.toLowerCase());
  if (!present) headers.set('Vary', `${current}, ${token}`);
}
