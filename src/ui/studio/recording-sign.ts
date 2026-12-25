import type { RecorderService } from '../../app/app-types';
import { t } from '../../app/copy';
import { el } from '../shared/dom';

/**
 * Says that the call is being recorded, for as long as it is. It stands in the chip and in the head of the Studio, because
 * on a phone the open Studio covers the chip. Returns nothing where no recorder exists.
 */
export function createRecordingSign(recorder: RecorderService | null | undefined): { root: HTMLElement; destroy(): void } | null {
  if (!recorder) return null;
  const root = el('span', { className: 'recording-sign', text: t('status.recording') });
  const render = (): void => void root.classList.toggle('hidden', recorder.getState().phase !== 'recording');
  render();
  return { root, destroy: recorder.onChange(render) };
}
