import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { DEFAULT_AVATAR, findAvatarParts } from '../src/avatar/avatars';
import { createTestAvatar } from '../src/avatar/test-avatar-generator';
import { defined } from './helpers/defined';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const GLB = readFileSync(join(ROOT, 'public/models/avatar.glb'));

/** The nodes of the shipped file as plain objects: names and children are all that the search for parts needs. */
function shippedAvatarTree(): THREE.Object3D {
  // A GLB begins with a header of 12 bytes, then the JSON chunk: its length, its type (4 bytes each) and its text.
  const json = JSON.parse(GLB.toString('utf8', 20, 20 + GLB.readUInt32LE(12))) as {
    scenes: Array<{ nodes: number[] }>;
    nodes: Array<{ name: string; children?: number[] }>;
  };
  const build = (index: number): THREE.Object3D => {
    const node = defined(json.nodes[index], `node ${index}`);
    const object = named(node.name);
    for (const child of node.children ?? []) object.add(build(child));
    return object;
  };
  const root = new THREE.Object3D();
  for (const index of defined(json.scenes[0], 'the scene').nodes) root.add(build(index));
  return root;
}

function named(name: string): THREE.Object3D {
  const object = new THREE.Object3D();
  object.name = name;
  return object;
}

describe('DEFAULT_AVATAR', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('knows the size of the shipped file, because the loading percentage is measured against it', () => {
    expect(
      DEFAULT_AVATAR.sizeBytes,
      `public/models/avatar.glb was replaced: write ${GLB.length} into sizeBytes of DEFAULT_AVATAR in src/avatar/avatars.ts`
    ).toBe(GLB.length);
  });

  it('is loaded from the base path of the build', async () => {
    expect(DEFAULT_AVATAR.url).toBe('/models/avatar.glb');

    vi.stubEnv('BASE_URL', '/Avatar/');
    vi.resetModules();
    const underSubPath = await import('../src/avatar/avatars');
    expect(underSubPath.DEFAULT_AVATAR.url).toBe('/Avatar/models/avatar.glb');
  });

  it('no address in the code begins at the root of the server', () => {
    const files = readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(50);
    const offenders = files.filter((name) => /['"`]\/(?:models|demo)\//.test(readFileSync(join(ROOT, 'src', name), 'utf8')));
    expect(offenders, 'begin the address with import.meta.env.BASE_URL').toEqual([]);
  });
});

describe('findAvatarParts', () => {
  it('finds the eye bones of the shipped avatar, which has no separate torso', () => {
    const { torso, leftEye, rightEye } = findAvatarParts(shippedAvatarTree());
    expect(leftEye?.name).toBe('LeftEye');
    expect(rightEye?.name).toBe('RightEye');
    expect(torso).toBeUndefined();
  });

  it('takes the objects that a generated avatar names itself', () => {
    const { root } = createTestAvatar();
    const parts = findAvatarParts(root);
    expect(parts.torso).toBe(root.userData.torso);
    expect(parts.leftEye).toBe(root.userData.leftEye);
    expect(parts.rightEye).toBe(root.userData.rightEye);
    expect(parts.torso?.name).toBe('Avatar_Torso');
  });

  it('falls back to the other known names, eyeball meshes first', () => {
    const root = new THREE.Object3D();
    root.add(named('Avatar_LeftEye'), named('Avatar_RightEye'), named('Avatar_Torso'));
    const names = (): Array<string | undefined> => {
      const { torso, leftEye, rightEye } = findAvatarParts(root);
      return [torso?.name, leftEye?.name, rightEye?.name];
    };
    expect(names()).toEqual(['Avatar_Torso', 'Avatar_LeftEye', 'Avatar_RightEye']);
    root.add(named('AvatarLeftEyeball'), named('AvatarRightEyeball'));
    expect(names()).toEqual(['Avatar_Torso', 'AvatarLeftEyeball', 'AvatarRightEyeball']);
  });
});
