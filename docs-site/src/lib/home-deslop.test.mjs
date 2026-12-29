import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assertHomeDeslopClean,
  findViolationsInCss,
  findViolationsInText,
  gradientHasMultipleColors,
  stripNonVisibleHtml,
} from './home-deslop.mjs';

describe('home deslop helpers', () => {
  it('strips script, style, and code before scanning visible text', () => {
    const html = `
      <html><body>
        <p>Install Beacon</p>
        <script>const x = "secure private encrypted · | 01 Skylight";</script>
        <style>.x { text-transform: uppercase; }</style>
        <code>secure | private</code>
      </body></html>
    `;
    const visible = stripNonVisibleHtml(html);
    assert.match(visible, /Install Beacon/);
    assert.doesNotMatch(visible, /secure/);
    assert.equal(findViolationsInText(visible, 'sample').length, 0);
  });

  it('flags middle-dot separators, bare Skylight, and banned words', () => {
    const dirty = 'MIT · Docker Skylight secure private';
    const findings = findViolationsInText(dirty, 'sample');
    assert.ok(findings.some((f) => f.includes('middle-dot')));
    assert.ok(findings.some((f) => f.includes('bare "Skylight"')));
    assert.ok(findings.some((f) => f.includes('banned marketing word')));
    assert.equal(findViolationsInText('Skylight Calendar alternative', 'ok').length, 0);
  });

  it('zero-padded steps: fails on standalone 01, passes on v1.05', () => {
    const fail = findViolationsInText('Step 01 Install', 'steps');
    assert.ok(
      fail.some((f) => f.includes('zero-padded')),
      'standalone 01 should fail',
    );
    assert.ok(
      findViolationsInText('01', 'bare').some((f) => f.includes('zero-padded')),
      'bare 01 should fail',
    );

    assert.equal(
      findViolationsInText('Beacon v1.05 release notes', 'version').length,
      0,
      'v1.05 should pass',
    );
    assert.equal(
      findViolationsInText('https://github.com/asachs01/beacon', 'url').length,
      0,
      'asachs01 URL should pass',
    );
  });

  it('gradients: same-color / device-chrome pass; multi-color decorative fails', () => {
    assert.equal(
      gradientHasMultipleColors('#0f172a, #0f172a 100%'),
      false,
      'same-color stops are not multi-color',
    );
    assert.equal(
      gradientHasMultipleColors('#0f172a 0%, #1a2336 100%'),
      true,
      'distinct color stops are multi-color',
    );

    const sameColorFill = `
      .home-hero {
        background: linear-gradient(180deg, #0f172a 0%, #0f172a 100%);
      }
    `;
    assert.equal(
      findViolationsInCss(sameColorFill, 'same-color').length,
      0,
      'same-color gradient fill should pass',
    );

    const deviceChrome = `
      .product-showcase__bezel {
        background: linear-gradient(165deg, #1a2336 0%, #0f172a 55%, #151c2c 100%);
      }
    `;
    assert.equal(
      findViolationsInCss(deviceChrome, 'device-chrome').length,
      0,
      'device-chrome multi-stop fill should pass via allowlist',
    );

    const decorativeLinear = `
      .home-cta {
        background: linear-gradient(180deg, #ffe8c0 0%, #ffffff 100%);
      }
    `;
    const linearFindings = findViolationsInCss(decorativeLinear, 'decor-linear');
    assert.ok(
      linearFindings.some((f) => f.includes('linear-gradient')),
      'multi-color decorative linear-gradient should fail',
    );

    const decorativeRadial = `
      .home-hero::before {
        background: radial-gradient(ellipse at top, orange, transparent);
      }
    `;
    const radialFindings = findViolationsInCss(decorativeRadial, 'decor-radial');
    assert.ok(
      radialFindings.some((f) => f.includes('radial-gradient')),
      'multi-color decorative radial-gradient should fail',
    );
  });
});

describe('home marketing surface', () => {
  it('passes the deslop audit for source (and dist/index.html when built)', () => {
    assert.doesNotThrow(() => assertHomeDeslopClean());
  });
});
