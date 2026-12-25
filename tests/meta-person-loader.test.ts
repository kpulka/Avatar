import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MetaPersonLoader } from '../src/avatar/meta-person-loader';
import { REQUIRED_SHAPES } from '../src/avatar/shape-normalizer';

/** What the GLTF loader makes of a file that has one mesh for each list of shape names. */
function parsedFile(...meshes: string[][]): GLTF {
  const scene = new THREE.Group();
  for (const names of meshes) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    mesh.morphTargetDictionary = Object.fromEntries(names.map((name, index) => [name, index]));
    mesh.morphTargetInfluences = names.map(() => 0);
    scene.add(mesh);
  }
  return { scene } as unknown as GLTF;
}

const mockFile = (...meshes: string[][]) => vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockResolvedValue(parsedFile(...meshes));

describe('MetaPersonLoader', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports the bytes that have arrived, whatever size the server names', async () => {
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async (_url, onProgress) => {
      // A server that compresses names the compressed size, but the browser counts the bytes after unpacking.
      onProgress?.({ lengthComputable: true, loaded: 4_000_000, total: 1_500_000 } as ProgressEvent);
      onProgress?.({ lengthComputable: false, loaded: 8_000_000, total: 0 } as ProgressEvent);
      return parsedFile([...REQUIRED_SHAPES]);
    });
    const loadedBytes: Array<number | null> = [];
    await new MetaPersonLoader().load('avatar.glb', undefined, (bytes) => loadedBytes.push(bytes));
    expect(loadedBytes).toEqual([4_000_000, 8_000_000]);
  });

  it('lists the shapes of a model with other spellings under the names that the face asks for', async () => {
    mockFile([
      'jaw_open',
      'mouth_close',
      'mouth_funnel',
      'mouth_pucker',
      'mouth_smile_left',
      'mouth_smile_right',
      'eye_blink_left',
      'eye_blink_right',
    ]);
    const { faceDriver } = await new MetaPersonLoader().load('other-spelling.glb');
    expect(faceDriver.listAvailableShapes()).toEqual([...REQUIRED_SHAPES]);
  });

  it('lists a shape that only a smaller mesh has, and lists it once', async () => {
    const withoutJaw = REQUIRED_SHAPES.filter((name) => name !== 'jawOpen');
    mockFile(withoutJaw, ['jaw_open', 'mouthClose']);
    const { faceDriver } = await new MetaPersonLoader().load('separate-jaw.glb');
    expect(faceDriver.listAvailableShapes()).toEqual([...withoutJaw, 'jawOpen']);
  });

  it('makes every model 1.75 m tall and puts its feet on the ground', async () => {
    const file = parsedFile([...REQUIRED_SHAPES]); // a box of 1 m
    file.scene.children[0]?.position.set(0, 5, 0);
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockResolvedValue(file);
    const { root } = await new MetaPersonLoader().load('floating.glb');
    const box = new THREE.Box3().setFromObject(root);
    expect([box.min.y, box.max.y]).toEqual([expect.closeTo(0), expect.closeTo(1.75)]);
  });

  it('rejects a model without a required shape and names it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockFile(REQUIRED_SHAPES.filter((name) => name !== 'jawOpen'));
    await expect(new MetaPersonLoader().load('no-jaw.glb')).rejects.toThrow('Model is missing blendshapes: jawOpen');
  });

  it('releases the address of a picked file after loading and after an error', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValueOnce('blob:good').mockReturnValueOnce('blob:broken');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const loadAsync = mockFile([...REQUIRED_SHAPES]);
    const loader = new MetaPersonLoader();

    await loader.load(new File([], 'good.glb'));
    expect(loadAsync.mock.calls[0]?.[0]).toBe('blob:good');
    expect(revoke.mock.calls).toEqual([['blob:good']]);

    loadAsync.mockRejectedValueOnce(new Error('unexpected end of file'));
    await expect(loader.load(new File([], 'broken.glb'))).rejects.toThrow('unexpected end of file');
    expect(revoke.mock.calls).toEqual([['blob:good'], ['blob:broken']]);
  });
});
