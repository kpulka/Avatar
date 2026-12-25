/**
 * Captions: the question of the visitor, then the answer, word by word. The panel shows only what `caption:line` tells
 * it (caption-timeline.ts). The visible text moves, so screen readers get each sentence once from a log of its own.
 * The setting `readAnswers` switches that log off, for who does not want it read over the voice.
 */
import { PanelContext, PanelDefinition, PanelHandle } from '../studio/panel-registry';
import { el } from '../shared/dom';
import { t } from '../../app/copy';

const LOG_ENTRIES = 50;
/** End of a sentence, with a closing quote or bracket, before a blank or the end of the text. */
const SENTENCE_END = /[.!?…]+["'”’»)\]]*(?=\s|$)/g;

export function createCaptions(): PanelDefinition {
  return {
    id: 'captions',
    title: t('panel.title.captions'),
    icon: '',
    visibleIn: 'user',
    mount(ctx: PanelContext): PanelHandle {
      const { events, store, container } = ctx;
      const createLine = (className: string, tag: string, text: HTMLElement): HTMLElement =>
        el('p', { className: `transcript-line ${className} hidden` }, [el('span', { className: 'speaker-tag', text: tag }), text]);
      const userText = el('span', { className: 'transcript-text' });
      const userLine = createLine('user-line', t('captions.you'), userText);
      const spoken = el('span', { className: 'caption-spoken' });
      const pending = el('span', { className: 'caption-pending' });
      const agentText = el('span', { className: 'transcript-text' }, [spoken, pending]);
      const agentLine = createLine('agent-line', t('captions.agent'), agentText);
      const root = el('div', { className: 'cinema-captions user-captions hidden' }, [
        el('div', { className: 'transcript-box', attrs: { 'aria-hidden': 'true' } }, [userLine, agentLine]),
      ]);
      const log = el('div', { className: 'sr-only', role: 'log', ariaLabel: t('captions.regionAria'), attrs: { 'aria-live': 'polite' } });
      container.append(root, log);

      const show = (line: HTMLElement | null): void => {
        userLine.classList.toggle('hidden', line !== userLine);
        agentLine.classList.toggle('hidden', line !== agentLine);
        root.classList.toggle('hidden', line === null);
      };
      const isShown = (line: HTMLElement): boolean => !line.classList.contains('hidden');

      const isRead = (): boolean => store.getEffective<boolean>('readAnswers');
      const applySetting = (): void => {
        log.setAttribute('aria-live', isRead() ? 'polite' : 'off');
        if (!isRead()) log.replaceChildren();
      };
      applySetting();

      const write = (speaker: string, text: string): void => {
        if (!isRead()) return;
        log.append(el('p', { text: `${speaker}: ${text}` }));
        if (log.childElementCount > LOG_ENTRIES) log.firstElementChild?.remove();
      };
      /** What was heard of the present answer, and how much of it stands in the log. */
      let heard = '';
      let written = 0;
      const writeUpTo = (end: number): void => {
        const text = heard.slice(written, end).trim();
        if (text !== '') write(t('captions.agent'), text);
        written = end;
      };

      /** The error banner has the place of the captions on a small screen: the rest of this answer is only heard. */
      let isCovered = false;

      const unsubs = [
        store.subscribe(applySetting),
        events.on('transcript:user', (text) => {
          write(t('captions.you'), text);
          userText.textContent = text;
          show(userLine);
          userText.scrollTop = userText.scrollHeight;
        }),
        events.on('caption:line', (line) => {
          if (line === null) {
            writeUpTo(heard.length);
            heard = '';
            written = 0;
            isCovered = false;
            if (isShown(agentLine)) show(null);
            return;
          }
          heard = line.text.slice(0, line.spokenChars);
          // One event can cross several sentences: a hidden tab has no frames.
          for (const { index, 0: mark } of line.text.matchAll(SENTENCE_END)) {
            const end = index + mark.length;
            if (end > heard.length) break;
            // "3." can become "3.50" while the answer goes on.
            if (end > written && !(line.isOpen && end === line.text.length)) writeUpTo(end);
          }
          spoken.textContent = heard;
          pending.textContent = line.text.slice(line.spokenChars);
          if (isCovered) return;
          if (line.text === '') {
            show(null); // the question was answered, but nobody knows the words
            return;
          }
          show(agentLine);
          // The line of the present word in the middle, the one that was just heard above it.
          const lineHeight = parseFloat(getComputedStyle(agentText).lineHeight) || 0;
          agentText.scrollTop = Math.max(0, pending.offsetTop - lineHeight);
        }),
        events.on('voice:session', ({ phase }) => {
          if (phase === 'off' && isShown(userLine)) show(null);
        }),
        events.on('voice:error', () => {
          isCovered = isShown(agentLine);
          show(null);
        }),
        // S4: an interruption is acknowledged by a short flash on the answer (CSS, reduced-motion aware).
        events.on('speech:interruption', () => {
          agentLine.classList.remove('caption-flash');
          void agentLine.offsetWidth; // restart the animation on back-to-back interruptions
          agentLine.classList.add('caption-flash');
        }),
      ];

      return {
        destroy(): void {
          for (const unsub of unsubs) unsub();
          root.remove();
          log.remove();
        },
      };
    },
  };
}
