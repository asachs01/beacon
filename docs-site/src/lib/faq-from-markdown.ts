import type { FAQItem } from '@/components/FAQSchema.astro';

/**
 * Builds FAQPage items from the visible Markdown of a page, so the JSON-LD
 * and the text readers see always come from the same source.
 *
 * Every `### Question` under the `## <section>` heading becomes one item.
 * Its answer is everything up to the next `###` or `##` heading, turned
 * into plain text: link text is kept and URLs are dropped, emphasis and
 * code marks are removed, an `:::` aside becomes its visible label, and
 * quotes and apostrophes are curled the way the Markdown renderer shows them.
 */
export function faqItemsFromMarkdown(body: string, section: string): FAQItem[] {
  const lines = body.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === `## ${section}`);
  if (start < 0) return [];

  const items: FAQItem[] = [];
  let question: string | null = null;
  let answer: string[] = [];
  const flush = () => {
    if (question !== null) {
      items.push({ question: markdownToPlainText(question), answer: markdownToPlainText(answer.join('\n')) });
    }
  };

  for (const line of lines.slice(start + 1)) {
    if (/^##\s/.test(line)) break;
    const heading = /^###\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      question = heading[1].trim();
      answer = [];
    } else if (question !== null) {
      answer.push(line);
    }
  }
  flush();
  return items;
}

/** Plain text of an inline-Markdown answer, as a reader sees it on the page. */
export function markdownToPlainText(markdown: string): string {
  return markdown
    .split('\n')
    .filter((line) => !/^\s*(---|\*\*\*)\s*$/.test(line) && !/^\s*:::\s*$/.test(line))
    .map((line) => {
      const aside = /^\s*:::(\w+)(?:\[([^\]]*)\])?\s*$/.exec(line);
      if (!aside) return line;
      return aside[2] ?? aside[1].charAt(0).toUpperCase() + aside[1].slice(1);
    })
    .join('\n')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=[^\w*]|$)/g, '$1$2')
    .replace(/<[^>]+>/g, '')
    .replace(/(^|[\s(\[])"/g, '$1\u201c')
    .replace(/"/g, '\u201d')
    .replace(/(^|[\s(\[])'/g, '$1\u2018')
    .replace(/'/g, '\u2019')
    .replace(/\s+/g, ' ')
    .trim();
}
