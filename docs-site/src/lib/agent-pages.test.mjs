import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { absoluteUrl } from '../../site.config.mjs';
import { buildLlmsFull, buildLlmsTxt, collectAgentPages } from './agent-pages.mjs';
import { parseChangelog } from './releases.mjs';

const site = 'https://docs.example';

describe('agent pages', () => {
  it('lists every content page, including the current install guide, in both llms files', async () => {
    const pages = await collectAgentPages({
      siteUrl: site,
      whatsNew: {
        source: 'changelog',
        releases: [{ version: '1.2.3', date: '2026-03-01', notes: 'Shipped [docs](/docs/getting-started/installation/).' }],
      },
    });
    const install = pages.find((page) => page.id === 'getting-started/install-with-ai-assistant');
    const agents = pages.find((page) => page.id === 'reference/for-ai-agents');
    assert.ok(install, 'install-with-ai-assistant is missing from the page index');
    assert.ok(agents, 'for-ai-agents is missing from the page index');
    assert.match(
      install.markdown,
      /Full page: \[Meta Portal\]\(https:\/\/docs\.example\/docs\/getting-started\/portal\/\)\./,
    );
    assert.match(install.markdown, /adb install -r beacon-vX\.Y\.Z\.apk/);
    assert.match(install.markdown, /open the \*\*Security\*\* tab/);
    assert.doesNotMatch(install.markdown, /profile \(bottom left\), scroll to \*\*Long-Lived Access Tokens\*\*/);
    assert.equal(install.mdPath, '/docs/getting-started/install-with-ai-assistant.md');
    assert.match(install.markdown, /https:\/\/docs\.example\/docs\/getting-started\/installation\//);
    assert.doesNotMatch(install.markdown, /\]\(\/docs\//);

    const faq = pages.find((page) => page.id === 'reference/faq');
    assert.ok(faq, 'faq page is missing from the page index');
    assert.match(faq.markdown, /Where does my family's data live\?/);
    assert.match(faq.markdown, /Should I expose Beacon to the internet\?/);
    assert.doesNotMatch(faq.markdown, /Is my family's data private\?/);
    assert.doesNotMatch(faq.markdown, /faqSection:/);

    const retiredQuestion = "Is my family's data private?";
    const retiredTokenPath = /Profile\s*(?:→|>)\s*Long-Lived Access Tokens/;
    for (const page of pages) {
      assert.equal(page.markdown.includes(retiredQuestion), false, `${page.mdPath} still has the retired FAQ question`);
    }
    for (const id of [
      'getting-started/installation',
      'getting-started/updating',
      'getting-started/install-with-ai-assistant',
      'reference/contributing',
      'customization/configuration',
    ]) {
      const page = pages.find((item) => item.id === id);
      assert.ok(page, `${id} missing`);
      assert.match(page.markdown, /Security/);
      assert.doesNotMatch(page.markdown, retiredTokenPath, `${page.mdPath} has the old token path`);
    }
    const deployment = pages.find((page) => page.id === 'getting-started/deployment');
    const welcome = pages.find((page) => page.id === 'getting-started/welcome');
    assert.match(deployment.markdown, /Profile → Security → Long-Lived Access Tokens/);
    assert.match(welcome.markdown, /Should I expose Beacon to the internet\?/);
    assert.doesNotMatch(welcome.markdown, /Is it safe to expose Beacon to the internet\?/);

    const index = buildLlmsTxt(pages, site);
    const full = buildLlmsFull(pages, site);
    for (const page of pages) {
      const url = absoluteUrl(page.mdPath, site);
      assert.ok(index.includes(url), `llms.txt missing ${url}`);
      assert.ok(full.includes(`Source: ${url}`), `llms-full.txt missing ${url}`);
    }
    assert.equal(index, buildLlmsTxt(pages, site));
    assert.match(full, /adb install -r beacon-vX\.Y\.Z\.apk/);
    assert.match(full, /https:\/\/docs\.example\/docs\/getting-started\/installation\//);
    assert.doesNotMatch(index, /__SITE_URL__/);
  });
});

describe('parseChangelog', () => {
  it('reads keep-a-changelog headings', () => {
    const releases = parseChangelog(`# Changelog

## [1.2.3](https://example.test/1.2.3) (2026-03-01)

Notes here.
`);
    assert.equal(releases.length, 1);
    assert.equal(releases[0].version, '1.2.3');
    assert.equal(releases[0].date, '2026-03-01');
    assert.match(releases[0].notes, /Notes here/);
  });
});
