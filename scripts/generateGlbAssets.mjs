import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'public', 'assets', 'models');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function quatFromEulerXYZ(rx, ry, rz) {
  const cx = Math.cos(rx * 0.5);
  const sx = Math.sin(rx * 0.5);
  const cy = Math.cos(ry * 0.5);
  const sy = Math.sin(ry * 0.5);
  const cz = Math.cos(rz * 0.5);
  const sz = Math.sin(rz * 0.5);
  return [
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ];
}

function boxMeshData(w, h, d, cx = 0, cy = 0, cz = 0) {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const hd = d * 0.5;
  const faces = [
    { n: [0, 0, 1], corners: [[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]] },
    { n: [0, 0, -1], corners: [[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]] },
    { n: [1, 0, 0], corners: [[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]] },
    { n: [-1, 0, 0], corners: [[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]] },
    { n: [0, 1, 0], corners: [[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]] },
    { n: [0, -1, 0], corners: [[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]] },
  ];
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  let v = 0;
  for (const f of faces) {
    for (let i = 0; i < 4; i++) {
      const p = f.corners[i];
      positions.push(p[0] + cx, p[1] + cy, p[2] + cz);
      normals.push(f.n[0], f.n[1], f.n[2]);
    }
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(v, v + 1, v + 2, v, v + 2, v + 3);
    v += 4;
  }
  return { positions, normals, uvs, indices };
}

function cylinderMeshData(rTop, rBottom, h, segs = 12, cx = 0, cy = 0, cz = 0, rotX = 0, rotZ = 0) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  const hh = h * 0.5;

  const rotPt = (x, y, z) => {
    let x1 = x, y1 = y, z1 = z;
    if (rotX !== 0) {
      const c = Math.cos(rotX), s = Math.sin(rotX);
      const ny = y1 * c - z1 * s;
      const nz = y1 * s + z1 * c;
      y1 = ny; z1 = nz;
    }
    if (rotZ !== 0) {
      const c = Math.cos(rotZ), s = Math.sin(rotZ);
      const nx = x1 * c - y1 * s;
      const ny = x1 * s + y1 * c;
      x1 = nx; y1 = ny;
    }
    return [x1, y1, z1];
  };

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const ang = u * Math.PI * 2;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const [bx, by, bz] = rotPt(ca * rBottom, -hh, sa * rBottom);
    const [tx, ty, tz] = rotPt(ca * rTop, hh, sa * rTop);
    const [nx, ny, nz] = rotPt(ca, 0, sa);
    positions.push(bx + cx, by + cy, bz + cz);
    normals.push(nx, ny, nz);
    uvs.push(u, 0);
    positions.push(tx + cx, ty + cy, tz + cz);
    normals.push(nx, ny, nz);
    uvs.push(u, 1);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }

  // Caps
  const topCenterIdx = positions.length / 3;
  const [tcx, tcy, tcz] = rotPt(0, hh, 0);
  const [tnx, tny, tnz] = rotPt(0, 1, 0);
  positions.push(tcx + cx, tcy + cy, tcz + cz);
  normals.push(tnx, tny, tnz);
  uvs.push(0.5, 0.5);
  for (let i = 0; i <= segs; i++) {
    const ang = (i / segs) * Math.PI * 2;
    const [tx, ty, tz] = rotPt(Math.cos(ang) * rTop, hh, Math.sin(ang) * rTop);
    positions.push(tx + cx, ty + cy, tz + cz);
    normals.push(tnx, tny, tnz);
    uvs.push(0.5 + 0.5 * Math.cos(ang), 0.5 + 0.5 * Math.sin(ang));
  }
  for (let i = 0; i < segs; i++) {
    indices.push(topCenterIdx, topCenterIdx + 1 + i + 1, topCenterIdx + 1 + i);
  }

  const botCenterIdx = positions.length / 3;
  const [bcx, bcy, bcz] = rotPt(0, -hh, 0);
  const [bnx, bny, bnz] = rotPt(0, -1, 0);
  positions.push(bcx + cx, bcy + cy, bcz + cz);
  normals.push(bnx, bny, bnz);
  uvs.push(0.5, 0.5);
  for (let i = 0; i <= segs; i++) {
    const ang = (i / segs) * Math.PI * 2;
    const [bx, by, bz] = rotPt(Math.cos(ang) * rBottom, -hh, Math.sin(ang) * rBottom);
    positions.push(bx + cx, by + cy, bz + cz);
    normals.push(bnx, bny, bnz);
    uvs.push(0.5 + 0.5 * Math.cos(ang), 0.5 + 0.5 * Math.sin(ang));
  }
  for (let i = 0; i < segs; i++) {
    indices.push(botCenterIdx, botCenterIdx + 1 + i, botCenterIdx + 1 + i + 1);
  }

  return { positions, normals, uvs, indices };
}

function sphereMeshData(r, latSegs = 8, lonSegs = 10, cx = 0, cy = 0, cz = 0) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  for (let y = 0; y <= latSegs; y++) {
    const v = y / latSegs;
    const phi = v * Math.PI;
    for (let x = 0; x <= lonSegs; x++) {
      const u = x / lonSegs;
      const theta = u * Math.PI * 2;
      const nx = -Math.cos(theta) * Math.sin(phi);
      const ny = Math.cos(phi);
      const nz = Math.sin(theta) * Math.sin(phi);
      positions.push(cx + r * nx, cy + r * ny, cz + r * nz);
      normals.push(nx, ny, nz);
      uvs.push(u, v);
    }
  }
  for (let y = 0; y < latSegs; y++) {
    for (let x = 0; x < lonSegs; x++) {
      const a = y * (lonSegs + 1) + x;
      const b = a + lonSegs + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return { positions, normals, uvs, indices };
}

function mergeMeshParts(parts) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  let offset = 0;
  for (const p of parts) {
    for (let i = 0; i < p.positions.length; i++) positions.push(p.positions[i]);
    for (let i = 0; i < p.normals.length; i++) normals.push(p.normals[i]);
    for (let i = 0; i < p.uvs.length; i++) uvs.push(p.uvs[i]);
    for (let i = 0; i < p.indices.length; i++) indices.push(p.indices[i] + offset);
    offset += p.positions.length / 3;
  }
  return { positions, normals, uvs, indices };
}

