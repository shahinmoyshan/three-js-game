import * as THREE from 'three'
import type { CameraBounds } from '../core/camera'
import { boxCollider, type PhysicsWorld, type StaticCollider } from '../systems/physics'

/**
 * Step 1 grey-box test room.
 *
 * This is temporary, authored-in-code content that exercises every movement
 * verb: a start floor, a jumpable wall, a gap, rising platforms, a low ceiling,
 * a wider gap, and a final high ledge. Step 2 replaces this with JSON level
 * data loaded by the level pipeline.
 */

const BLOCK_DEPTH = 1.8
/** Front face of platform boxes; the player plane sits in front of it. */
const BLOCK_FRONT_Z = -0.1
const BLOCK_CENTER_Z = BLOCK_FRONT_Z - BLOCK_DEPTH / 2

interface Block {
  name: string
  minX: number
  minY: number
  maxX: number
  maxY: number
  material: THREE.Material
}

export interface TestRoom extends PhysicsWorld {
  readonly root: THREE.Group
  /** Feet position of the player spawn. */
  readonly spawn: { x: number; y: number }
  readonly deathY: number
  readonly cameraBounds: CameraBounds
}

export function createTestRoom(): TestRoom {
  const root = new THREE.Group()
  root.name = 'test-room'

  const material = (color: number, roughness = 0.9): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.02 })

  const groundMaterial = material(0x4a6570)
  const stepMaterial = material(0x55757d)
  const ledgeMaterial = material(0x45646d)
  const highMaterial = material(0x3b5861)
  const wallMaterial = material(0x6b8a8e, 0.8)
  const ceilingMaterial = material(0x334c55)

  const blocks: Block[] = [
    // Start floor, then a wall to run into and jump over.
    { name: 'start-floor', minX: -8, minY: -1.6, maxX: 9, maxY: 0, material: groundMaterial },
    { name: 'start-wall', minX: 4.6, minY: 0, maxX: 5.4, maxY: 1.3, material: wallMaterial },

    // Step up across a pit, then a second higher step.
    { name: 'step-low', minX: 11.5, minY: -1.6, maxX: 17.5, maxY: 1, material: stepMaterial },
    { name: 'step-mid', minX: 17.5, minY: -1.6, maxX: 22, maxY: 2.2, material: ledgeMaterial },

    // Low ceiling over the first platform: walk under, bonk while jumping.
    { name: 'ceiling-test', minX: 13, minY: 3.2, maxX: 16.5, maxY: 3.8, material: ceilingMaterial },

    // Wider gap at platform height, then a final high ledge.
    { name: 'gap-landing', minX: 24.5, minY: -1.6, maxX: 31, maxY: 2.2, material: ledgeMaterial },
    { name: 'step-high', minX: 31, minY: -1.6, maxX: 36, maxY: 3.6, material: highMaterial },

    // Room boundaries.
    { name: 'end-wall', minX: 36, minY: -1.6, maxX: 37.5, maxY: 8, material: wallMaterial },
    { name: 'left-wall', minX: -9.5, minY: -1.6, maxX: -8, maxY: 8, material: wallMaterial },
  ]

  const colliders: StaticCollider[] = []

  for (const block of blocks) {
    const width = block.maxX - block.minX
    const height = block.maxY - block.minY
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, BLOCK_DEPTH),
      block.material,
    )
    mesh.name = block.name
    mesh.position.set(
      (block.minX + block.maxX) / 2,
      (block.minY + block.maxY) / 2,
      BLOCK_CENTER_Z,
    )
    mesh.castShadow = true
    mesh.receiveShadow = true
    root.add(mesh)

    colliders.push(boxCollider(block.minX, block.minY, block.maxX, block.maxY))
  }

  // A quiet backdrop gives the grey-box some readable depth without art.
  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(120, 40),
    new THREE.MeshBasicMaterial({ color: 0x16262c }),
  )
  backdrop.name = 'backdrop'
  backdrop.position.set(14, 12, -7)
  root.add(backdrop)

  return {
    root,
    colliders,
    spawn: { x: -5, y: 0.05 },
    deathY: -3,
    cameraBounds: { minX: -3, maxX: 31, minY: 1.2, maxY: 5.2 },
  }
}
