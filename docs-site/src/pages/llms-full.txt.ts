import type { APIRoute } from 'astro';
import { renderLlms } from '../lib/render-agent-pages';

export const prerender = true;

export const GET: APIRoute = async () =>
  new Response(await renderLlms('llms-full.txt'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
