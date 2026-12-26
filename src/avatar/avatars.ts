/**
 * The avatar that ships with the app: where its file is and which of its parts move besides the face.
 */
import type { Object3D } from 'three';

export interface AvatarSpec {
  /** Address of the GLB file. It follows the base path of the build. */
  url: string;
  /** Name shown in the Studio. */
  name: string;
  /** Size of the file. The loading percentage is measured against it, because a server that compresses reports a smaller size. */
  sizeBytes: number;
}

export const DEFAULT_AVATAR: AvatarSpec = {
  url: `${import.meta.env.BASE_URL}models/avatar.glb`,
  name: 'MetaPerson Rigged Avatar (avatar.glb)',
  sizeBytes: 11_964_392,
};

/** Parts that move besides the face. */
export interface AvatarParts {
  torso: Object3D | undefined;
  leftEye: Object3D | undefined;
  rightEye: Object3D | undefined;
}

/** Looks for the parts once after loading. A generated avatar names them in `userData`, a file only by the names of its nodes. */
export function findAvatarParts(root: Object3D): AvatarParts {
  const own = root.userData as Partial<AvatarParts>;
  const byName = (...names: string[]): Object3D | undefined => {
    for (const name of names) {
      const part = root.getObjectByName(name);
      if (part) return part;
    }
    return undefined;
  };
  return {
    torso: own.torso || byName('Avatar_Torso'),
    leftEye: own.leftEye || byName('LeftEye', 'AvatarLeftEyeball', 'Avatar_LeftEye'),
    rightEye: own.rightEye || byName('RightEye', 'AvatarRightEyeball', 'Avatar_RightEye'),
  };
}
