import { getCollection } from 'astro:content';

/** Section display order and labels, shared by the sidebar and the /docs/ hub. */
export const SECTION_CONFIG: Record<string, { label: string; order: number; blurb: string }> = {
  'getting-started': {
    label: 'Getting Started',
    order: 1,
    blurb: 'Install Beacon, pair your screens and get your first dashboard running.',
  },
  guides: {
    label: 'Guides',
    order: 2,
    blurb: 'Walkthroughs for common setups, such as a wall tablet family calendar.',
  },
  features: {
    label: 'Features',
    order: 3,
    blurb: 'What each screen does: calendar, chores, meals, grocery lists, photos and more.',
  },
  customization: {
    label: 'Customization',
    order: 4,
    blurb: 'Themes, fonts and settings that make Beacon fit your family.',
  },
  reference: {
    label: 'Reference',
    order: 5,
    blurb: 'Settings, API, AI and voice integration, FAQ and contributing.',
  },
  general: {
    label: 'About',
    order: 6,
    blurb: 'Privacy policy and terms of use for Beacon.',
  },
};

export interface DocsSectionItem {
  label: string;
  href: string;
  description?: string;
  order: number;
}

export interface DocsSection {
  key: string;
  label: string;
  blurb?: string;
  order: number;
  children: DocsSectionItem[];
}

/** Docs pages grouped by their first path segment, in sidebar order. */
export async function getDocsSections(): Promise<DocsSection[]> {
  const docs = await getCollection('docs');
  const sections = new Map<string, DocsSectionItem[]>();
  for (const doc of docs) {
    const parts = doc.id.split('/');
    const sectionKey = parts.length > 1 ? parts[0] : 'general';
    if (!sections.has(sectionKey)) sections.set(sectionKey, []);
    sections.get(sectionKey)!.push({
      label: doc.data.title,
      href: `/docs/${doc.id}/`,
      description: doc.data.description,
      order: doc.data.order ?? 0,
    });
  }
  for (const [, items] of sections) {
    items.sort((a, b) => a.order - b.order);
  }
  return Array.from(sections.entries())
    .map(([key, children]) => ({
      key,
      label:
        SECTION_CONFIG[key]?.label ?? key.charAt(0).toUpperCase() + key.slice(1).replace(/-/g, ' '),
      blurb: SECTION_CONFIG[key]?.blurb,
      order: SECTION_CONFIG[key]?.order ?? 99,
      children,
    }))
    .sort((a, b) => a.order - b.order);
}
