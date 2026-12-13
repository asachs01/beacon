import { buildLlmsFull, buildLlmsTxt, collectAgentPages } from './agent-pages.mjs';
import { loadWhatsNew } from './whats-new';

export interface AgentPage {
  id?: string;
  title: string;
  description: string;
  markdown: string;
  mdPath: string;
  htmlPath: string;
  order: number;
  group: string;
  groupOrder: number;
}

let pending: Promise<AgentPage[]> | null = null;

/** One pass per build, shared by the Markdown routes and both llms files. */
export function getAgentPages(): Promise<AgentPage[]> {
  if (!pending) {
    pending = loadWhatsNew().then((whatsNew) => collectAgentPages({ whatsNew }) as Promise<AgentPage[]>);
  }
  return pending;
}

export async function renderLlms(name: 'llms.txt' | 'llms-full.txt'): Promise<string> {
  const pages = await getAgentPages();
  return name === 'llms.txt' ? buildLlmsTxt(pages) : buildLlmsFull(pages);
}

export function markdownResponse(body: string): Response {
  return new Response(body, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
}
