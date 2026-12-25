/** What the visitor and an embedding page hear about the avatar: it loads, it is there, or it could not be loaded. */
import type { AppEvents } from './app-types';
import { t } from './copy';
import type { TypedEventBus } from './events';
import type { Scope } from './scope';
import type { EmbedBridge } from '../prod/embed-bridge';
import type { LoaderHandle } from '../ui/shared/loader';

export interface AvatarMessagesDeps {
  events: TypedEventBus<AppEvents>;
  loader: LoaderHandle;
  embedBridge: EmbedBridge;
}

/** Returns the function that announces a new load. */
export function createAvatarMessages({ events, loader, embedBridge }: AvatarMessagesDeps, scope: Scope): () => void {
  // True as soon as a load has ended, well or badly: a percentage that still arrives must not cover the result.
  let hasEnded = false;
  let hostToldReady = false;
  const { classList } = document.body;
  scope.add(() => classList.remove('avatar-ready', 'avatar-missing'));

  scope.add(
    events.on('avatar:loaded', () => {
      hasEnded = true;
      loader.hide();
      classList.remove('avatar-missing');
      classList.add('avatar-ready'); // until then the style sheet hides the empty stage
      if (hostToldReady) return;
      hostToldReady = true;
      embedBridge.notifyReady();
    })
  );
  scope.add(
    events.on('avatar:progress', ({ fraction }) => {
      if (hasEnded) return;
      if (fraction === null) loader.show(t('loader.avatar'));
      // The file is here, but preparing it takes a few seconds more: "100%" would look like a page that hangs.
      else if (fraction >= 1) loader.show(t('loader.avatarPreparing'));
      else loader.show(t('loader.avatarProgress', { percent: Math.round(fraction * 100) }));
    })
  );
  // S1: the loader stays as an error with "Try again". The class takes the dock away: nobody talks to an empty stage.
  scope.add(
    events.on('avatar:error', () => {
      hasEnded = true;
      const sentence = t('errors.avatarBody');
      loader.error(sentence);
      classList.add('avatar-missing');
      embedBridge.notifyError('avatar-missing', sentence, sentence);
    })
  );

  return () => {
    hasEnded = false;
    loader.show(t('loader.avatar'));
  };
}
