/**
 * "Session" panel (Phase 11, 11-04): agent, volume, telemetry, settings locks,
 * profile export/import, the test of interruptions, the recorder of a call. Microphone device selection lives in user settings (11-06).
 */
import { PanelContext, PanelDefinition, PanelHandle } from '../panel-registry';
import { el, uid } from '../../shared/dom';
import { showLock } from '../../shared/setting-controls';
import { t } from '../../../app/copy';
import type { RecorderService } from '../../../app/app-types';
import type { LockableKey } from '../../../app/store/settings-schema';

function saveFile(content: Blob, name: string): void {
  const link = el('a', { attrs: { download: name } });
  link.href = URL.createObjectURL(content);
  link.click();
  URL.revokeObjectURL(link.href);
}

/** The switch, the state and the button of the recorder. */
function createRecorderSection(recorder: RecorderService, onError: (error: Error) => void): PanelHandle & { root: HTMLElement } {
  const record = el('input', { type: 'checkbox' });
  record.addEventListener('change', () => recorder.setArmed(record.checked));
  const noSound = el('input', { type: 'checkbox' });
  noSound.addEventListener('change', () => recorder.setLeaveOutSound(noSound.checked));
  const status = el('strong', { role: 'status' });
  const save = el('button', { className: 'btn btn-small btn-secondary', type: 'button', text: t('session.recordSave') });
  save.addEventListener('click', () => {
    const file = recorder.getFile();
    if (!file) return;
    try {
      saveFile(file, file.name);
    } catch (error) {
      onError(error as Error);
    }
  });
  const render = (): void => {
    const { phase, leaveOutSound, hasFile, limit } = recorder.getState();
    record.checked = phase !== 'off';
    noSound.checked = leaveOutSound;
    noSound.disabled = phase === 'recording';
    save.disabled = !hasFile;
    if (phase === 'recording') status.textContent = t('session.recordRunning');
    else if (phase === 'armed') status.textContent = t('session.recordArmed');
    else if (limit) status.textContent = t(limit === 'time' ? 'session.recordLimitTime' : 'session.recordLimitSize');
    else status.textContent = t(hasFile ? 'session.recordReady' : 'session.recordOff');
  };
  render();
  const root = el('div', { className: 'drawer-section' }, [
    el('span', { className: 'section-title', text: t('session.recorderTitle') }),
    el('p', { className: 'drawer-subtitle', text: t('session.recorderNotice') }),
    el('label', { className: 'engine-toggle' }, [record, el('span', { text: t('session.recordNext') })]),
    el('label', { className: 'engine-toggle' }, [noSound, el('span', { text: t('session.recordNoSound') })]),
    status,
    save,
  ]);
  return { root, destroy: recorder.onChange(render) };
}

