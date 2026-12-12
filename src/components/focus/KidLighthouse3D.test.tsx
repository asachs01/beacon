import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { KidLighthouse3D } from './KidLighthouse3D';

describe('KidLighthouse3D', () => {
  it('renders the SVG lighthouse when WebGL is unavailable', () => {
    const { container } = render(<KidLighthouse3D progress={0.4} />);
    expect(container.querySelector('[data-lighthouse="svg"]')).toBeTruthy();
    expect(container.querySelector('.focus-beacon')).toBeTruthy();
    expect(container.querySelector('canvas')).toBeNull();
  });
});
