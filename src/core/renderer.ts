import * as THREE from 'three';

export interface RendererOptions {
  canvas: HTMLCanvasElement;
}

/** The release waits this long for shaders. After a lost graphics context three.js never says that they are ready. */
const COMPILE_LIMIT_MS = 5000;

export class AppRenderer {
  public readonly instance: THREE.WebGLRenderer;
  /** Upper bound for the pixel ratio (initial value); AdaptiveResolution never exceeds it. */
  public readonly maxPixelRatio: number;
  /** Compilations that still run. */
  private readonly compiling = new Set<Promise<unknown>>();
  private isDisposed = false;
  private giveUp: () => void = () => undefined;
  private readonly givenUp = new Promise<void>((resolve) => (this.giveUp = resolve));

  constructor(options: RendererOptions) {
    this.instance = new THREE.WebGLRenderer({
      canvas: options.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });

    // PBR & Color Management per docs/5
    this.instance.outputColorSpace = THREE.SRGBColorSpace;
    this.instance.toneMapping = THREE.ACESFilmicToneMapping;
    this.instance.toneMappingExposure = 1.0;

    // Soft studio shadows (1024x1024 PCFSoft)
    this.instance.shadowMap.enabled = true;
    this.instance.shadowMap.type = THREE.PCFSoftShadowMap;

    // Performance budget: max 2x DPR
    this.maxPixelRatio = Math.min(window.devicePixelRatio, 2);
    this.instance.setPixelRatio(this.maxPixelRatio);
    this.setSize(window.innerWidth, window.innerHeight);
  }

  public setSize(width: number, height: number): void {
    this.instance.setSize(width, height, false);
  }

  public setPixelRatio(ratio: number): void {
    this.instance.setPixelRatio(ratio);
    this.setSize(window.innerWidth, window.innerHeight);
  }

  public render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.instance.render(scene, camera);
  }

  /** Compiles the shaders of `root` as they will be in `scene`, without a block of the page. Also ends when `dispose()` gives up. */
  public async compile(root: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
    const compilation = this.instance.compileAsync(root, camera, scene);
    this.compiling.add(compilation);
    try {
      await Promise.race([compilation, this.givenUp]);
    } finally {
      this.compiling.delete(compilation);
    }
  }

  public getDomElement(): HTMLCanvasElement {
    return this.instance.domElement;
  }

  public getGlContext(): WebGLRenderingContext | WebGL2RenderingContext {
    return this.instance.getContext();
  }

  /**
   * While shaders compile, three.js asks for each program again and again, and it would ask a renderer that has forgotten
   * them. So the renderer goes after them, and one task later: whoever waits for them can release the avatar first. It waits 5 s at most.
   */
  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    if (this.compiling.size === 0) {
      this.instance.dispose();
      return;
    }
    const limit = setTimeout(this.giveUp, COMPILE_LIMIT_MS);
    void Promise.race([Promise.allSettled(this.compiling), this.givenUp]).then(() => {
      clearTimeout(limit);
      setTimeout(() => this.instance.dispose());
    });
  }
}
