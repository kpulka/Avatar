/** The presentation mode hides the controls: H enters and leaves, Esc only leaves. */
import { t } from './copy';
import type { Scope } from './scope';
import { isEditableTarget } from './ui-mode';
import { el } from '../ui/shared/dom';
import { placeFocus } from '../ui/shared/focus';
import { icon } from '../ui/shared/icons';

export function createPresentationMode(host: HTMLElement, scope: Scope): void {
  const exitButton = el(
    'button',
    {
      className: 'btn-exit-presentation hidden',
      type: 'button',
      ariaLabel: t('presentation.showAria'),
    },
    [icon('eye'), el('span', { className: 'btn-label', text: t('presentation.show') })]
  );
  host.append(exitButton);
  scope.add(() => {
    exitButton.remove();
    document.body.classList.remove('presentation-mode');
  });

  let isOn = false;
  /** The control that had the focus when the mode began. */
  let focusBefore: Element | null = null;
  const set = (value: boolean): void => {
    const focused = document.activeElement === document.body ? null : document.activeElement; // before anything is hidden
    isOn = value;
    document.body.classList.toggle('presentation-mode', value);
    exitButton.classList.toggle('hidden', !value);
    if (value) {
      focusBefore = focused;
      if (focused) placeFocus(focused);
    } else if (focusBefore || focused === exitButton) {
      placeFocus(focusBefore);
      focusBefore = null;
    }
  };
  exitButton.addEventListener('click', () => set(false));

  scope.listen(window, 'keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isEditableTarget(event.target)) return;
    // A11: Esc belongs to an open dialog (native close) — it must not also end the presentation mode.
    if (document.querySelector('dialog[open]')) return;
    if (event.key === 'h' || event.key === 'H') set(!isOn);
    else if (event.key === 'Escape' && isOn) set(false);
  });
}
