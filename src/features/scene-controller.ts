/**
 * SceneController (Phase 11, 11-02) — scene, avatar loading, framing and render loop (the 3D part).
 *
 * Does not touch the DOM: emits `avatar:loaded` with complete data for the UI (model info, shapes).
 */
import * as THREE from 'three';
import { AppRenderer } from '../core/renderer';
import { AppCamera } from '../core/camera';
import { AppScene } from '../core/scene';
import { disposeObject3D } from '../core/dispose';
import { StudioLighting } from '../scene/lighting';
import { EnvironmentManager } from '../scene/environment';
import { enhanceAvatarMaterials } from '../scene/materials';
import { AvatarParts, DEFAULT_AVATAR, findAvatarParts } from '../avatar/avatars';
import { MetaPersonLoader } from '../avatar/meta-person-loader';
import { createTestAvatar } from '../avatar/test-avatar-generator';
import { HeadMicroMovements } from '../realism/head-micro-movements';
import { GazeSaccades } from '../realism/gaze-saccades';
import { EyeLookWeights, FaceDriver, LoadedAvatar } from '../types/avatar';
import { TypedEventBus } from '../app/events';
import { AppEvents, SceneService } from '../app/app-types';

export interface SceneControllerDeps {
  renderer: AppRenderer;
  camera: AppCamera;
  scene: AppScene;
  lighting: StudioLighting;
  environment: EnvironmentManager;
  loader: MetaPersonLoader;
  headMicro: HeadMicroMovements;
  gaze: GazeSaccades;
  events: TypedEventBus<AppEvents>;
  /** The avatar on the stage goes and another one comes. The old one is still complete. */
  onReplace: () => void;
}

export class SceneController implements SceneService {
  private root: THREE.Object3D | null = null;
  private faceDriver: FaceDriver | null = null;
  /** Parts of the avatar on the stage that move besides the face. */
  private parts: AvatarParts = { torso: undefined, leftEye: undefined, rightEye: undefined };
  private avatarInfo: { name: string; shapesCount: number; speechMeshes: number } | null = null;
  private faceY = 0;
  /** Last gaze morph weights (computed here, APPLIED by FaceController — single writer). */
  private gazeWeights: EyeLookWeights | null = null;
  /** Gate for the procedural eyeball bones; false when an A2F clip carries its own eyes. */
  private proceduralEyesGate: () => boolean = () => true;
  /** Loads are numbered in the order in which they were started; an older one never replaces a newer one. */
  private started = 0;
  private shown = 0;

  constructor(private readonly deps: SceneControllerDeps) {}

  public getRoot(): THREE.Object3D | null {
    return this.root;
  }

  public getAvatarInfo(): { name: string; shapesCount: number; speechMeshes: number } | null {
    return this.avatarInfo ? { ...this.avatarInfo } : null;
  }

  public getFaceY(): number {
    return this.faceY;
  }

  public getFaceDriver(): FaceDriver | null {
    return this.faceDriver;
  }

  /** Latest gaze weights for the FaceController gaze provider (null before the first frame). */
  public getGazeWeights(): Readonly<EyeLookWeights> | null {
    return this.gazeWeights;
  }

  /** Sets the carriesEyes gate for the eyeball bones (same gate FaceController uses for blink/gaze). */
  public setProceduralEyesGate(gate: () => boolean): void {
    this.proceduralEyesGate = gate;
  }

  public loadDefaultAvatar(): void {
    const run = ++this.started;
    this.deps.loader
      .load(DEFAULT_AVATAR.url, undefined, (loadedBytes) => {
        if (run < this.shown) return;
        this.deps.events.emit('avatar:progress', { fraction: Math.min(1, loadedBytes / DEFAULT_AVATAR.sizeBytes) });
      })
      .then(async (avatar) => {
        await this.prepare(run, avatar);
        if (this.show(run, avatar, DEFAULT_AVATAR.name)) {
          console.debug('[Avatar] Successfully loaded the rigged MetaPerson avatar.glb model');
        }
      })
      .catch((error) => {
        if (run < this.shown) return; // something newer is on the stage, or the application is closed
        console.error('[Avatar] The avatar file could not be loaded:', error);
        this.deps.events.emit('avatar:error', {
          message: 'The 3D avatar could not be loaded. Please reload the page.',
        });
      });
  }

