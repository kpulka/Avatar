import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export class AppCamera {
  public readonly instance: THREE.PerspectiveCamera;
  public readonly controls: OrbitControls;

  constructor(domElement: HTMLElement) {
    // 35° FOV matches a portrait lens (~85mm) — prevents distortion of the nose/face
    this.instance = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 100);

    // Bust/head framing (camera at the avatar's eye level)
    this.instance.position.set(0, 1.5, 1.3);

    this.controls = new OrbitControls(this.instance, null); // no element: the visitor cannot move the camera, so it listens to nothing
    domElement.style.touchAction = 'none'; // a finger on the canvas moves nothing
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.05;
    this.controls.target.set(0, 1.45, 0); // target: the face

    this.controls.update();
  }

  public onResize(width: number, height: number): void {
    this.instance.aspect = width / height;
    this.instance.updateProjectionMatrix();
  }

  /** Portrait framing (scene presets, F11): bust z=1.22, head z=0.9. */
  public setFraming(framing: 'bust' | 'head', faceY?: number): void {
    this.instance.position.z = framing === 'head' ? 0.9 : 1.22;
    if (faceY !== undefined) {
      this.instance.position.y = faceY + 0.03;
      this.controls.target.set(0, faceY, 0);
    }
    this.controls.update();
  }

  public update(): void {
    this.controls.update();
  }
}
