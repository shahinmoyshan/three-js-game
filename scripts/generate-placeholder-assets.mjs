#!/usr/bin/env node
/**
 * Generates the tiny grey-box fixtures used by the Step 0 debug stage:
 * a cube model, a checker texture, and a UI blip.
 *
 * These are placeholders, not production art. Real Blender-exported assets
 * will replace them once the level pipeline (Step 2) and art pass (Step 7)
 * exist. Re-run with `npm run assets:placeholders`.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function write(relativePath, data) {
  const destination = join(root, relativePath)
  mkdirSync(dirname(destination), { recursive: true })
  writeFileSync(destination, data)
  console.log(`wrote ${relativePath} (${data.length} bytes)`)
}

// -- Cube GLB --------------------------------------------------------------

function createCubeGlb() {
  const faces = [
    { normal: [1, 0, 0], corners: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]] },
    { normal: [-1, 0, 0], corners: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]] },
    { normal: [0, 1, 0], corners: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]] },
    { normal: [0, -1, 0], corners: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]] },
    { normal: [0, 0, 1], corners: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] },
    { normal: [0, 0, -1], corners: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]] },
  ]

  const positions = new Float32Array(24 * 3)
  const normals = new Float32Array(24 * 3)
  const indices = new Uint16Array(36)

  faces.forEach((face, faceIndex) => {
    const base = faceIndex * 4
    face.corners.forEach((corner, cornerIndex) => {
      const offset = (base + cornerIndex) * 3
      positions[offset] = corner[0]
      positions[offset + 1] = corner[1]
      positions[offset + 2] = corner[2]
      normals[offset] = face.normal[0]
      normals[offset + 1] = face.normal[1]
      normals[offset + 2] = face.normal[2]
    })
    const indexBase = faceIndex * 6
    indices[indexBase] = base
    indices[indexBase + 1] = base + 1
    indices[indexBase + 2] = base + 2
    indices[indexBase + 3] = base
    indices[indexBase + 4] = base + 2
    indices[indexBase + 5] = base + 3
  })

  const buffer = Buffer.concat([
    Buffer.from(positions.buffer),
    Buffer.from(normals.buffer),
    Buffer.from(indices.buffer),
  ])

  const gltf = {
    asset: { version: '2.0', generator: 'lana-3js placeholder generator' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'TestCube' }],
    meshes: [
      {
        name: 'TestCube',
        primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }],
      },
    ],
    materials: [
      {
        name: 'GreyBox',
        pbrMetallicRoughness: {
          baseColorFactor: [0.63, 0.72, 0.76, 1],
          metallicFactor: 0.06,
          roughnessFactor: 0.62,
        },
      },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 24,
        type: 'VEC3',
        min: [-0.5, -0.5, -0.5],
        max: [0.5, 0.5, 0.5],
      },
      { bufferView: 1, componentType: 5126, count: 24, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: 36, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.byteLength, target: 34962 },
      { buffer: 0, byteOffset: positions.byteLength, byteLength: normals.byteLength, target: 34962 },
      {
        buffer: 0,
        byteOffset: positions.byteLength + normals.byteLength,
        byteLength: indices.byteLength,
        target: 34963,
      },
    ],
    buffers: [{ byteLength: buffer.byteLength }],
  }

  const jsonChunk = encodeChunk('JSON', Buffer.from(JSON.stringify(gltf), 'utf8'), 0x20)
  const binChunk = encodeChunk('BIN', buffer, 0x00)

  const header = Buffer.alloc(12)
  header.writeUInt32LE(0x46546c67, 0) // "glTF"
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(12 + jsonChunk.length + binChunk.length, 8)

  return Buffer.concat([header, jsonChunk, binChunk])
}

function encodeChunk(type, data, paddingByte) {
  const padding = (4 - (data.length % 4)) % 4
  const padded = Buffer.concat([data, Buffer.alloc(padding, paddingByte)])

  const header = Buffer.alloc(8)
  header.writeUInt32LE(padded.length, 0)
  header.writeUInt32LE(type === 'JSON' ? 0x4e4f534a : 0x004e4942, 4)

  return Buffer.concat([header, padded])
}

// -- Checker PNG -----------------------------------------------------------

function createCheckerPng(size, cell) {
  const bytesPerRow = 1 + size * 3
  const raw = Buffer.alloc(bytesPerRow * size)

  const dark = [0x2c, 0x41, 0x4a]
  const light = [0x3d, 0x56, 0x61]

  for (let y = 0; y < size; y += 1) {
    raw[y * bytesPerRow] = 0 // no filter
    for (let x = 0; x < size; x += 1) {
      const isLight = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 0
      const color = isLight ? light : dark
      const offset = y * bytesPerRow + 1 + x * 3
      raw[offset] = color[0]
      raw[offset + 1] = color[1]
      raw[offset + 2] = color[2]
    }
  }

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // truecolor RGB
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    encodePngChunk('IHDR', ihdr),
    encodePngChunk('IDAT', deflateSync(raw)),
    encodePngChunk('IEND', Buffer.alloc(0)),
  ])
}

function encodePngChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii')
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0)
  return Buffer.concat([length, typeBytes, data, crc])
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

// -- Blip WAV --------------------------------------------------------------

function createBlipWav() {
  const sampleRate = 22050
  const duration = 0.3
  const sampleCount = Math.floor(sampleRate * duration)
  const samples = Buffer.alloc(sampleCount * 2)

  for (let i = 0; i < sampleCount; i += 1) {
    const t = i / sampleRate
    const fadeIn = Math.min(1, t / 0.01)
    const fadeOut = Math.min(1, (duration - t) / 0.08)
    const envelope = Math.max(0, Math.min(fadeIn, fadeOut))
    const value = Math.sin(2 * Math.PI * 720 * t) * 0.22 * envelope
    samples.writeInt16LE(Math.round(value * 0x7fff), i * 2)
  }

  const header = Buffer.alloc(44)
  header.write('RIFF', 0, 'ascii')
  header.writeUInt32LE(36 + samples.length, 4)
  header.write('WAVE', 8, 'ascii')
  header.write('fmt ', 12, 'ascii')
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20) // PCM
  header.writeUInt16LE(1, 22) // mono
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28) // byte rate
  header.writeUInt16LE(2, 32) // block align
  header.writeUInt16LE(16, 34) // bits per sample
  header.write('data', 36, 'ascii')
  header.writeUInt32LE(samples.length, 40)

  return Buffer.concat([header, samples])
}

// -- Entry point -----------------------------------------------------------

write('public/models/test-cube.glb', createCubeGlb())
write('public/textures/test-checker.png', createCheckerPng(64, 8))
write('public/audio/test-blip.wav', createBlipWav())