class GlbBuilder {
  constructor() {
    this.chunks = [];
    this.byteOffset = 0;
    this.bufferViews = [];
    this.accessors = [];
    this.materials = [];
    this.meshes = [];
    this.nodes = [];
    this.skins = [];
    this.animations = [];
    this.rootNodes = [];
  }

  _appendTyped(typedArray, target) {
    const buf = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const pad = (4 - (buf.length % 4)) % 4;
    const viewIndex = this.bufferViews.length;
    this.bufferViews.push({
      buffer: 0,
      byteOffset: this.byteOffset,
      byteLength: buf.length,
      ...(target ? { target } : {}),
    });
    this.chunks.push(buf);
    if (pad > 0) this.chunks.push(Buffer.alloc(pad));
    this.byteOffset += buf.length + pad;
    return viewIndex;
  }

  addAccessor(typedArray, componentType, type, count, target, computeMinMax = false) {
    const bufferView = this._appendTyped(typedArray, target);
    const acc = {
      bufferView,
      componentType,
      count,
      type,
    };
    if (computeMinMax) {
      const comps = type === 'SCALAR' ? 1 : type === 'VEC2' ? 2 : type === 'VEC3' ? 3 : type === 'VEC4' ? 4 : 0;
      if (comps > 0) {
        const min = new Array(comps).fill(Infinity);
        const max = new Array(comps).fill(-Infinity);
        for (let i = 0; i < count; i++) {
          for (let c = 0; c < comps; c++) {
            const v = typedArray[i * comps + c];
            if (v < min[c]) min[c] = v;
            if (v > max[c]) max[c] = v;
          }
        }
        acc.min = min;
        acc.max = max;
      }
    }
    const idx = this.accessors.length;
    this.accessors.push(acc);
    return idx;
  }

  addMaterial(name, hex, roughness = 0.72, metalness = 0.05, alpha = 1.0, emissiveHex = 0x000000) {
    const r = ((hex >> 16) & 255) / 255;
    const g = ((hex >> 8) & 255) / 255;
    const b = (hex & 255) / 255;
    // Convert approx sRGB hex to linear for glTF baseColorFactor
    const toLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    const mat = {
      name,
      pbrMetallicRoughness: {
        baseColorFactor: [toLin(r), toLin(g), toLin(b), alpha],
        roughnessFactor: roughness,
        metallicFactor: metalness,
      },
      ...(alpha < 1 ? { alphaMode: 'BLEND' } : {}),
    };
    if (emissiveHex !== 0) {
      const er = ((emissiveHex >> 16) & 255) / 255;
      const eg = ((emissiveHex >> 8) & 255) / 255;
      const eb = (emissiveHex & 255) / 255;
      mat.emissiveFactor = [toLin(er), toLin(eg), toLin(eb)];
    }
    const idx = this.materials.length;
    this.materials.push(mat);
    return idx;
  }

  addPrimitive(meshData, materialIndex, jointsArray = null, weightsArray = null) {
    const posArr = new Float32Array(meshData.positions);
    const normArr = new Float32Array(meshData.normals);
    const uvArr = new Float32Array(meshData.uvs);
    const idxArr = new Uint16Array(meshData.indices);
    const vCount = posArr.length / 3;

    const attributes = {
      POSITION: this.addAccessor(posArr, 5126, 'VEC3', vCount, 34962, true),
      NORMAL: this.addAccessor(normArr, 5126, 'VEC3', vCount, 34962, false),
      TEXCOORD_0: this.addAccessor(uvArr, 5126, 'VEC2', vCount, 34962, false),
    };

    if (jointsArray && weightsArray) {
      attributes.JOINTS_0 = this.addAccessor(new Uint16Array(jointsArray), 5123, 'VEC4', vCount, 34962, false);
      attributes.WEIGHTS_0 = this.addAccessor(new Float32Array(weightsArray), 5126, 'VEC4', vCount, 34962, false);
    }

    const indices = this.addAccessor(idxArr, 5123, 'SCALAR', idxArr.length, 34963, false);
    return { attributes, indices, material: materialIndex };
  }

  toGlbBuffer() {
    const totalBin = this.byteOffset;
    const gltf = {
      asset: { version: '2.0', generator: 'CityTycoon4D-AssetGen' },
      scene: 0,
      scenes: [{ nodes: this.rootNodes }],
      nodes: this.nodes,
      meshes: this.meshes,
      materials: this.materials,
      accessors: this.accessors,
      bufferViews: this.bufferViews,
      buffers: [{ byteLength: totalBin }],
    };
    if (this.skins.length > 0) gltf.skins = this.skins;
    if (this.animations.length > 0) gltf.animations = this.animations;

    const jsonStr = JSON.stringify(gltf);
    const jsonBufRaw = Buffer.from(jsonStr, 'utf8');
    const jsonPad = (4 - (jsonBufRaw.length % 4)) % 4;
    const jsonChunk = jsonPad > 0 ? Buffer.concat([jsonBufRaw, Buffer.alloc(jsonPad, 0x20)]) : jsonBufRaw;
    const binChunk = Buffer.concat(this.chunks);

    const totalLen = 12 + 8 + jsonChunk.length + 8 + binChunk.length;
    const out = Buffer.alloc(totalLen);
    out.writeUInt32LE(0x46546c67, 0); // glTF
    out.writeUInt32LE(2, 4);
    out.writeUInt32LE(totalLen, 8);

    let ptr = 12;
    out.writeUInt32LE(jsonChunk.length, ptr);
    out.writeUInt32LE(0x4e4f534a, ptr + 4); // JSON
    jsonChunk.copy(out, ptr + 8);
    ptr += 8 + jsonChunk.length;

    out.writeUInt32LE(binChunk.length, ptr);
    out.writeUInt32LE(0x004e4942, ptr + 4); // BIN
    binChunk.copy(out, ptr + 8);
    return out;
  }
}

