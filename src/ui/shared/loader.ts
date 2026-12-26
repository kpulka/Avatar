/**
 * Loader (Phase 11, 11-03; contract C-3 from Phase 15-03): floating progress indicator that never
 * blocks the canvas; has a busy state and an error state with an optional retry action. `hide()` clears both.
 * Screen readers do not read the moving text: a status region of its own says what began, once, then "Ready" or
 * what failed.
 */
import { el } from './dom';
import { t } from '../../app/copy';

export interface LoaderOptions {
  /** Retry action shown in the error state (omit for a message-only error). */
  onRetry?: () => void;
}

export interface LoaderHandle {
  show(text?: string): void;
  /** Swaps the spinner for an error marker (+ retry button when `onRetry` was supplied). */
  error(message: string): void;
  hide(): void;
  destroy(): void;
}

export function createLoader(container: HTMLElement, options: LoaderOptions = {}): LoaderHandle {
  const spinner = el('div', { className: 'spinner', attrs: { 'aria-hidden': 'true' } });
  const errorIcon = el('div', { className: 'loader-error-icon hidden', text: '!', attrs: { 'aria-hidden': 'true' } });
  const text = el('div', { className: 'loader-text', text: t('loader.default'), attrs: { 'aria-hidden': 'true' } });
  const retry = el('button', {
    className: 'btn btn-small btn-secondary loader-retry hidden',
    type: 'button',
    text: t('panel.retry'),
  });
  retry.addEventListener('click', () => options.onRetry?.());
  const node = el('div', { className: 'loader-overlay hidden' }, [spinner, errorIcon, text, retry]);
  // Always in the page and never hidden: a screen reader has to know the region before its text arrives.
  const spoken = el('div', { className: 'sr-only', role: 'status', attrs: { 'aria-live': 'polite' } });
  container.append(node, spoken);
  let isBusy = false;

  const setBusy = (): void => {
    node.classList.remove('loader-error');
    spinner.classList.remove('hidden');
    errorIcon.classList.add('hidden');
    retry.classList.add('hidden');
  };

  return {
    show(message = t('loader.model')): void {
      setBusy();
      text.textContent = message;
      node.classList.remove('hidden');
      if (!isBusy) spoken.textContent = message;
      isBusy = true;
    },
    error(message: string): void {
      node.classList.add('loader-error');
      spinner.classList.add('hidden');
      errorIcon.classList.remove('hidden');
      retry.classList.toggle('hidden', !options.onRetry);
      text.textContent = message;
      node.classList.remove('hidden');
      spoken.textContent = message;
      isBusy = false;
    },
    hide(): void {
      setBusy();
      node.classList.add('hidden');
      if (isBusy) spoken.textContent = t('loader.ready');
      isBusy = false;
    },
    destroy(): void {
      node.remove();
      spoken.remove();
    },
  };
}
