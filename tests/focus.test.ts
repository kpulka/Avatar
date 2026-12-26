// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { placeFocus } from '../src/ui/shared/focus';

const at = (selector: string): HTMLElement => document.querySelector(selector) as HTMLElement;

describe('placeFocus', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <div class="user-dock" tabindex="-1"><button class="wanted">A</button></div>
      <div class="conn-error hidden"><button class="retry">B</button></div>
      <button class="btn-exit-presentation hidden">C</button>`;
  });
  afterEach(() => {
    document.body.className = '';
  });
  const present = (): void => {
    document.body.classList.add('presentation-mode');
    at('.btn-exit-presentation').classList.remove('hidden');
  };

  it('a usable element gets the focus', () => {
    placeFocus(at('.wanted'));
    expect(document.activeElement).toBe(at('.wanted'));
  });

  it.each<[string, (wanted: HTMLElement) => void]>([
    ['hidden', (wanted) => wanted.classList.add('hidden')],
    ['disabled', (wanted) => wanted.setAttribute('disabled', '')],
    ['removed', (wanted) => wanted.remove()],
  ])('instead of a %s one the dock gets it, in presentation mode "Show controls"', (_name, spoil) => {
    const wanted = at('.wanted');
    spoil(wanted);
    placeFocus(wanted);
    expect(document.activeElement).toBe(at('.user-dock'));

    present();
    placeFocus(wanted);
    expect(document.activeElement).toBe(at('.btn-exit-presentation'));
  });

  it('in presentation mode a visible banner comes before "Show controls"', () => {
    present();
    at('.conn-error').classList.remove('hidden');
    placeFocus();
    expect(document.activeElement).toBe(at('.retry'));
  });

  it('does nothing when nothing can take it', () => {
    at('.wanted').focus();
    at('.user-dock').classList.add('hidden');
    placeFocus();
    expect(document.activeElement).toBe(at('.wanted'));
  });
});
