/** Where the focus goes when the control that had it disappears. Without this it would fall back to the page. */

function isUsable(element: Element | null | undefined): element is HTMLElement {
  if (!(element instanceof HTMLElement) || !element.isConnected) return false;
  if (element.matches(':disabled') || element.closest('.hidden')) return false;
  // jsdom has no checkVisibility.
  return typeof element.checkVisibility !== 'function' || element.checkVisibility({ visibilityProperty: true });
}

/**
 * Focus for `wanted`, otherwise for `.user-dock`; in presentation mode for the button of `.conn-error`, otherwise for
 * `.btn-exit-presentation`. Takes the first one that a visitor can use; if there is none, it does nothing.
 */
export function placeFocus(wanted?: Element | null): void {
  const fallbacks = document.body.classList.contains('presentation-mode')
    ? ['.conn-error button', '.btn-exit-presentation']
    : ['.user-dock'];
  [wanted, ...fallbacks.map((selector) => document.querySelector(selector))].find(isUsable)?.focus();
}
