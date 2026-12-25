/**
 * Compare panel of the Studio: the switch LIVE | A2F from the source registry and "Compare A/B" with track chips,
 * a cancel button and a blind mode that hides the order until it is asked for.
 *
 * Everything rides on the existing `compare:state/result/cancelled` events and `CompareService`.
 */
import { PanelContext, PanelDefinition, PanelHandle } from '../panel-registry';
import { el } from '../../shared/dom';
import { CompareResultEvent } from '../../../app/app-types';
import { t } from '../../../app/copy';
import { placeFocus } from '../../shared/focus';

/** Compare states in which a run is in flight (cancel is offered). */
const RUNNING_STATES = new Set(['ready', 'predicting', 'playing-a', 'playing-b']);

const A2F_PROBE_TIMEOUT_MS = 1500;

const COMPARE_RECHECK_MS = 500;

export function createComparePanel(): PanelDefinition {
  return {
    id: 'compare',
    title: t('panel.title.compare'),
    icon: 'columns',
    visibleIn: 'studio',
    region: 'right',
    mount(ctx: PanelContext): PanelHandle {
      const { events, services, container, ui, store } = ctx;

      // --- Source segment (from the registry — F10 adds a2f-cloud without changes here)
      const segment = el('div', { className: 'algo-segment', attrs: { role: 'group', 'aria-label': t('algo.segmentAria') } });
      const segmentButtons = new Map<string, HTMLButtonElement>();
      for (const spec of services.animationSources.list()) {
        const button = el('button', {
          className: 'segment-btn',
          type: 'button',
          text: spec.short,
          title: spec.label,
        });
        button.addEventListener('click', () => {
          spec.apply({ setSource: (mode) => services.animation.setSource(mode) });
        });
        segmentButtons.set(spec.id, button);
        segment.append(button);
      }

      const refreshSegment = (): void => {
        const current = services.animation.getSource();
        const short = current === 'frames' ? t('algo.nameA2f') : t('algo.nameLive');
        for (const [id, button] of segmentButtons) {
          const spec = services.animationSources.get(id);
          button.classList.toggle('active', spec?.short === short);
        }
      };
      refreshSegment();

      // --- A2F availability (S13): enabled until a comparison has failed; the probe never blocks a compare attempt.
      // Nothing is asked when the page loads: few visitors compare, and a production build blocks the address.
      const a2fButtons = [...segmentButtons.entries()].filter(([id]) => services.animationSources.get(id)?.short === t('algo.nameA2f'));
      const probeA2fAlive = async (): Promise<boolean> => {
        if (typeof fetch !== 'function') return true;
        const base = String(store.getEffective<string>('a2fUrl') ?? '').replace(/\/$/, '');
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), A2F_PROBE_TIMEOUT_MS);
        try {
          // no-cors: any reachable server resolves (opaque response), only network failure rejects.
          await fetch(`${base}/status`, { method: 'HEAD', mode: 'no-cors', signal: controller.signal });
          return true;
        } catch {
          return false;
        } finally {
          window.clearTimeout(timer);
        }
      };
      /** Number of the latest news about the server. A check that ends after newer news means nothing. */
      let news = 0;
      const setA2fAvailable = (available: boolean): void => {
        for (const [id, button] of a2fButtons) {
          const unavailable = !available && !button.classList.contains('active');
          button.disabled = unavailable;
          button.title = unavailable ? t('algo.a2fUnavailable') : (services.animationSources.get(id)?.label ?? '');
          button.classList.toggle('unavailable', unavailable);
        }
      };

      // --- Compare A/B
      const compareButton = el('button', { className: 'btn btn-small', type: 'button', text: t('algo.compare') });
      compareButton.addEventListener('click', () => {
        void services.compare.run({ blind: blindToggle.checked });
      });

      const blindLabel = el('span', { text: t('algo.blind') });
      const blindToggle = el('input', { type: 'checkbox' });
      const blindRow = el('label', { className: 'engine-toggle' }, [blindToggle, blindLabel]);

      // Track chips: rendered per registry source (two today), labelled A / B; read-only indicators
      const chipSlots = [t('compare.trackA'), t('compare.trackB')];
      const chipSlot = (index: number): string => chipSlots[index] ?? '';
      const chips: HTMLElement[] = services.animationSources
        .list()
        .slice(0, 2)
        .map((_, index) => el('span', { className: 'compare-chip', text: chipSlot(index) }));
      const tracks = el(
        'div',
        { className: 'compare-tracks hidden', attrs: { role: 'group', 'aria-label': t('compare.trackAria') } },
        chips
      );
      const cancelButton = el('button', {
        className: 'btn btn-small btn-secondary compare-cancel hidden',
        type: 'button',
        text: t('compare.cancel'),
      });
      cancelButton.addEventListener('click', () => services.compare.cancel());
      const revealButton = el('button', {
        className: 'btn btn-small btn-secondary compare-reveal hidden',
        type: 'button',
        text: t('compare.reveal'),
      });

      const statusLine = el('p', {
        className: 'drawer-subtitle algo-status',
        role: 'status',
        attrs: { 'aria-live': 'polite', tabindex: '-1' }, // holds the focus while Compare is not ready yet
      });

      let lastResult: CompareResultEvent | null = null;

      const sourceName = (kind: 'live' | 'a2f'): string => (kind === 'live' ? t('algo.nameLive') : t('algo.nameA2f'));

      const renderResultLine = (result: CompareResultEvent): void => {
        const parts: string[] = [];
        parts.push(t('algo.resultOrder', { order: result.order[0] === 'live' ? t('algo.orderLiveFirst') : t('algo.orderA2fFirst') }));
        if (result.a2f.predictMs !== undefined) parts.push(t('algo.resultPredictMs', { ms: result.a2f.predictMs }));
        if (result.a2f.frames !== undefined) parts.push(t('algo.resultFrames', { frames: result.a2f.frames }));
        statusLine.textContent = t('algo.result', { details: parts.join(' · ') });
      };

      const labelChips = (result: CompareResultEvent): void => {
        result.order.forEach((kind, index) => {
          const chip = chips[index];
          if (chip) chip.textContent = t('compare.chipRevealed', { track: chipSlot(index), source: sourceName(kind) });
        });
      };

      const resetChips = (): void => {
        chips.forEach((chip, index) => {
          chip.textContent = chipSlot(index);
          chip.classList.remove('active');
          chip.removeAttribute('aria-current');
        });
      };

      const highlight = (activeIndex: number | null): void => {
        chips.forEach((chip, index) => {
          const active = index === activeIndex;
          chip.classList.toggle('active', active);
          if (active) chip.setAttribute('aria-current', 'true');
          else chip.removeAttribute('aria-current');
        });
      };

      /** Compare gets the focus back as soon as it can take it. */
      let owesFocus = false;
      /** A button that had the focus is gone: without this a keyboard user would start again at the top. */
      const returnFocus = (): void => {
        owesFocus = compareButton.disabled;
        placeFocus(owesFocus ? statusLine : compareButton);
      };

      revealButton.addEventListener('click', () => {
        if (!lastResult) return;
        const hadFocus = document.activeElement === revealButton;
        renderResultLine(lastResult);
        labelChips(lastResult);
        revealButton.classList.add('hidden');
        if (hadFocus) returnFocus();
      });

      // Writes the line only when it is empty or holds its own text: a result or an interruption must stay readable.
      const refreshCompare = (): void => {
        const can = services.compare.canCompare();
        // At the start of a run Cancel takes over.
        const losesFocus = !can && document.activeElement === compareButton && !cancelButton.classList.contains('hidden');
        compareButton.disabled = !can;
        if (losesFocus) placeFocus(cancelButton);
        if (can && owesFocus) {
          owesFocus = false;
          if (document.activeElement === statusLine) compareButton.focus(); // unless the visitor has moved on
        }
        if (can && statusLine.textContent === t('algo.empty')) {
          statusLine.textContent = '';
        } else if (!can && services.compare.getState() === 'idle' && statusLine.textContent === '') {
          statusLine.textContent = t('algo.empty');
        }
      };
      // The face, the sound and the buffer come to rest without an event.
      const recheck = window.setInterval(refreshCompare, COMPARE_RECHECK_MS);

      const unsubSource = events.on('animation:source', () => refreshSegment());
      const unsubMode = services.uiMode.onChange((mode) => {
        if (mode === 'user') services.compare.cancel(); // leaving the Studio only hides this panel
      });
      const unsubState = events.on('compare:state', (state) => {
        const current = ++news;
        const running = RUNNING_STATES.has(state);
        const cancelHadFocus = !running && document.activeElement === cancelButton;
        cancelButton.classList.toggle('hidden', !running);
        tracks.classList.toggle('hidden', !running && !lastResult);
        if (state === 'ready') {
          // A new run starts: the previous result / reveal / chip labels no longer apply.
          lastResult = null;
          revealButton.classList.add('hidden');
          resetChips();
        }
        if (state === 'predicting') {
          statusLine.textContent = t('algo.predicting');
          highlight(null);
        } else if (state === 'playing-a' || state === 'playing-b') {
          statusLine.textContent = state === 'playing-a' ? t('algo.playingA') : t('algo.playingB');
          highlight(state === 'playing-a' ? 0 : 1);
        } else {
          highlight(null);
          if (state === 'done') setA2fAvailable(true); // the server has just answered
          if (state === 'error') {
            statusLine.textContent = ''; // the toast has said what happened
            void probeA2fAlive().then((alive) => {
              if (current === news) setA2fAvailable(alive);
            });
          }
          refreshCompare();
          if (cancelHadFocus) returnFocus();
        }
      });
      const unsubResult = events.on('compare:result', (result: CompareResultEvent) => {
        lastResult = result;
        tracks.classList.remove('hidden');
        if (result.blind) {
          // Blind-safe: the order stays hidden until the user asks for it.
          statusLine.textContent = t('compare.blindDone');
          resetChips();
          revealButton.classList.remove('hidden');
        } else {
          renderResultLine(result);
          labelChips(result);
          revealButton.classList.add('hidden');
        }
        if (result.partial) {
          ui.toast.show(t('algo.partialWarning'), 'error');
        }
        refreshCompare();
      });
      const unsubCancelled = events.on('compare:cancelled', (reason) => {
        if (reason === 'user_interrupted') statusLine.textContent = t('algo.cancelledByTurn');
        else statusLine.textContent = t(reason === 'replaced' ? 'algo.cancelledBySpeech' : 'algo.cancelled');
        cancelButton.classList.add('hidden');
        highlight(null);
        refreshCompare();
      });

      const compareRow = el('div', { className: 'compare-actions' }, [compareButton, cancelButton, revealButton]);
      const root = el('div', { className: 'panel panel-compare' }, [
        el('section', { className: 'drawer-section' }, [segment, compareRow, tracks, blindRow, statusLine]),
      ]);
      container.append(root);
      refreshCompare();

      return {
        destroy(): void {
          news++;
          window.clearInterval(recheck);
          unsubSource();
          unsubMode();
          unsubState();
          unsubResult();
          unsubCancelled();
          services.compare.cancel(); // without this panel nobody could
          root.remove();
        },
      };
    },
  };
}
