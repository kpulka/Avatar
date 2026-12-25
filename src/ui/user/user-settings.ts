/**
 * UserSettings (Phase 11, 11-06): gear in the user layer — volume, microphone (deviceId),
 * theme, scene preset. Locked keys (studio.locks) are disabled with a tooltip (UI-05).
 * The form is built when the dialog opens, so it shows the values and locks of that moment.
 */
import { PanelContext, PanelDefinition, PanelHandle } from '../studio/panel-registry';
import { el, uid } from '../shared/dom';
import { icon } from '../shared/icons';
import { t } from '../../app/copy';
import { chosenScene, showLock } from '../shared/setting-controls';
import { DEFAULT_SETTINGS } from '../../app/store/settings-schema';

export function createUserSettings(): PanelDefinition {
  return {
    id: 'user-settings',
    title: t('panel.title.settings'),
    icon: '',
    visibleIn: 'user',
    mount(ctx: PanelContext): PanelHandle {
      const { store, services, container, ui } = ctx;

      const gear = el(
        'button',
        {
          className: 'dock-icon-btn user-settings-btn',
          type: 'button',
          ariaLabel: t('settings.title'),
          title: t('settings.title'),
        },
        [icon('settings', 20)]
      );
      container.append(gear);

      /**
       * A build without an agent lets the visitor bring an own one. An agent in the address comes first, and the
       * field says so. In a frame an own one would not count at all.
       */
      function agentField(): HTMLElement[] {
        if (services.isFramed || DEFAULT_SETTINGS.studio.agentId !== '') return [];
        const agent = services.conversation.getAgent();
        const isFixed = agent.source === 'url';
        const hint = el('p', {
          id: uid('agent-hint'),
          className: 'drawer-subtitle',
          text: t(isFixed ? 'settings.agentFromAddress' : 'settings.agentIdHint'),
        });
        const input = el('input', {
          id: uid('own-agent'),
          className: 'text-input',
          type: 'text',
          placeholder: t('session.agentPlaceholder'),
          attrs: { autocomplete: 'off', spellcheck: 'false', 'aria-describedby': hint.id },
        });
        input.value = agent.id;
        input.readOnly = isFixed;
        if (!isFixed) input.addEventListener('change', () => store.setStudio('agentId', input.value.trim()));
        showLock(store, input, 'agentId');
        return [
          el('div', { className: 'form-group' }, [
            el('label', { text: t('settings.agentIdLabel'), attrs: { for: input.id } }),
            input,
            hint,
          ]),
        ];
      }

      /** Studio mode switch (15-06): routed through AppServices.uiMode, lock-respecting. */
      function studioRow(): HTMLElement[] {
        if (!services.uiMode.canOpenStudio()) return [];
        const studioToggle = el('input', { id: uid('studio-mode'), type: 'checkbox' });
        studioToggle.checked = services.uiMode.getMode() === 'studio';
        studioToggle.addEventListener('change', () => {
          services.uiMode.set(studioToggle.checked ? 'studio' : 'user');
          // The studio shell appears immediately: get the dialog out of the way.
          if (studioToggle.checked) ui.modal.close();
        });
        showLock(store, studioToggle, 'uiMode');
        return [
          el('div', { className: 'form-group settings-studio-row' }, [
            el('label', { className: 'engine-toggle', attrs: { for: studioToggle.id } }, [
              studioToggle,
              el('span', { text: t('settings.studioMode') }),
            ]),
            el('p', { className: 'drawer-subtitle', text: t('settings.studioModeHint') }),
          ]),
        ];
      }

      function buildForm(devices: Array<{ id: string; label: string }>): HTMLElement {
        const volumeValue = el('span', { text: `${Math.round(store.getEffective('volume') * 100)}%` });
        const volumeSlider = el('input', {
          id: uid('volume'),
          type: 'range',
          attrs: { min: '0', max: '1', step: '0.05' },
        });
        volumeSlider.value = String(store.getEffective('volume'));
        volumeSlider.addEventListener('input', () => {
          const value = parseFloat(volumeSlider.value);
          if (store.setUser('volume', value)) volumeValue.textContent = `${Math.round(value * 100)}%`;
        });
        showLock(store, volumeSlider, 'volume');

        const micSelect = el('select', { id: uid('mic'), className: 'engine-select' });
        micSelect.append(el('option', { value: '', text: t('settings.defaultDevice') }));
        for (const device of devices) {
          micSelect.append(el('option', { value: device.id, text: device.label }));
        }
        micSelect.value = store.getEffective('micDeviceId') ?? '';
        micSelect.addEventListener('change', () => {
          const deviceId = micSelect.value || null;
          if (store.setUser('micDeviceId', deviceId)) services.conversation.setInputDevice(deviceId);
        });
        showLock(store, micSelect, 'micDeviceId');

        const themeSelect = el('select', { id: uid('theme'), className: 'engine-select' });
        themeSelect.append(
          el('option', { value: 'dark', text: t('settings.themeDark') }),
          el('option', { value: 'light', text: t('settings.themeLight') })
        );
        themeSelect.value = store.getEffective('theme');
        themeSelect.addEventListener('change', () => {
          store.setUser('theme', themeSelect.value === 'light' ? 'light' : 'dark');
        });
        showLock(store, themeSelect, 'theme');

        const presetSelect = el('select', { id: uid('preset'), className: 'engine-select' });
        const availablePresets = services.scenePresets.list();
        if (availablePresets.length >= 2) {
          presetSelect.append(el('option', { value: '', text: t('settings.followTheme') }));
          for (const preset of availablePresets) {
            presetSelect.append(el('option', { value: preset.id, text: preset.label }));
          }
          presetSelect.value = chosenScene(ctx) ?? '';
          presetSelect.addEventListener('change', () => store.chooseScene(presetSelect.value || null));
          showLock(store, presetSelect, 'scenePreset');
        } else {
          presetSelect.disabled = true;
        }

        const readToggle = el('input', { id: uid('read-answers'), type: 'checkbox' });
        readToggle.checked = store.getEffective('readAnswers');
        readToggle.addEventListener('change', () => store.setUser('readAnswers', readToggle.checked));
        showLock(store, readToggle, 'readAnswers');

        return el('div', { className: 'user-settings-form' }, [
          el('div', { className: 'form-group' }, [
            el('label', { attrs: { for: volumeSlider.id } }, [el('span', { text: t('settings.volumeLabel') }), volumeValue]),
            volumeSlider,
          ]),
          el('div', { className: 'form-group' }, [el('label', { text: t('settings.micLabel'), attrs: { for: micSelect.id } }), micSelect]),
          el('div', { className: 'form-group' }, [
            el('label', { text: t('settings.themeLabel'), attrs: { for: themeSelect.id } }),
            themeSelect,
          ]),
          el('div', { className: 'form-group' }, [
            el('label', { text: t('settings.presetLabel'), attrs: { for: presetSelect.id } }),
            presetSelect,
          ]),
          el('div', { className: 'form-group' }, [
            el('label', { className: 'engine-toggle', attrs: { for: readToggle.id } }, [
              readToggle,
              el('span', { text: t('settings.readAnswers') }),
            ]),
          ]),
          ...agentField(),
          ...studioRow(),
        ]);
      }

      gear.addEventListener('click', () => {
        void services.conversation.listInputDevices().then((devices) => ui.modal.open(t('settings.title'), buildForm(devices)));
      });

      return {
        destroy(): void {
          gear.remove();
        },
      };
    },
  };
}