function buildStaticGlb(partsByMaterial, rootName) {
  const b = new GlbBuilder();
  const primitives = [];
  for (const part of partsByMaterial) {
    const matIdx = b.addMaterial(part.matName, part.color, part.roughness ?? 0.72, part.metalness ?? 0.05, part.alpha ?? 1, part.emissive ?? 0);
    const merged = mergeMeshParts(part.geoms);
    primitives.push(b.addPrimitive(merged, matIdx));
  }
  b.meshes.push({ name: rootName, primitives });
  b.nodes.push({ name: rootName, mesh: 0 });
  b.rootNodes.push(0);
  return b.toGlbBuffer();
}

function buildRiggedCitizenGlb(variant) {
  const b = new GlbBuilder();
  const scaleH = variant === 'elder' ? 0.96 : variant === 'youth' ? 0.8 : 1.0;

  // Joint indices:
  // 0: Root (0, 0, 0)
  // 1: Hips (0, 0.175*s, 0)
  // 2: Spine (0, 0.095*s, 0) -> world y = 0.27*s
  // 3: Head (0, 0.155*s, 0) -> world y = 0.425*s
  // 4: ArmL (-0.098*s, 0.08*s, 0) -> world y = 0.35*s
  // 5: ArmR (0.098*s, 0.08*s, 0) -> world y = 0.35*s
  // 6: LegL (-0.036*s, 0, 0) -> world y = 0.175*s
  // 7: LegR (0.036*s, 0, 0) -> world y = 0.175*s
  const jPos = [
    [0, 0, 0],
    [0, 0.175 * scaleH, 0],
    [0, 0.27 * scaleH, 0],
    [0, 0.425 * scaleH, 0],
    [-0.098 * scaleH, 0.35 * scaleH, 0],
    [0.098 * scaleH, 0.35 * scaleH, 0],
    [-0.036 * scaleH, 0.175 * scaleH, 0],
    [0.036 * scaleH, 0.175 * scaleH, 0],
  ];

  const invBind = new Float32Array(8 * 16);
  for (let j = 0; j < 8; j++) {
    const off = j * 16;
    invBind[off + 0] = 1;
    invBind[off + 5] = 1;
    invBind[off + 10] = 1;
    invBind[off + 15] = 1;
    invBind[off + 12] = -jPos[j][0];
    invBind[off + 13] = -jPos[j][1];
    invBind[off + 14] = -jPos[j][2];
  }
  const ibmAccessor = b.addAccessor(invBind, 5126, 'MAT4', 8, null, false);

  const skinPart = (geom, jointIdx) => {
    const count = geom.positions.length / 3;
    const joints = [];
    const weights = [];
    for (let i = 0; i < count; i++) {
      joints.push(jointIdx, 0, 0, 0);
      weights.push(1, 0, 0, 0);
    }
    return { geom, joints, weights };
  };

  const combineSkinned = (skinnedParts) => {
    const merged = mergeMeshParts(skinnedParts.map((sp) => sp.geom));
    const joints = [];
    const weights = [];
    for (const sp of skinnedParts) {
      for (let i = 0; i < sp.joints.length; i++) joints.push(sp.joints[i]);
      for (let i = 0; i < sp.weights.length; i++) weights.push(sp.weights[i]);
    }
    return { merged, joints, weights };
  };

  const matShirt = b.addMaterial('mat_shirt', 0x3b82f6, 0.72, 0.04);
  const matPants = b.addMaterial('mat_pants', 0x1e293b, 0.82, 0.02);
  const matSkin = b.addMaterial('mat_skin', 0xdca57d, 0.66, 0.02);
  const matHair = b.addMaterial('mat_hair', variant === 'elder' ? 0x9ca3af : 0x292524, 0.84, 0.02);
  const matShoes = b.addMaterial('mat_shoes', 0x18181b, 0.75, 0.08);

  const shirtData = combineSkinned([
    skinPart(boxMeshData(0.145 * scaleH, 0.19 * scaleH, 0.088 * scaleH, 0, 0.27 * scaleH, 0), 2),
    skinPart(boxMeshData(0.046 * scaleH, 0.145 * scaleH, 0.046 * scaleH, -0.098 * scaleH, 0.275 * scaleH, 0), 4),
    skinPart(boxMeshData(0.046 * scaleH, 0.145 * scaleH, 0.046 * scaleH, 0.098 * scaleH, 0.275 * scaleH, 0), 5),
  ]);

  const pantsData = combineSkinned([
    skinPart(boxMeshData(0.055 * scaleH, 0.155 * scaleH, 0.055 * scaleH, -0.036 * scaleH, 0.098 * scaleH, 0), 6),
    skinPart(boxMeshData(0.055 * scaleH, 0.155 * scaleH, 0.055 * scaleH, 0.036 * scaleH, 0.098 * scaleH, 0), 7),
  ]);

  const skinData = combineSkinned([
    skinPart(sphereMeshData(0.055 * scaleH, 8, 10, 0, 0.425 * scaleH, 0), 3),
    skinPart(sphereMeshData(0.021 * scaleH, 6, 8, -0.098 * scaleH, 0.195 * scaleH, 0), 4),
    skinPart(sphereMeshData(0.021 * scaleH, 6, 8, 0.098 * scaleH, 0.195 * scaleH, 0), 5),
  ]);

  const hairData = combineSkinned([
    skinPart(boxMeshData(0.114 * scaleH, 0.052 * scaleH, 0.112 * scaleH, 0, 0.456 * scaleH, -0.008 * scaleH), 3),
  ]);

  const shoesData = combineSkinned([
    skinPart(boxMeshData(0.06 * scaleH, 0.032 * scaleH, 0.082 * scaleH, -0.036 * scaleH, 0.016 * scaleH, 0.012 * scaleH), 6),
    skinPart(boxMeshData(0.06 * scaleH, 0.032 * scaleH, 0.082 * scaleH, 0.036 * scaleH, 0.016 * scaleH, 0.012 * scaleH), 7),
  ]);

  b.meshes.push({
    name: `CitizenMesh_${variant}`,
    primitives: [
      b.addPrimitive(shirtData.merged, matShirt, shirtData.joints, shirtData.weights),
      b.addPrimitive(pantsData.merged, matPants, pantsData.joints, pantsData.weights),
      b.addPrimitive(skinData.merged, matSkin, skinData.joints, skinData.weights),
      b.addPrimitive(hairData.merged, matHair, hairData.joints, hairData.weights),
      b.addPrimitive(shoesData.merged, matShoes, shoesData.joints, shoesData.weights),
    ],
  });

  // Node hierarchy:
  // 0: CitizenRoot (mesh=0, skin=0) -> wait: glTF recommends mesh node NOT be parent of joints or clean sibling under Root
  // Node 0: CharacterGroup -> children [1 (RootBone), 9 (MeshNode)]
  b.nodes.push(
    { name: 'CharacterRoot', children: [1, 9] }, // 0
    { name: 'Root', translation: [0, 0, 0], children: [2] }, // 1 (joint 0)
    { name: 'Hips', translation: [0, 0.175 * scaleH, 0], children: [3, 7, 8] }, // 2 (joint 1)
    { name: 'Spine', translation: [0, 0.095 * scaleH, 0], children: [4, 5, 6] }, // 3 (joint 2)
    { name: 'Head', translation: [0, 0.155 * scaleH, 0] }, // 4 (joint 3)
    { name: 'ArmL', translation: [-0.098 * scaleH, 0.08 * scaleH, 0] }, // 5 (joint 4)
    { name: 'ArmR', translation: [0.098 * scaleH, 0.08 * scaleH, 0] }, // 6 (joint 5)
    { name: 'LegL', translation: [-0.036 * scaleH, 0, 0] }, // 7 (joint 6)
    { name: 'LegR', translation: [0.036 * scaleH, 0, 0] }, // 8 (joint 7)
    { name: `CitizenSkinned_${variant}`, mesh: 0, skin: 0 }, // 9
  );
  b.rootNodes.push(0);

  b.skins.push({
    name: 'CitizenSkeleton',
    skeleton: 1,
    joints: [1, 2, 3, 4, 5, 6, 7, 8],
    inverseBindMatrices: ibmAccessor,
  });

  // Add all 11 AnimationClips targeting joints 2..8
  const times5 = new Float32Array([0, 0.25, 0.5, 0.75, 1.0]);
  const timeAcc = b.addAccessor(times5, 5126, 'SCALAR', 5, null, true);

  const makeAnim = (name, { legAmp, armAmp, bobAmp, armBias = 0, legBias = 0, hipsDrop = 0, spineLean = 0, spineYaw = 0, customStandUp = false }) => {
    const samplers = [];
    const channels = [];
    const addQuatTrack = (nodeIdx, eulerSamples) => {
      const flat = new Float32Array(20);
      for (let i = 0; i < 5; i++) {
        const q = quatFromEulerXYZ(...eulerSamples[i]);
        flat.set(q, i * 4);
      }
      const outAcc = b.addAccessor(flat, 5126, 'VEC4', 5, null, false);
      const sIdx = samplers.length;
      samplers.push({ input: timeAcc, output: outAcc, interpolation: 'LINEAR' });
      channels.push({ sampler: sIdx, target: { node: nodeIdx, path: 'rotation' } });
    };
    const addPosTrack = (nodeIdx, posSamples) => {
      const flat = new Float32Array(15);
      for (let i = 0; i < 5; i++) flat.set(posSamples[i], i * 3);
      const outAcc = b.addAccessor(flat, 5126, 'VEC3', 5, null, false);
      const sIdx = samplers.length;
      samplers.push({ input: timeAcc, output: outAcc, interpolation: 'LINEAR' });
      channels.push({ sampler: sIdx, target: { node: nodeIdx, path: 'translation' } });
    };

    if (customStandUp) {
      const hY = 0.175 * scaleH;
      addPosTrack(2, [
        [0, hY - 0.04, 0],
        [0, hY - 0.025, 0.02],
        [0, hY - 0.005, 0.02],
        [0, hY, 0.01],
        [0, hY, 0],
      ]);
      addQuatTrack(3, [[0.18, 0, 0], [0.24, 0, 0], [0.1, 0, 0], [0.03, 0, 0], [0, 0, 0]]);
      addQuatTrack(7, [[-1.32, 0, 0], [-0.9, 0, 0], [-0.38, 0, 0], [-0.1, 0, 0], [0, 0, 0]]);
      addQuatTrack(8, [[-1.32, 0, 0], [-0.9, 0, 0], [-0.38, 0, 0], [-0.1, 0, 0], [0, 0, 0]]);
      addQuatTrack(5, [[-0.35, 0, 0], [-0.48, 0, 0], [-0.22, 0, 0], [-0.05, 0, 0], [0, 0, 0]]);
      addQuatTrack(6, [[-0.35, 0, 0], [-0.48, 0, 0], [-0.22, 0, 0], [-0.05, 0, 0], [0, 0, 0]]);
    } else {
      const hY = 0.175 * scaleH - hipsDrop;
      addPosTrack(2, [
        [0, hY, 0],
        [0, hY + bobAmp, 0],
        [0, hY, 0],
        [0, hY + bobAmp, 0],
        [0, hY, 0],
      ]);
      addQuatTrack(3, [
        [spineLean, 0, 0],
        [spineLean, spineYaw, 0],
        [spineLean, 0, 0],
        [spineLean, -spineYaw, 0],
        [spineLean, 0, 0],
      ]);
      addQuatTrack(7, [
        [legBias, 0, 0],
        [legBias + legAmp, 0, 0],
        [legBias, 0, 0],
        [legBias - legAmp, 0, 0],
        [legBias, 0, 0],
      ]);
      addQuatTrack(8, [
        [legBias, 0, 0],
        [legBias - legAmp, 0, 0],
        [legBias, 0, 0],
        [legBias + legAmp, 0, 0],
        [legBias, 0, 0],
      ]);
      addQuatTrack(5, [
        [armBias, 0, 0],
        [armBias - armAmp, 0, 0],
        [armBias, 0, 0],
        [armBias + armAmp, 0, 0],
        [armBias, 0, 0],
      ]);
      addQuatTrack(6, [
        [armBias, 0, 0],
        [armBias + armAmp, 0, 0],
        [armBias, 0, 0],
        [armBias - armAmp, 0, 0],
        [armBias, 0, 0],
      ]);
    }
    b.animations.push({ name, samplers, channels });
  };

  makeAnim('Idle', { legAmp: 0.02, armAmp: 0.04, bobAmp: 0.004 });
  makeAnim('Wait', { legAmp: 0.0, armAmp: 0.05, bobAmp: 0.003, armBias: -0.14 });
  makeAnim('Sit', { legAmp: 0.0, armAmp: 0.03, bobAmp: 0.0, armBias: -0.35, legBias: -1.35, hipsDrop: 0.04 });
  makeAnim('StandUp', { legAmp: 0, armAmp: 0, bobAmp: 0, customStandUp: true });
  makeAnim('WalkSlow', { legAmp: 0.38, armAmp: 0.3, bobAmp: 0.011 });
  makeAnim('Walk', { legAmp: 0.56, armAmp: 0.46, bobAmp: 0.016, spineYaw: 0.06 });
  makeAnim('WalkFast', { legAmp: 0.72, armAmp: 0.62, bobAmp: 0.022, spineLean: 0.05, spineYaw: 0.09 });
  makeAnim('Run', { legAmp: 0.9, armAmp: 0.84, bobAmp: 0.032, armBias: -0.25, spineLean: 0.14, spineYaw: 0.12 });
  makeAnim('Talk', { legAmp: 0.02, armAmp: 0.28, bobAmp: 0.005, armBias: -0.42, spineYaw: 0.08 });
  makeAnim('Shop', { legAmp: 0.03, armAmp: 0.2, bobAmp: 0.005, armBias: -0.3 });
  makeAnim('Work', { legAmp: 0.03, armAmp: 0.32, bobAmp: 0.006, armBias: -0.52 });

  return b.toGlbBuffer();
}