  public async loadFile(file: File): Promise<void> {
    const run = ++this.started;
    const loaded = await this.deps.loader.load(file);
    await this.prepare(run, loaded);
    this.show(run, loaded, file.name);
  }

  public loadDemo(): void {
    const run = ++this.started;
    const avatar = createTestAvatar();
    enhanceAvatarMaterials(avatar.root, this.deps.renderer.instance);
    this.show(run, avatar, 'Demo ARKit Avatar (52 shapes)'); // at once: its few small shaders need no wait
  }

  /** The application is closing: the avatar is released, and a load that ends from now on is thrown away unreported. */
  public dispose(): void {
    this.shown = Infinity;
    this.deps.scene.clearAvatar();
    this.root = null;
    this.faceDriver = null;
    this.parts = { torso: undefined, leftEye: undefined, rightEye: undefined };
    this.avatarInfo = null;
  }

  /**
   * Compiles the shaders before the avatar is on the stage. Otherwise the first frame would do it, and the page would
   * stand still for seconds. The materials must be the final ones, or that frame compiles a second time.
   * An avatar that turns out to be too late is released by `show()`, not here: three still reads its materials.
   */
  private async prepare(run: number, avatar: LoadedAvatar): Promise<void> {
    if (run < this.shown) return;
    const { renderer, camera, scene } = this.deps;
    enhanceAvatarMaterials(avatar.root, renderer.instance);
    try {
      await renderer.instance.compileAsync(avatar.root, camera.instance, scene.instance);
    } catch (error) {
      console.warn('[Avatar] The shaders could not be compiled in advance, the first frame does it:', error);
    }
  }

  /** Puts a loaded avatar on the stage, unless one that was started later is already there. */
  private show(run: number, avatar: LoadedAvatar, name: string): boolean {
    if (run < this.shown) {
      disposeObject3D(avatar.root);
      return false;
    }
    this.shown = run;
    if (this.root) this.deps.onReplace();
    this.onLoaded(avatar, name);
    return true;
  }

  private onLoaded(avatar: LoadedAvatar, name: string): void {
    this.root = avatar.root;
    this.faceDriver = avatar.faceDriver;
    this.parts = findAvatarParts(avatar.root);
    this.deps.headMicro.reset();
    this.deps.scene.setAvatar(avatar.root);

    // Automatic framing of the portrait camera on the model's face.
    const box = new THREE.Box3().setFromObject(avatar.root);
    const faceY = box.min.y + (box.max.y - box.min.y) * 0.88;
    this.faceY = faceY;
    this.deps.camera.instance.position.set(0, faceY + 0.03, 1.22);
    this.deps.camera.controls.target.set(0, faceY, 0);
    this.deps.camera.controls.update();
    this.deps.lighting?.focusOn(new THREE.Vector3(0, faceY, 0));

    const shapesCount = avatar.faceDriver.listAvailableShapes().length;
    this.avatarInfo = {
      name,
      shapesCount,
      speechMeshes: avatar.speechMeshes.length,
    };
    this.deps.events.emit('avatar:loaded', {
      root: avatar.root,
      faceDriver: avatar.faceDriver,
      speechMeshes: avatar.speechMeshes.length,
      shapesCount,
      name,
    });
  }

  public pointerMove(normX: number, normY: number): void {
    this.deps.gaze.setPointer(normX, normY);
  }

  public update(dt: number, timestampMs: number): void {
    const root = this.root;
    if (root) {
      this.deps.headMicro.update(dt, root, this.parts.torso);
    } else {
      this.deps.headMicro.update(dt, this.deps.scene.avatarContainer);
    }

    this.deps.camera.update();

    // Gaze weights are computed here but written to the morphs by FaceController (single writer).
    if (this.faceDriver) {
      this.gazeWeights = this.deps.gaze.compute(timestampMs / 1000, dt);
    }

    // Eyeball bones: skipped when the active A2F clip carries its own eyes.
    if (root && this.proceduralEyesGate()) {
      this.deps.gaze.applyToEyeObjects(this.parts.leftEye, this.parts.rightEye);
    }

    this.deps.renderer.render(this.deps.scene.instance, this.deps.camera.instance);
  }
}
