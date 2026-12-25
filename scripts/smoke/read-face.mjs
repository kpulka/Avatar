/**
 * The face is the mesh with the most shapes. Returns how many it has and which one opens the jaw.
 * A .glb file begins with 12 bytes of header, the length of its JSON part, 4 bytes for the type, and the JSON.
 */
export function readFace(glb) {
  const jsonLength = glb.readUInt32LE(12);
  const { meshes } = JSON.parse(glb.toString('utf8', 20, 20 + jsonLength));
  const shapeNames = meshes.map((mesh) => mesh.extras?.targetNames ?? []).sort((a, b) => b.length - a.length)[0];
  return { shapes: shapeNames.length, jaw: shapeNames.indexOf('jawOpen') };
}
