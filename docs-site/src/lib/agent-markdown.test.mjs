import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { toAgentMarkdown } from './agent-markdown.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const site = 'https://docs.example';

describe('toAgentMarkdown', () => {
  it('keeps title and description and drops other frontmatter', () => {
    const markdown = toAgentMarkdown(
      `---
title: "Calendar"
description: "Month and week views."
order: 4
faq:
  - question: "Hi"
    answer: "There"
---

# Calendar

See [pairing](/docs/getting-started/pairing/).
`,
      site,
    );
    assert.match(markdown, /^---\ntitle: "Calendar"\ndescription: "Month and week views\."\n---\n/);
    assert.doesNotMatch(markdown, /order:/);
    assert.doesNotMatch(markdown, /question:/);
    assert.match(markdown, /https:\/\/docs\.example\/docs\/getting-started\/pairing\//);
    assert.doesNotMatch(markdown, /\]\(\/docs\//);
  });

  it('turns callouts into blockquotes and leaves fenced code alone', () => {
    const markdown = toAgentMarkdown(
      `---
title: "Voice"
description: "Talk to the wall."
---

:::caution[Upgrading to 1.62.6 or later]
See [pairing](/docs/getting-started/pairing/#access-tokens-for-automations).

\`\`\`yaml
beacon_token: "Bearer <token>"
\`\`\`
:::

\`\`\`bash
curl ](/docs/hidden/) <token>
\`\`\`

import { secret } from './config';
`,
      site,
    );
    assert.match(markdown, /> \*\*Upgrading to 1\.62\.6 or later\*\*/);
    assert.match(markdown, /> See \[pairing\]\(https:\/\/docs\.example\/docs\/getting-started\/pairing\/#access-tokens-for-automations\)/);
    assert.match(markdown, /Bearer <token>/);
    assert.ok(markdown.includes('curl ](/docs/hidden/) <token>'));
    assert.doesNotMatch(markdown, /docs\.example\/docs\/hidden/);
    assert.doesNotMatch(markdown, /^import /m);
  });

  it('flattens MDX components and keeps prose angle brackets', () => {
    const markdown = toAgentMarkdown(
      `---
title: "Components"
description: "Degraded."
---

import Widget from '../Widget.astro';

<Aside type="caution" title="Heads up">
Do not forward <port>.
</Aside>

<Tabs>
  <TabItem label="npm">
  Run npm.
  </TabItem>
  <TabItem label="yarn">
  Run yarn.
  </TabItem>
</Tabs>

<LinkCard title="Installation" href="/docs/getting-started/installation/" description="Install Beacon." />

The header is \`Authorization: Bearer <token>\`.
`,
      site,
    );
    assert.match(markdown, /> \*\*Heads up\*\*/);
    assert.match(markdown, /> Do not forward <port>\./);
    assert.match(markdown, /### npm/);
    assert.match(markdown, /### yarn/);
    assert.match(markdown, /\[Installation\]\(https:\/\/docs\.example\/docs\/getting-started\/installation\/\): Install Beacon\./);
    assert.match(markdown, /Bearer <token>/);
    assert.doesNotMatch(markdown, /<Aside/);
    assert.doesNotMatch(markdown, /<Tabs/);
    assert.doesNotMatch(markdown, /^import /m);
  });

  it('keeps the current install-with-ai-assistant wording', () => {
    const source = readFileSync(
      path.join(here, '../content/docs/getting-started/install-with-ai-assistant.mdx'),
      'utf8',
    );
    const markdown = toAgentMarkdown(source, site);
    assert.match(markdown, /title: "Install Beacon with an AI assistant"/);
    assert.match(markdown, /Full page: \[Meta Portal\]\(https:\/\/docs\.example\/docs\/getting-started\/portal\/\)\./);
    assert.match(markdown, /adb install -r beacon-vX\.Y\.Z\.apk/);
    assert.match(
      markdown,
      /turn \*\*ADB Enabled\*\* off and back on while the cable is still connected/,
    );
    assert.match(
      markdown,
      /https:\/\/docs\.example\/docs\/getting-started\/installation\/#installation-method-1-home-assistant-add-on-recommended/,
    );
    assert.match(markdown, /https:\/\/github\.com\/asachs01\/beacon/);
    assert.doesNotMatch(markdown, /docs\.example\/github\.com/);
    assert.match(markdown, /HA_URL=http:\/\/YOUR_HA_IP:8123/);
    assert.doesNotMatch(markdown, /\]\(\/docs\//);
  });
});
