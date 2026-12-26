import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { TypedEventBus } from '../src/app/events';
import type { AppEvents } from '../src/app/app-types';
import { DEFAULT_AVATAR } from '../src/avatar/avatars';
import type { MetaPersonLoader } from '../src/avatar/meta-person-loader';
import { AppScene } from '../src/core/scene';
import { SceneController, type SceneControllerDeps } from '../src/features/scene-controller';
import type { LoadedAvatar } from '../src/types/avatar';
import { defined } from './helpers/defined';

// Building the real demo head takes too long for a test that plays hundreds of orders.
vi.mock('../src/avatar/test-avatar-generator', () => ({ createTestAvatar: () => head('demo') }));

/** The browser tools wait for this line, so it is part of the contract. */
const TRACE = '[Avatar] Successfully loaded the rigged MetaPerson avatar.glb model';
const LOADED_DEMO = ['loaded', 'Demo ARKit Avatar (52 shapes)'];
const LOADED_DEFAULT = ['loaded', DEFAULT_AVATAR.name];
const ERROR = ['error', { message: 'The 3D avatar could not be loaded. Please reload the page.' }];

let released: string[] = [];

/** A head of one box that notes when its geometry is released. */
function head(name: string): LoadedAvatar {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  mesh.geometry.addEventListener('dispose', () => released.push(name));
  const root = new THREE.Group().add(mesh);
  root.name = name;
  return { root, faceDriver: { listAvailableShapes: () => [] }, speechMeshes: [], morphTargetDictionary: {} } as unknown as LoadedAvatar;
}

type Compile = (root: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene) => Promise<unknown>;

/** A controller with a real stage; `reported` holds what the rest of the app hears from it. */
function createController(load: MetaPersonLoader['load'], compileAsync: Compile = async () => undefined) {
  const events = new TypedEventBus<AppEvents>();
  const reported: unknown[] = [];
  events.on('avatar:progress', (payload) => reported.push(['progress', payload]));
  events.on('avatar:loaded', ({ name }) => reported.push(['loaded', name]));
  events.on('avatar:error', (payload) => reported.push(['error', payload]));
  const onReplace = vi.fn();
  const scene = new AppScene();
  const headMicro = { reset: vi.fn(), update: vi.fn() };
  const gaze = { compute: vi.fn(), applyToEyeObjects: vi.fn() };
  const camera = {
    instance: { position: new THREE.Vector3() },
    controls: { target: new THREE.Vector3(), update: vi.fn() },
    update: vi.fn(),
  };
  const controller = new SceneController({
    events,
    scene,
    headMicro,
    gaze,
    onReplace,
    loader: { load },
    renderer: { instance: { capabilities: { getMaxAnisotropy: () => 1 } }, compile: compileAsync, render: vi.fn() },
    camera,
  } as unknown as SceneControllerDeps);
  return {
    controller,
    reported,
    scene,
    camera,
    headMicro,
    gaze,
    onReplace,
    onStage: () => scene.avatarContainer.children.map((child) => child.name),
  };
}

type Step =
  | 'start default'
  | 'default arrives'
  | 'default fails'
  | 'default compiled'
  | 'start file'
  | 'file arrives'
  | 'file fails'
  | 'file compiled'
  | 'start demo'
  | 'close';

/** Plays the steps one after the other, as the visitor and the network would. Without a step "compiled" that takes no time. */
async function play(steps: Step[]) {
  released = [];
  const ends = new Map<string, () => void>();
  const { controller, reported, onStage } = createController(
    (source) => {
      const name = source instanceof File ? 'file' : 'default';
      return new Promise((resolve, reject) => {
        ends.set(`${name} arrives`, () => resolve(head(name)));
        ends.set(`${name} fails`, () => reject(new Error(`the ${name} is broken`)));
      });
    },
    async ({ name }) => {
      const step = `${name} compiled`;
      if (steps.includes(step as Step)) await new Promise<void>((resolve) => ends.set(step, resolve));
    }
  );
  const starts: Partial<Record<Step, () => void>> = {
    'start default': () => controller.loadDefaultAvatar(),
    'start file': () => void controller.loadFile(new File([], 'picked.glb')).catch(() => reported.push('file rejected')),
    'start demo': () => controller.loadDemo(),
    close: () => controller.dispose(),
  };
  for (const step of steps) {
    // An avatar that comes too late is not compiled at all.
    (starts[step] ?? (step.endsWith('compiled') ? ends.get(step) : defined(ends.get(step), step)))?.();
    await new Promise((resolve) => setImmediate(resolve));
  }
  return { reported, onStage: onStage(), released };
}

/** Every way to mix the sequences without changing the order inside one of them. */
function orders(sequences: Step[][]): Step[][] {
  const mixed = sequences.flatMap((sequence, i) =>
    sequence
      .slice(0, 1)
      .flatMap((next) => orders(sequences.map((other, j) => (j === i ? other.slice(1) : other))).map((rest) => [next, ...rest]))
  );
  return mixed.length > 0 ? mixed : [[]];
}