function generateAllAssets() {
  ensureDir(path.join(OUT_DIR, 'characters'));
  ensureDir(path.join(OUT_DIR, 'buildings'));
  ensureDir(path.join(OUT_DIR, 'vehicles'));
  ensureDir(path.join(OUT_DIR, 'vegetation'));
  ensureDir(path.join(OUT_DIR, 'urban'));

  // 1. Rigged Skinned Characters with 11 AnimationClips
  for (const variant of ['adult', 'elder', 'youth']) {
    const buf = buildRiggedCitizenGlb(variant);
    fs.writeFileSync(path.join(OUT_DIR, 'characters', `citizen_${variant}_rigged.glb`), buf);
  }

  // 2. Vehicles (Y=0 grounded, +Z forward, matching WORLD_SCALE.vehicleSpecs)
  const buildVehicle = (spec) =>
    buildStaticGlb(
      [
        {
          matName: 'mat_body',
          color: spec.bodyColor,
          roughness: 0.26,
          metalness: 0.45,
          geoms: [boxMeshData(spec.w, spec.bh, spec.l, 0, spec.wr + spec.bh * 0.5, 0)],
        },
        {
          matName: 'mat_cabin',
          color: 0x1e293b,
          roughness: 0.14,
          metalness: 0.35,
          geoms: [boxMeshData(spec.cw, spec.ch, spec.cl, 0, spec.wr + spec.bh + spec.ch * 0.45, spec.cz)],
        },
        {
          matName: 'mat_tires',
          color: 0x18181b,
          roughness: 0.88,
          metalness: 0.06,
          geoms: [
            cylinderMeshData(spec.wr, spec.wr, spec.ww, 10, -spec.w * 0.46, spec.wr, spec.ax, 0, Math.PI / 2),
            cylinderMeshData(spec.wr, spec.wr, spec.ww, 10, spec.w * 0.46, spec.wr, spec.ax, 0, Math.PI / 2),
            cylinderMeshData(spec.wr, spec.wr, spec.ww, 10, -spec.w * 0.46, spec.wr, -spec.ax, 0, Math.PI / 2),
            cylinderMeshData(spec.wr, spec.wr, spec.ww, 10, spec.w * 0.46, spec.wr, -spec.ax, 0, Math.PI / 2),
          ],
        },
        {
          matName: 'mat_headlights',
          color: 0xfef9c3,
          emissive: 0xfffbeb,
          roughness: 0.2,
          geoms: [
            boxMeshData(0.05, 0.032, 0.015, -spec.w * 0.34, spec.wr + spec.bh * 0.48, spec.l * 0.5 + 0.005),
            boxMeshData(0.05, 0.032, 0.015, spec.w * 0.34, spec.wr + spec.bh * 0.48, spec.l * 0.5 + 0.005),
          ],
        },
        {
          matName: 'mat_taillights',
          color: 0xdc2626,
          emissive: 0xef4444,
          roughness: 0.25,
          geoms: [
            boxMeshData(0.055, 0.034, 0.015, -spec.w * 0.34, spec.wr + spec.bh * 0.48, -spec.l * 0.5 - 0.005),
            boxMeshData(0.055, 0.034, 0.015, spec.w * 0.34, spec.wr + spec.bh * 0.48, -spec.l * 0.5 - 0.005),
          ],
        },
      ],
      spec.name,
    );

  fs.writeFileSync(
    path.join(OUT_DIR, 'vehicles', 'hatchback.glb'),
    buildVehicle({ name: 'Hatchback', w: 0.292, bh: 0.11, l: 0.65, cw: 0.248, ch: 0.088, cl: 0.36, cz: -0.04, wr: 0.054, ww: 0.038, ax: 0.195, bodyColor: 0xe2e8f0 }),
  );
  fs.writeFileSync(
    path.join(OUT_DIR, 'vehicles', 'sedan.glb'),
    buildVehicle({ name: 'Sedan', w: 0.303, bh: 0.105, l: 0.75, cw: 0.255, ch: 0.086, cl: 0.36, cz: -0.03, wr: 0.056, ww: 0.038, ax: 0.23, bodyColor: 0x94a3b8 }),
  );
  fs.writeFileSync(
    path.join(OUT_DIR, 'vehicles', 'city_bus.glb'),
    buildVehicle({ name: 'CityBus', w: 0.403, bh: 0.34, l: 1.56, cw: 0.378, ch: 0.11, cl: 1.44, cz: 0, wr: 0.072, ww: 0.048, ax: 0.47, bodyColor: 0x2563eb }),
  );
  fs.writeFileSync(
    path.join(OUT_DIR, 'vehicles', 'cargo_truck.glb'),
    buildVehicle({ name: 'CargoTruck', w: 0.392, bh: 0.28, l: 1.3, cw: 0.36, ch: 0.15, cl: 0.38, cz: 0.42, wr: 0.072, ww: 0.048, ax: 0.38, bodyColor: 0xd97706 }),
  );

  // 3. Vegetation
  fs.writeFileSync(
    path.join(OUT_DIR, 'vegetation', 'ipe_tree.glb'),
    buildStaticGlb(
      [
        { matName: 'mat_bark', color: 0x62442c, roughness: 0.92, geoms: [cylinderMeshData(0.05, 0.09, 0.62, 8, 0, 0.31, 0)] },
        {
          matName: 'mat_canopy',
          color: 0x4a7f3c,
          roughness: 0.84,
          geoms: [
            sphereMeshData(0.32, 7, 9, 0, 0.72, 0),
            sphereMeshData(0.24, 6, 8, 0.14, 0.84, 0.08),
            sphereMeshData(0.22, 6, 8, -0.14, 0.8, -0.08),
          ],
        },
      ],
      'IpeTree',
    ),
  );
  fs.writeFileSync(
    path.join(OUT_DIR, 'vegetation', 'palm_tree.glb'),
    buildStaticGlb(
      [
        {
          matName: 'mat_palm_trunk',
          color: 0x7a5c3e,
          roughness: 0.9,
          geoms: [
            cylinderMeshData(0.045, 0.075, 0.55, 8, 0, 0.275, 0),
            cylinderMeshData(0.036, 0.045, 0.55, 8, 0.02, 0.82, 0),
          ],
        },
        {
          matName: 'mat_palm_frond',
          color: 0x4b7f36,
          roughness: 0.78,
          geoms: [
            boxMeshData(0.65, 0.03, 0.12, 0, 1.1, 0),
            boxMeshData(0.12, 0.03, 0.65, 0, 1.1, 0),
            sphereMeshData(0.18, 5, 7, 0.02, 1.09, 0),
          ],
        },
      ],
      'PalmTree',
    ),
  );

  // 4. Urban Props (Y=0 grounded)
  fs.writeFileSync(
    path.join(OUT_DIR, 'urban', 'park_bench.glb'),
    buildStaticGlb(
      [
        {
          matName: 'mat_bench_wood',
          color: 0x9a6b42,
          roughness: 0.78,
          geoms: [
            boxMeshData(0.24, 0.02, 0.075, 0, 0.076, 0),
            boxMeshData(0.24, 0.06, 0.018, 0, 0.125, 0.035),
          ],
        },
        {
          matName: 'mat_bench_iron',
          color: 0x1e293b,
          roughness: 0.5,
          metalness: 0.65,
          geoms: [
            boxMeshData(0.018, 0.075, 0.07, -0.095, 0.038, 0),
            boxMeshData(0.018, 0.075, 0.07, 0.095, 0.038, 0),
          ],
        },
      ],
      'ParkBench',
    ),
  );
  fs.writeFileSync(
    path.join(OUT_DIR, 'urban', 'street_lamp.glb'),
    buildStaticGlb(
      [
        {
          matName: 'mat_pole',
          color: 0x1e293b,
          roughness: 0.48,
          metalness: 0.65,
          geoms: [
            cylinderMeshData(0.02, 0.032, 0.75, 8, 0, 0.375, 0),
            boxMeshData(0.12, 0.02, 0.02, 0.05, 0.74, 0),
          ],
        },
        {
          matName: 'mat_bulb',
          color: 0xfef3c7,
          emissive: 0xfde68a,
          roughness: 0.2,
          geoms: [boxMeshData(0.07, 0.025, 0.045, 0.09, 0.725, 0)],
        },
      ],
      'StreetLamp',
    ),
  );

  // 5. Buildings (Y=0 grounded, +Z entrance side)
  const buildingConfigs = [
    {
      file: 'casa_popular.glb',
      name: 'CasaPopular',
      parts: [
        { matName: 'mat_yard', color: 0x9ca38b, roughness: 0.92, geoms: [boxMeshData(1.64, 0.02, 1.64, 0, 0.01, 0)] },
        { matName: 'mat_wall', color: 0xf3e8d6, roughness: 0.84, geoms: [boxMeshData(1.06, 0.56, 0.94, 0, 0.3, -0.08)] },
        { matName: 'mat_roof', color: 0xb95838, roughness: 0.78, geoms: [cylinderMeshData(0.04, 0.84, 0.28, 4, 0, 0.72, -0.08)] },
        { matName: 'mat_door', color: 0x5c3a21, roughness: 0.65, geoms: [boxMeshData(0.18, 0.36, 0.03, 0, 0.2, 0.395)] },
        { matName: 'mat_window', color: 0x7dd3fc, roughness: 0.16, metalness: 0.2, geoms: [boxMeshData(0.22, 0.18, 0.03, -0.32, 0.34, 0.395), boxMeshData(0.22, 0.18, 0.03, 0.32, 0.34, 0.395)] },
      ],
    },
    {
      file: 'casa_media.glb',
      name: 'CasaMedia',
      parts: [
        { matName: 'mat_yard', color: 0x8ea87f, roughness: 0.9, geoms: [boxMeshData(1.74, 0.02, 1.74, 0, 0.01, 0)] },
        { matName: 'mat_wall', color: 0xf8f3eb, roughness: 0.8, geoms: [boxMeshData(1.32, 0.74, 1.06, 0.06, 0.39, -0.04)] },
        { matName: 'mat_roof', color: 0x475569, roughness: 0.68, geoms: [boxMeshData(1.42, 0.1, 1.16, 0.06, 0.8, -0.04)] },
        { matName: 'mat_door', color: 0x451a03, roughness: 0.62, geoms: [boxMeshData(0.2, 0.38, 0.03, 0, 0.21, 0.5)] },
        { matName: 'mat_window', color: 0x93c5fd, roughness: 0.15, metalness: 0.25, geoms: [boxMeshData(0.32, 0.22, 0.03, 0.42, 0.52, 0.5), boxMeshData(0.32, 0.22, 0.03, -0.34, 0.52, 0.5)] },
      ],
    },
    {
      file: 'condominio.glb',
      name: 'Condominio',
      parts: [
        { matName: 'mat_plinth', color: 0xd6d3cd, roughness: 0.86, geoms: [boxMeshData(1.78, 0.03, 1.78, 0, 0.015, 0)] },
        { matName: 'mat_tower', color: 0xe7dfd3, roughness: 0.78, geoms: [boxMeshData(1.48, 1.48, 1.18, 0, 0.77, -0.1)] },
        { matName: 'mat_trim', color: 0x334155, roughness: 0.55, metalness: 0.25, geoms: [boxMeshData(1.54, 0.1, 1.24, 0, 1.54, -0.1), boxMeshData(0.42, 0.08, 0.32, 0, 0.42, 0.54)] },
        { matName: 'mat_door', color: 0x1e293b, roughness: 0.4, geoms: [boxMeshData(0.28, 0.38, 0.04, 0, 0.21, 0.5)] },
        { matName: 'mat_glass', color: 0x60a5fa, roughness: 0.14, metalness: 0.3, geoms: [boxMeshData(1.22, 0.88, 0.03, 0, 0.96, 0.5)] },
      ],
    },
    {
      file: 'padaria.glb',
      name: 'Padaria',
      parts: [
        { matName: 'mat_pave', color: 0xdad5c8, roughness: 0.88, geoms: [boxMeshData(1.78, 0.02, 1.78, 0, 0.01, 0)] },
        { matName: 'mat_wall', color: 0xfef3c7, roughness: 0.82, geoms: [boxMeshData(1.3, 0.72, 1.08, 0, 0.38, -0.08)] },
        { matName: 'mat_awning', color: 0xc2410c, roughness: 0.7, geoms: [boxMeshData(1.24, 0.08, 0.34, 0, 0.48, 0.58)] },
        { matName: 'mat_door', color: 0x78350f, roughness: 0.62, geoms: [boxMeshData(0.24, 0.38, 0.03, 0.06, 0.21, 0.47)] },
        { matName: 'mat_glass', color: 0xbae6fd, roughness: 0.15, geoms: [boxMeshData(0.46, 0.24, 0.03, -0.34, 0.26, 0.47)] },
      ],
    },
    {
      file: 'mercado.glb',
      name: 'Mercado',
      parts: [
        { matName: 'mat_pave', color: 0xcbd5e1, roughness: 0.88, geoms: [boxMeshData(1.82, 0.02, 1.82, 0, 0.01, 0)] },
        { matName: 'mat_wall', color: 0xf1f5f9, roughness: 0.78, geoms: [boxMeshData(1.52, 0.84, 1.28, 0, 0.44, -0.08)] },
        { matName: 'mat_accent', color: 0x15803d, roughness: 0.55, geoms: [boxMeshData(1.56, 0.18, 1.32, 0, 0.9, -0.08)] },
        { matName: 'mat_door', color: 0x0f172a, roughness: 0.25, geoms: [boxMeshData(0.36, 0.4, 0.04, 0, 0.22, 0.57)] },
        { matName: 'mat_glass', color: 0x7dd3fc, roughness: 0.14, geoms: [boxMeshData(0.4, 0.28, 0.03, -0.48, 0.28, 0.57), boxMeshData(0.4, 0.28, 0.03, 0.48, 0.28, 0.57)] },
      ],
    },
    {
      file: 'escola.glb',
      name: 'Escola',
      parts: [
        { matName: 'mat_court', color: 0xd6d3c9, roughness: 0.88, geoms: [boxMeshData(1.84, 0.02, 1.84, 0, 0.01, 0)] },
        { matName: 'mat_wall', color: 0xfef9e7, roughness: 0.8, geoms: [boxMeshData(1.6, 0.96, 1.38, 0, 0.5, -0.06)] },
        { matName: 'mat_roof', color: 0x1d4ed8, roughness: 0.6, geoms: [boxMeshData(1.66, 0.14, 1.44, 0, 1.03, -0.06)] },
        { matName: 'mat_door', color: 0x7c2d12, roughness: 0.65, geoms: [boxMeshData(0.34, 0.42, 0.04, 0, 0.23, 0.64)] },
        { matName: 'mat_glass', color: 0x93c5fd, roughness: 0.15, geoms: [boxMeshData(0.46, 0.24, 0.03, -0.48, 0.62, 0.64), boxMeshData(0.46, 0.24, 0.03, 0.48, 0.62, 0.64)] },
      ],
    },
    {
      file: 'prefeitura.glb',
      name: 'Prefeitura',
      parts: [
        { matName: 'mat_steps', color: 0xe2e8f0, roughness: 0.8, geoms: [boxMeshData(1.82, 0.05, 1.72, 0, 0.025, 0)] },
        { matName: 'mat_wall', color: 0xf8fafc, roughness: 0.72, geoms: [boxMeshData(1.52, 1.08, 1.14, 0, 0.59, -0.08)] },
        { matName: 'mat_columns', color: 0xcbd5e1, roughness: 0.6, geoms: [cylinderMeshData(0.05, 0.055, 0.85, 8, -0.45, 0.48, 0.54), cylinderMeshData(0.05, 0.055, 0.85, 8, -0.18, 0.48, 0.54), cylinderMeshData(0.05, 0.055, 0.85, 8, 0.18, 0.48, 0.54), cylinderMeshData(0.05, 0.055, 0.85, 8, 0.45, 0.48, 0.54)] },
        { matName: 'mat_dome', color: 0x496b57, roughness: 0.45, metalness: 0.35, geoms: [boxMeshData(1.58, 0.12, 1.24, 0, 1.18, -0.04), sphereMeshData(0.32, 8, 10, 0, 1.32, -0.08)] },
        { matName: 'mat_door', color: 0x334155, roughness: 0.45, geoms: [boxMeshData(0.3, 0.44, 0.04, 0, 0.27, 0.5)] },
      ],
    },
    {
      file: 'praca.glb',
      name: 'Praca',
      parts: [
        { matName: 'mat_grass', color: 0x6f9e52, roughness: 0.92, geoms: [boxMeshData(1.88, 0.02, 1.88, 0, 0.01, 0)] },
        { matName: 'mat_stone', color: 0xd6d3c9, roughness: 0.84, geoms: [cylinderMeshData(0.46, 0.48, 0.03, 16, 0, 0.025, 0), boxMeshData(0.36, 0.026, 1.86, 0, 0.022, 0), boxMeshData(1.86, 0.026, 0.36, 0, 0.022, 0)] },
        { matName: 'mat_fountain', color: 0xe2e8f0, roughness: 0.6, geoms: [cylinderMeshData(0.18, 0.2, 0.14, 14, 0, 0.09, 0), cylinderMeshData(0.04, 0.05, 0.28, 10, 0, 0.22, 0)] },
        { matName: 'mat_water', color: 0x38bdf8, roughness: 0.12, metalness: 0.15, geoms: [cylinderMeshData(0.15, 0.15, 0.04, 14, 0, 0.15, 0)] },
        { matName: 'mat_benches', color: 0x9a6b42, roughness: 0.78, geoms: [boxMeshData(0.24, 0.05, 0.075, 0, 0.06, 0.5), boxMeshData(0.24, 0.05, 0.075, 0, 0.06, -0.5), boxMeshData(0.075, 0.05, 0.24, 0.5, 0.06, 0), boxMeshData(0.075, 0.05, 0.24, -0.5, 0.06, 0)] },
        { matName: 'mat_trunks', color: 0x62442c, roughness: 0.92, geoms: [cylinderMeshData(0.04, 0.06, 0.42, 6, -0.6, 0.22, -0.6), cylinderMeshData(0.04, 0.06, 0.42, 6, 0.6, 0.22, -0.6), cylinderMeshData(0.04, 0.06, 0.42, 6, -0.6, 0.22, 0.6), cylinderMeshData(0.04, 0.06, 0.42, 6, 0.6, 0.22, 0.6)] },
        { matName: 'mat_foliage', color: 0x4a7f3c, roughness: 0.85, geoms: [sphereMeshData(0.22, 6, 8, -0.6, 0.54, -0.6), sphereMeshData(0.22, 6, 8, 0.6, 0.54, -0.6), sphereMeshData(0.22, 6, 8, -0.6, 0.54, 0.6), sphereMeshData(0.22, 6, 8, 0.6, 0.54, 0.6)] },
      ],
    },
  ];

  for (const cfg of buildingConfigs) {
    const buf = buildStaticGlb(cfg.parts, cfg.name);
    fs.writeFileSync(path.join(OUT_DIR, 'buildings', cfg.file), buf);
  }

  console.log('Generated local GLB assets successfully under public/assets/models/');
}

generateAllAssets();
