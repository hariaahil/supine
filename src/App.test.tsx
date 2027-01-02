// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import App from './App';

describe('animation editor controls', () => {
  beforeEach(() => {
    localStorage.clear();
    const canvas = document.createElement('canvas');
    const gradient = { addColorStop: vi.fn() };
    const context = {
      canvas,
      clearRect: vi.fn(),
      createLinearGradient: vi.fn(() => gradient),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      ellipse: vi.fn(),
      roundRect: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      stroke: vi.fn(),
      save: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      restore: vi.fn(),
      fillText: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('adds a keyframe at the playhead and edits its transform', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'INSPECTOR' }));
    fireEvent.click(screen.getByRole('button', { name: 'Monkey hero' }));
    fireEvent.click(screen.getByRole('button', { name: /Add keyframe at playhead/i }));

    const keyframeCount = screen.getByText('Keyframes').parentElement;
    expect(keyframeCount?.textContent).toContain('1');
    expect(screen.getByRole('button', { name: '0.00s' })).toBeTruthy();

    const scale = screen.getByLabelText('Scale') as HTMLInputElement;
    fireEvent.change(scale, { target: { value: '1.5' } });
    expect((screen.getByLabelText('Scale') as HTMLInputElement).value).toBe('1.5');
    expect(screen.getByText('Keyframes').parentElement?.textContent).toContain('1');
  });
});
