import type { APIRoute } from 'astro';
import { getAgentPages, markdownResponse } from '../../lib/render-agent-pages';

export const prerender = true;

export async function getStaticPaths() {
  const pages = await getAgentPages();
  return pages
    .filter((page) => page.id)
    .map((page) => ({
      params: { slug: page.id },
      props: { markdown: page.markdown },
    }));
}

export const GET: APIRoute = ({ props }) => markdownResponse(props.markdown);
