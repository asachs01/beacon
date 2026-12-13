import type { APIRoute } from 'astro';
import { getAgentPages, markdownResponse } from '../lib/render-agent-pages';

export const prerender = true;

/** Markdown for the /docs/ hub. The public path is /docs.md. */
export const GET: APIRoute = async () => {
  const pages = await getAgentPages();
  const page = pages.find((item) => item.mdPath === '/docs.md');
  if (!page) return new Response('Not found', { status: 404 });
  return markdownResponse(page.markdown);
};