/** `reload` is injected in tests. */
export function createSessionPanel({ reload = () => window.location.reload() }: { reload?: () => void } = {}): PanelDefinition {
  return {
    id: 'session',
    title: t('panel.title.session'),
    icon: 'chart',
    visibleIn: 'studio',
    region: 'right',
    mount(ctx: PanelContext): PanelHandle {
      const { store, services, ui, container } = ctx;
      const root = el('div', { className: 'panel panel-session' });

      // --- Agent
      const agent = services.conversation.getAgent();
      const isAgentFixed = services.isFramed || agent.source === 'url'; // in a frame only the address counts
      const agentHint = el('p', { id: uid('agent-hint'), className: 'drawer-subtitle', text: t('settings.agentFromAddress') });
      const agentInput = el('input', {
        id: uid('agent'),
        className: 'text-input',
        type: 'text',
        placeholder: t('session.agentPlaceholder'),
        attrs: isAgentFixed ? { 'aria-describedby': agentHint.id } : {},
      });
      agentInput.value = agent.id;
      agentInput.readOnly = isAgentFixed;
      const agentSave = el('button', { className: 'btn btn-small btn-primary', type: 'button', text: t('session.agentSave') });
      agentSave.disabled = isAgentFixed;
      agentSave.addEventListener('click', () => {
        const value = agentInput.value.trim();
        if (!value) {
          ui.toast.show(t('session.agentEmptyError'), 'error');
          return;
        }
        if (store.setStudio('agentId', value)) ui.toast.show(t('session.agentSaved'), 'success');
        else ui.toast.show(t('settings.lockTooltip', { key: 'agentId' }), 'error');
      });

      // --- Volume + microphone
      const volumeValue = el('span', { text: `${Math.round(store.getEffective('volume') * 100)}%` });
      const volumeSlider = el('input', {
        id: uid('session-volume'),
        type: 'range',
        attrs: { min: '0', max: '1', step: '0.05' },
      });
      volumeSlider.value = String(store.getEffective('volume'));
      volumeSlider.addEventListener('input', () => {
        const value = parseFloat(volumeSlider.value);
        if (store.setUser('volume', value)) volumeValue.textContent = `${Math.round(value * 100)}%`;
      });
      const renderLock = (): void => showLock(store, volumeSlider, 'volume');
      renderLock();
      const unsubStore = store.subscribe(renderLock);

      // --- Telemetry
      const telemetryFields = {
        fps: el('strong', { text: '--' }),
        ttfb: el('strong', { text: t('session.ttfbIdle') }),
        bargeIn: el('strong', { text: '0' }),
        session: el('strong', { text: '00:00' }),
        align: el('strong', { text: t('session.alignIdle') }),
      };
      const telemetryGrid = el('div', { className: 'telemetry-grid' }, [
        el('span', {}, [el('span', { text: t('session.fpsLabel') }), telemetryFields.fps]),
        el('span', {}, [el('span', { text: t('session.ttfbLabel') }), telemetryFields.ttfb]),
        el('span', {}, [el('span', { text: t('session.bargeInLabel') }), telemetryFields.bargeIn]),
        el('span', {}, [el('span', { text: t('session.sessionLabel') }), telemetryFields.session]),
        el('span', {}, [telemetryFields.align]),
      ]);
      const telemetryTimer = window.setInterval(() => {
        const sample = services.telemetry.sample();
        telemetryFields.fps.textContent = String(sample.fps);
        telemetryFields.ttfb.textContent = sample.ttfbMs !== null ? t('session.ttfbValue', { ms: sample.ttfbMs }) : t('session.ttfbIdle');
        telemetryFields.bargeIn.textContent = String(sample.bargeInCount);
        telemetryFields.session.textContent = sample.session;
        telemetryFields.align.textContent =
          sample.align.fallback === 0
            ? t('session.alignEl', { count: sample.align.elevenlabs })
            : t('session.alignFallback', { el: sample.align.elevenlabs, fb: sample.align.fallback });
      }, 1000);

      // --- Settings locks for the user
      const locksSection = el('div', { className: 'locks-list' });
      const locks: Array<{ key: LockableKey; label: string }> = [
        { key: 'volume', label: t('session.lock.volume') },
        { key: 'theme', label: t('session.lock.theme') },
        { key: 'scenePreset', label: t('session.lock.scenePreset') },
        { key: 'animationSource', label: t('session.lock.animationSource') },
        { key: 'uiMode', label: t('session.lock.uiMode') },
      ];
      for (const { key, label } of locks) {
        const checkbox = el('input', { type: 'checkbox' });
        checkbox.checked = store.isLocked(key);
        checkbox.addEventListener('change', () => store.setLock(key, checkbox.checked));
        locksSection.append(el('label', { className: 'engine-toggle' }, [checkbox, el('span', { text: label })]));
      }

      // --- Profile: export/import
      const exportButton = el('button', { className: 'btn btn-small btn-secondary', type: 'button', text: t('session.exportProfile') });
      exportButton.addEventListener('click', () => {
        const json = store.exportProfile();
        try {
          const blob = new Blob([json], { type: 'application/json' });
          saveFile(blob, 'avatar-profile.json');
          ui.toast.show(t('session.exported'), 'success');
        } catch (error) {
          ui.toast.show(t('session.exportFailed', { message: (error as Error).message }), 'error');
        }
      });

      const importInput = el('input', { type: 'file', attrs: { accept: '.json,application/json' } });
      // Keyboard users go through the visible button; the native input stays out of the tab order / a11y tree.
      importInput.classList.add('hidden');
      importInput.tabIndex = -1;
      importInput.setAttribute('aria-hidden', 'true');
      // eslint-disable-next-line @typescript-eslint/no-misused-promises -- async DOM event handler: the browser ignores the returned promise
      importInput.addEventListener('change', async () => {
        const file = importInput.files?.[0];
        importInput.value = '';
        if (!file) return;
        try {
          const text = await file.text();
          const result = store.importProfile(text);
          if (result.ok) {
            ui.toast.show(t('session.imported'), 'success');
            // The face, the panels and the lip-sync engine copy the settings when the page starts.
            reload();
          } else {
            ui.toast.show(result.error ?? t('session.importRejected'), 'error');
          }
        } catch (error) {
          ui.toast.show(t('session.importFailed', { message: (error as Error).message }), 'error');
        }
      });
      const importButton = el('button', { className: 'btn btn-small btn-secondary', type: 'button', text: t('session.importProfile') });
      importButton.addEventListener('click', () => importInput.click());

      const stressButton = el('button', { className: 'btn btn-small', type: 'button', text: t('session.stress') });
      stressButton.addEventListener('click', () => {
        void services.samples.stress();
      });

      const recorderSection =
        services.recorder &&
        createRecorderSection(services.recorder, ({ message }) => ui.toast.show(t('session.exportFailed', { message }), 'error'));

      root.append(
        el('div', { className: 'drawer-section' }, [
          el('label', { className: 'section-title', text: t('session.agentTitle'), attrs: { for: agentInput.id } }),
          agentInput,
          ...(isAgentFixed ? [agentHint] : []),
          agentSave,
        ]),
        el('div', { className: 'drawer-section' }, [
          el('span', { className: 'section-title', text: t('session.audioTitle') }),
          el('label', { attrs: { for: volumeSlider.id } }, [el('span', { text: t('settings.volumeLabel') }), volumeValue]),
          volumeSlider,
          el('p', { className: 'drawer-subtitle', text: t('session.micInUserSettings') }),
        ]),
        el('div', { className: 'drawer-section' }, [
          el('span', { className: 'section-title', text: t('session.telemetryTitle') }),
          telemetryGrid,
          stressButton,
        ]),
        ...(recorderSection ? [recorderSection.root] : []),
        el('div', { className: 'drawer-section' }, [
          el('span', { className: 'section-title', text: t('session.locksTitle') }),
          locksSection,
        ]),
        el('div', { className: 'drawer-section' }, [
          el('span', { className: 'section-title', text: t('session.profileTitle') }),
          el('div', { className: 'panel-actions' }, [exportButton, importButton]),
          importInput,
        ])
      );
      container.append(root);

      return {
        destroy(): void {
          window.clearInterval(telemetryTimer);
          recorderSection?.destroy();
          unsubStore();
          root.remove();
        },
      };
    },
  };
}
