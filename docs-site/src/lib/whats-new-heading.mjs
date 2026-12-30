/**
 * Drop the leading release heading ("1.80.0 (2026-12-28)") that GitHub and
 * CHANGELOG release notes start with, because the What's New page already
 * prints the version and date. Any other leading heading is kept.
 */

const VERSION_HEADING_TEXT = /^\[?v?\d+\.\d+\.\d+\b/;

function textOf(html) {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .trim();
}

/** For rendered release-note HTML (whats-new.astro). */
export function stripLeadingReleaseHeading(html) {
  const match = /^\s*<h([12])\b[^>]*>([\s\S]*?)<\/h\1>\s*/i.exec(html);
  if (!match) return html;
  if (!VERSION_HEADING_TEXT.test(textOf(match[2]))) return html;
  return html.slice(match[0].length);
}

/** For release-note Markdown (the whats-new.md twin). */
export function stripLeadingReleaseHeadingMarkdown(markdown) {
  return markdown.replace(/^#{1,2}\s+\[?v?\d+\.\d+\.\d+[^\n]*\n*/, '');
}
