/**
 * Release notes for the What's New page.
 * Plain JavaScript (releases.mjs) so the docs build can load it on Node 20
 * and share one fetch with the Markdown twins. Behavior matches
 * src/docs-tooling/whats-new.ts, which the app tests keep covering.
 */
export { formatReleaseDate, loadWhatsNew, parseChangelog } from './releases.mjs';

export interface ReleaseNote {
  version: string;
  date: string;
  notes: string;
}

export interface WhatsNew {
  source: 'github' | 'changelog';
  releases: ReleaseNote[];
}
