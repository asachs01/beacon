import type { APIRoute } from 'astro';
import { getAgentPages, markdownResponse } from '../lib/render-agent-pages';

export const prerender = true;

export const GET: APIRoute = async () => {
  const pages = await getAgentPages();
  const page = pages.find((item) => item.mdPath === '/whats-new.md');
  if (!page) return new Response('Not found', { status: 404 });
  return markdownResponse(page.markdown);
};