describe('avatar loading', () => {
  beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports the share of the file that has arrived, never more than all of it', () => {
    const { controller, reported } = createController((_source, _scene, onProgress) => {
      onProgress?.(DEFAULT_AVATAR.sizeBytes / 2);
      onProgress?.(DEFAULT_AVATAR.sizeBytes * 3);
      return new Promise(() => undefined);
    });
    controller.loadDefaultAvatar();
    expect(reported).toEqual([
      ['progress', { fraction: 0.5 }],
      ['progress', { fraction: 1 }],
    ]);
  });

  it('an old load reports no percentage after another avatar was shown or the app has ended', () => {
    for (const overtake of ['loadDemo', 'dispose'] as const) {
      let arrived: (bytes: number) => void = () => undefined;
      const { controller, reported } = createController((_source, _scene, onProgress) => {
        arrived = defined(onProgress);
        return new Promise(() => undefined);
      });
      controller.loadDefaultAvatar();
      controller[overtake]();
      const before = reported.length;
      arrived(DEFAULT_AVATAR.sizeBytes / 2);
      expect(reported.slice(before), overtake).toEqual([]);
    }
  });

  it('dispose() takes the shown avatar off the stage and releases it', () => {
    released = [];
    const { controller, onStage } = createController(() => new Promise(() => undefined));
    controller.loadDemo();
    controller.dispose();
    expect(onStage()).toEqual([]);
    expect(released).toEqual(['demo']);
    expect(controller.getRoot()).toBeNull();
    expect(controller.getFaceDriver()).toBeNull();
    expect(controller.getAvatarInfo()).toBeNull();
  });

  it('A-4: says that an avatar is replaced while the old one still stands there; the first one replaces nobody', async () => {
    const { controller, onReplace, onStage } = createController(async () => head('file'));
    const seen: string[][] = [];
    onReplace.mockImplementation(() => seen.push(onStage()));
    await controller.loadFile(new File([], 'picked.glb'));
    expect(seen).toEqual([]);
    controller.loadDemo();
    expect(seen).toEqual([['file']]);
    expect(onStage()).toEqual(['demo']);
  });

  it('a missing avatar file is reported and not replaced', async () => {
    const { controller, reported, onStage } = createController(async (_source, _scene, onProgress) => {
      onProgress?.(DEFAULT_AVATAR.sizeBytes / 2);
      throw new Error('model failed');
    });
    controller.loadDefaultAvatar();
    await vi.waitFor(() => expect(reported).toHaveLength(2));
    expect(reported).toEqual([['progress', { fraction: 0.5 }], ERROR]);
    expect(onStage()).toEqual([]);
    expect(console.error).toHaveBeenCalledWith('[Avatar] The avatar file could not be loaded:', new Error('model failed'));
  });

  it('moves the eyes and the torso of the avatar that is on the stage', async () => {
    const avatar = head('default');
    const [torso, leftEye, rightEye] = ['Avatar_Torso', 'LeftEye', 'RightEye'].map((name) => {
      const part = new THREE.Object3D();
      part.name = name;
      avatar.root.add(part);
      return part;
    });
    const { controller, onStage, headMicro, gaze } = createController(async () => avatar);
    controller.loadDefaultAvatar();
    await vi.waitFor(() => expect(onStage()).toEqual(['default']));
    controller.update(0.016, 1000);
    expect(headMicro.update.mock.calls[0]?.[2]).toBe(torso);
    expect(gaze.applyToEyeObjects.mock.calls[0]?.[0]).toBe(leftEye);
    expect(gaze.applyToEyeObjects.mock.calls[0]?.[1]).toBe(rightEye);
  });

  it('the default avatar does not replace a head that was asked for later, and its failure is no news then', async () => {
    expect(await play(['start default', 'start demo', 'default arrives'])).toEqual({
      reported: [LOADED_DEMO],
      onStage: ['demo'],
      released: ['default'],
    });
    expect(console.debug).not.toHaveBeenCalled();
    expect(await play(['start default', 'start demo', 'default fails'])).toEqual({
      reported: [LOADED_DEMO],
      onStage: ['demo'],
      released: [],
    });
    expect(console.error).not.toHaveBeenCalled();
  });

  it('a broken file does not keep the default avatar away that is still loading', async () => {
    expect(await play(['start default', 'start file', 'file fails', 'default arrives'])).toEqual({
      reported: ['file rejected', LOADED_DEFAULT],
      onStage: ['default'],
      released: [],
    });
    expect(console.debug).toHaveBeenCalledWith(TRACE);
  });

  it('a load that ends after the application was closed changes nothing and reports nothing', async () => {
    expect(await play(['start default', 'close', 'default arrives'])).toEqual({ reported: [], onStage: [], released: ['default'] });
    expect(await play(['start default', 'close', 'default fails'])).toEqual({ reported: [], onStage: [], released: [] });
    expect(await play(['start file', 'close', 'file arrives'])).toEqual({ reported: [], onStage: [], released: ['file'] });
    expect(console.debug).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('in every order the stage shows the load that was started last among those that arrived, and the others are released', async () => {
    const defaultAvatar: Step[][] = [
      ['start default', 'default arrives'],
      ['start default', 'default fails'],
      ['start default', 'default fails', 'start default', 'default arrives'], // "Try again"
    ];
    const file: Step[][] = [
      ['start file', 'file arrives'],
      ['start file', 'file fails'],
    ];
    const played = defaultAvatar.flatMap((a) => file.flatMap((b) => orders([a, b, ['start demo']])));
    expect(played).toHaveLength(330);

    for (const steps of played) {
      const { onStage, released: thrownAway } = await play(steps);
      const arrived = ['default', 'file', 'demo']
        .filter((name) => name === 'demo' || steps.includes(`${name} arrives` as Step))
        .sort((a, b) => steps.lastIndexOf(`start ${a}` as Step) - steps.lastIndexOf(`start ${b}` as Step));
      expect(onStage, steps.join(', ')).toEqual(arrived.splice(-1));
      expect(thrownAway.sort(), steps.join(', ')).toEqual(arrived.sort());
    }
  });

  it('puts the camera in front of the face, 1.22 m away and a little above it', () => {
    const { controller, camera } = createController(() => new Promise(() => undefined));
    controller.loadDemo(); // a box of 1 m around the origin: the face is at 88 % of its height
    expect(controller.getFaceY()).toBeCloseTo(0.38);
    expect(camera.instance.position.toArray()).toEqual([0, expect.closeTo(0.41), 1.22]);
    expect(camera.controls.target.toArray()).toEqual([0, expect.closeTo(0.38), 0]);
  });

  describe('while the shaders of an avatar compile', () => {
    it('it is not on the stage and nobody hears of it; its final materials are compiled for the real stage', async () => {
      const avatar = head('default');
      const mesh = avatar.root.children[0] as THREE.Mesh;
      mesh.name = 'AvatarHead'; // skin: gets another material
      const original = mesh.material;
      let compiled: () => void = () => undefined;
      let materialAtCompile: unknown;
      const compile = vi.fn<Compile>(() => {
        materialAtCompile = mesh.material;
        return new Promise<void>((resolve) => (compiled = resolve));
      });
      const { controller, reported, onStage, camera, scene } = createController(async () => avatar, compile);
      controller.loadDefaultAvatar();
      await vi.waitFor(() => expect(compile).toHaveBeenCalledTimes(1));
      expect(compile).toHaveBeenCalledWith(avatar.root, camera.instance, scene.instance);
      expect([onStage(), reported, controller.getAvatarInfo()]).toEqual([[], [], null]);

      compiled();
      await vi.waitFor(() => expect(onStage()).toEqual(['default']));
      expect(reported).toEqual([LOADED_DEFAULT]);
      expect(materialAtCompile).not.toBe(original);
      expect(mesh.material).toBe(materialAtCompile);
    });

    it('a failure is only a warning: the avatar is shown all the same', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { controller, reported, onStage } = createController(
        async () => head('default'),
        () => Promise.reject(new Error('no compiler'))
      );
      controller.loadDefaultAvatar();
      await vi.waitFor(() => expect(onStage()).toEqual(['default']));
      expect(reported).toEqual([LOADED_DEFAULT]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(console.error).not.toHaveBeenCalled();
    });

    it('a newer load that fails does not throw the older one away', async () => {
      expect(await play(['start default', 'default arrives', 'start file', 'file fails', 'default compiled'])).toEqual({
        reported: ['file rejected', LOADED_DEFAULT],
        onStage: ['default'],
        released: [],
      });
    });

    it('a demo head or the end of the application wins, and the avatar is released', async () => {
      expect(await play(['start default', 'default arrives', 'start demo', 'default compiled'])).toEqual({
        reported: [LOADED_DEMO],
        onStage: ['demo'],
        released: ['default'],
      });
      expect(await play(['start default', 'default arrives', 'close', 'default compiled'])).toEqual({
        reported: [],
        onStage: [],
        released: ['default'],
      });
      expect(console.debug).not.toHaveBeenCalled();
    });

    it('in every order the load that was started last among the finished ones is on the stage', async () => {
      const played = orders([
        ['start default', 'default arrives', 'default compiled'],
        ['start file', 'file arrives', 'file compiled'],
        ['start demo'],
      ]);
      expect(played).toHaveLength(140);
      for (const steps of played) {
        const { onStage, released: thrownAway } = await play(steps);
        const started = steps.filter((step) => step.startsWith('start ')).map((step) => step.slice('start '.length));
        expect(onStage, steps.join(', ')).toEqual(started.splice(-1));
        expect(thrownAway.sort(), steps.join(', ')).toEqual(started.sort());
      }
    });
  });
});
