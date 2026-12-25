/**
 * What the form of the visitor and the panels of the Studio show in the same way: a locked setting, the chosen scene.
 */
import type { AppServices } from '../../app/app-types';
import { t } from '../../app/copy';
import type { LockableKey } from '../../app/store/settings-schema';
import type { SettingsStore } from '../../app/store/settings-store';

/** A locked setting cannot be changed, and its control says why. */
export function showLock(store: SettingsStore, control: HTMLInputElement | HTMLSelectElement, key: LockableKey): void {
  const isLocked = store.isLocked(key);
  control.disabled = isLocked;
  control.title = isLocked ? t('settings.lockTooltip', { key }) : '';
}

/** The scene that was chosen by hand, or null while the scene follows the theme. */
export function chosenScene({ store, services }: { store: SettingsStore; services: AppServices }): string | null {
  return store.getEffective('scenePresetManual') ? services.scenePresets.getCurrentId() : null;
}
