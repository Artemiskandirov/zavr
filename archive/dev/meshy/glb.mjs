// Минимальное чтение/запись GLB (одна сетка) для обработки модели Meshy без внешних библиотек.
import { readFileSync, writeFileSync } from 'node:fs';

const CT = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array, 5122: Int16Array, 5120: Int8Array };
const N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

export function readGLB(path) {
  const b = readFileSync(path), jl = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + jl).toString('utf8')), bin = 20 + jl + 8;
  const acc = i => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], C = CT[a.componentType];
    const off = bin + (v.byteOffset || 0) + (a.byteOffset || 0), n = a.count * N[a.type];
    return new C(b.buffer.slice(b.byteOffset + off, b.byteOffset + off + n * C.BYTES_PER_ELEMENT));
  };
  const p = j.meshes[0].primitives[0], out = { json: j };
  for (const [k, i] of Object.entries(p.attributes)) out[k] = acc(i);
  if (p.indices != null) out.index = acc(p.indices);
  return out;
}

// attrs: { NAME: { data: TypedArray, type: 'VEC3', normalized? } }, index: Uint32Array
export function writeGLB(path, attrs, index, extra = {}) {
  const chunks = [], views = [], accessors = [], attributes = {};
  let off = 0;
  const push = (arr, target) => {
    const pad = (4 - (off % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; }
    const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    views.push({ buffer: 0, byteOffset: off, byteLength: buf.length, target }); chunks.push(buf); off += buf.length;
    return views.length - 1;
  };
  const ctype = a => a instanceof Float32Array ? 5126 : a instanceof Uint32Array ? 5125 : a instanceof Uint16Array ? 5123 : a instanceof Uint8Array ? 5121 : a instanceof Int16Array ? 5122 : 5120;
  for (const [name, { data, type, normalized }] of Object.entries(attrs)) {
    const bv = push(data, 34962), n = N[type], count = data.length / n, a = { bufferView: bv, componentType: ctype(data), count, type };
    if (normalized) a.normalized = true;
    if (name === 'POSITION') {
      const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < data.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], data[i + k]); mx[k] = Math.max(mx[k], data[i + k]); }
      a.min = mn; a.max = mx;
    }
    accessors.push(a); attributes[name] = accessors.length - 1;
  }
  const ib = push(index, 34963);
  accessors.push({ bufferView: ib, componentType: 5125, count: index.length, type: 'SCALAR' });
  const json = Object.assign({
    asset: { version: '2.0', generator: 'zavr dev/meshy' },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'Zavr' }],
    meshes: [{ primitives: [{ attributes, indices: accessors.length - 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: .7 } }],
    accessors, bufferViews: views, buffers: [{ byteLength: off }]
  }, extra);
  let js = Buffer.from(JSON.stringify(json)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
  let bin = Buffer.concat(chunks); bin = Buffer.concat([bin, Buffer.alloc((4 - bin.length % 4) % 4)]);
  const head = Buffer.alloc(12); head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8);
  const h1 = Buffer.alloc(8); h1.writeUInt32LE(js.length, 0); h1.writeUInt32LE(0x4e4f534a, 4);
  const h2 = Buffer.alloc(8); h2.writeUInt32LE(bin.length, 0); h2.writeUInt32LE(0x004e4942, 4);
  writeFileSync(path, Buffer.concat([head, h1, js, h2, bin]));
}
