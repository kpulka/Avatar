import * as THREE from 'three';

/**
 * Image-Based Lighting (IBL) environment generator
 * Bakes a light PMREM from a studio softbox scene, eliminating the flat look of PBR materials (docs/5)
 */
export class EnvironmentManager {
  private readonly pmremGenerator: THREE.PMREMGenerator;
  /** Owns the environment texture. Disposing the texture alone would leave the frame buffer on the graphics card. */
  private target: THREE.WebGLRenderTarget | null = null;

  constructor(renderer: THREE.WebGLRenderer) {
    this.pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.pmremGenerator.compileEquirectangularShader();
  }

  /**
   * Studio softbox IBL: three emissive panels on a near-black backdrop, baked once into a PMREM texture
   * (zero per-frame cost). Gives rectangular catchlights in the eyes and a gentle sheen on forehead/nose,
   * where RoomEnvironment gives flat, boxy reflections.
   */
  public setupSoftboxEnvironment(scene: THREE.Scene): THREE.Texture {
    this.target?.dispose();

    const env = new THREE.Scene();
    env.background = new THREE.Color(0x0b0b0d);
    const panel = (w: number, h: number, intensity: number, pos: [number, number, number]): void => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(1, 0.97, 0.92).multiplyScalar(intensity),
          side: THREE.DoubleSide,
        })
      );
      mesh.position.set(...pos);
      mesh.lookAt(0, 1.5, 0);
      env.add(mesh);
    };
    panel(1.2, 1.6, 6, [1.6, 1.8, 1.6]); // key softbox (same side as the key light)
    panel(0.8, 1.2, 2, [-2.0, 1.4, 1.2]); // fill
    panel(2.0, 0.3, 4, [0.0, 3.0, -0.5]); // top strip (hair/forehead sheen)

    this.target = this.pmremGenerator.fromScene(env, 0.02);
    env.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      (mesh.material as THREE.Material | undefined)?.dispose?.();
    });

    scene.environment = this.target.texture;
    scene.environmentIntensity = 0.8;
    return this.target.texture;
  }

  public dispose(): void {
    this.target?.dispose();
    this.target = null;
    this.pmremGenerator.dispose();
  }
}
