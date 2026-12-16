import type { APIRoute } from "astro";
import { absoluteUrl } from "../../site.config.mjs";

export const prerender = true;

/** AI crawlers and assistants named explicitly so the welcome is unambiguous. */
const AI_CRAWLERS = ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-User", "PerplexityBot", "Google-Extended", "Applebot-Extended"];

export const GET: APIRoute = () => {
  const body = `# https://www.robotstxt.org/robotstxt.html
User-agent: *
Allow: /

${AI_CRAWLERS.map((bot) => `User-agent: ${bot}\nAllow: /\n`).join("\n")}
Sitemap: ${absoluteUrl("sitemap-index.xml")}
`;
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
