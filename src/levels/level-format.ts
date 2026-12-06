/**
 * Step 2.1 — Level format JSON schema
 *
 * Describes a level as platforms (AABBs), spawn/death points, camera bounds,
 * and optional per-player tuning. Content creators author JSON files that this
 * loader turns into Three.js meshes, colliders, and gameplay parameters.
 */

import * as THREE from 'three'

/** Trigger configuration parsed from level JSON. */
export interface TriggerConfig {
  /** Unique trigger identifier. */
  id: string
  /** Type of trigger (e.g., "area", "pressure-plate") */
  type: string
  /** Position of the trigger area. */
  position: { x: number; y: number }
  /** Size of the trigger area. */
  size: { width: number; height: number }
  /** Callback when player enters the trigger area. */
  onEnter?: string
  /** Callback when player exits the trigger area. */
  onExit?: string
}

/** Enemy data parsed from level JSON. */
export interface EnemyLevelData {
  /** Unique enemy identifier. */
  id: string
  /** Spawn position. */
  spawn: { x: number; y: number }
  /** Optional waypoints for patrol enemies. */
  waypoints?: Array<{ x: number; y: number }>
  /** Optional vision range. */
  visionRange?: number
  /** Optional vision angle. */
  visionAngle?: number
}

/** A 2D axis-aligned box on the gameplay plane (Z is ignored). */
export interface StaticCollider {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** Complete description of a level loaded from JSON. */
export interface LevelData {
  /** Unique level identifier. */
  id: string
  /** Name/label for the level. */
  name: string
  /** Platforms/obstacles as axis-aligned boxes. */
  platforms: Array<{
    /** X coordinate of the left edge. */
    minX: number
    /** Y coordinate of the bottom edge. */
    minY: number
    /** X coordinate of the right edge. */
    maxX: number
    /** Y coordinate of the top edge. */
    maxY: number
    /** Optional Three.js material color number (for quick procedural lookup). */
    color?: number
    /** Optional name for debugging. */
    name?: string
  }>
  /** Player spawn point. */
  spawn: { x: number; y: number }
  /** Falling below this Y respawns the player. */
  deathY: number
  /** Camera bounds the rig will not exceed. */
  cameraBounds: { minX: number; maxX: number; minY: number; maxY: number }
  /** Optional level-specific tuning overrides. */
  tuning?: Partial<{
    playerHalfWidth: number
    playerHalfHeight: number
  }>
  /** Optional enemy data. */
  enemies: EnemyLevelData[]
}

/** Result from loading a level, before assets are fully resolved. */
export interface LevelLoadResult {
  /** True if the level was parsed successfully. */
  success: boolean
  /** Error message if parsing failed. */
  error?: string
  /** Three.js Group containing all level meshes. */
  root: THREE.Group
  /** Colliders derived from level platforms. */
  colliders: StaticCollider[]
  /** Player spawn position. */
  spawn: { x: number; y: number }
  /** Falling below this Y respawns the player. */
  deathY: number
  /** Camera bounds the rig will not exceed. */
  cameraBounds: { minX: number; maxX: number; minY: number; maxY: number }
  /** Meshes that were created (for cleanup/debug). */
  meshes: THREE.Mesh[]
  /** Enemy definitions loaded from the level JSON. */
  enemies: EnemyLevelData[]
}

/**
 * Parses a raw JSON object into a LevelData value.
 * Returns an error object if the schema is invalid.
 */
export function createLevelDataFromJSON(
  raw: unknown
): LevelData | { error: string } {
  if (!raw || typeof raw !== 'object') {
    return { error: 'Level data is not a valid object' }
  }

  const obj = raw as Record<string, unknown>

  // Required fields check
  const required: string[] = [
    'id',
    'name',
    'platforms',
    'spawn',
    'deathY',
    'cameraBounds',
  ]
  for (const field of required) {
    if (!(field in obj)) {
      return { error: `Missing required field: ${field}` }
    }
  }

  // Validate platforms
  let platforms: Array<{
    minX: number
    minY: number
    maxX: number
    maxY: number
  }> = []

  if (Array.isArray(obj.platforms)) {
    for (const p of obj.platforms) {
      if (
        typeof (p as Record<string, unknown>).minX === 'number' &&
        typeof (p as Record<string, unknown>).minY === 'number' &&
        typeof (p as Record<string, unknown>).maxX === 'number' &&
        typeof (p as Record<string, unknown>).maxY === 'number'
      ) {
        platforms.push({
          minX: (p as Record<string, unknown>).minX as number,
          minY: (p as Record<string, unknown>).minY as number,
          maxX: (p as Record<string, unknown>).maxX as number,
          maxY: (p as Record<string, unknown>).maxY as number,
        })
      }
    }
  }

  // Validate spawn
  const spawnRaw = obj.spawn as Record<string, unknown>
  const spawn: { x: number; y: number } = {
    x: typeof spawnRaw.x === 'number' ? spawnRaw.x : 0,
    y: typeof spawnRaw.y === 'number' ? spawnRaw.y : 0,
  }

  // Validate deathY
  const deathY: number = typeof obj.deathY === 'number' ? obj.deathY : -3

  // Validate cameraBounds
  const cbRaw = obj.cameraBounds as Record<string, unknown>
  const cameraBounds: {
    minX: number
    maxX: number
    minY: number
    maxY: number
  } = {
    minX: typeof cbRaw.minX === 'number' ? cbRaw.minX : 0,
    maxX: typeof cbRaw.maxX === 'number' ? cbRaw.maxX : 0,
    minY: typeof cbRaw.minY === 'number' ? cbRaw.minY : 0,
    maxY: typeof cbRaw.maxY === 'number' ? cbRaw.maxY : 0,
  }

  // Validate enemies
  const rawEnemies = obj.enemies as EnemyLevelData[] | undefined
  let enemies: EnemyLevelData[] = []
  if (Array.isArray(rawEnemies)) {
    for (const e of rawEnemies) {
      if (e.id && typeof e.spawn === 'object') {
        enemies.push({
          id: e.id,
          spawn: { x: e.spawn.x, y: e.spawn.y },
          waypoints: e.waypoints,
          visionRange: e.visionRange,
          visionAngle: e.visionAngle,
        })
      }
    }
  }

  return {
    id: typeof obj.id === 'string' ? obj.id : 'unknown',
    name: typeof obj.name === 'string' ? obj.name : 'Unnamed Level',
    platforms,
    spawn,
    deathY,
    cameraBounds,
    tuning: obj.tuning as Partial<{
      playerHalfWidth: number
      playerHalfHeight: number
    }>,
    enemies,
  }
}

/**
 * Step 2.2 — Level loader that reads JSON and creates meshes + colliders.
 *
 * The level JSON describes gameplay geometry as simple AABBs. This function
 * creates Three.js BoxMesh instances for visual representation and StaticCollider
 * objects for physics interaction. An optional GLB path can be provided for
 * prettier visual meshes, but the default uses colored boxes.
 */
export function loadLevelFromJSON(
  data: LevelData,
  _paths?: { glb?: string; collisionJson?: string }
): LevelLoadResult {
  const root = new THREE.Group()
  root.name = `level-${data.id}`

  const colliders: StaticCollider[] = []
  const meshes: THREE.Mesh[] = []

  // Create platform meshes and colliders from JSON definitions
  for (const platform of data.platforms) {
    const width = platform.maxX - platform.minX
    const height = platform.maxY - platform.minY

    // Create collision collider
    colliders.push({
      minX: platform.minX,
      minY: platform.minY,
      maxX: platform.maxX,
      maxY: platform.maxY,
    })

    // Create visual mesh material
    const color = platform.color !== undefined ? platform.color : 0x55757d
    const material = new THREE.MeshStandardMaterial({
      color: color,
      roughness: 0.9,
      metalness: 0.02,
    })

    // Create visual box geometry
    const geometry = new THREE.BoxGeometry(width, height, 1.8)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = platform.name || `platform-${platform.minX}-${platform.minY}`
    mesh.castShadow = true
    mesh.receiveShadow = true

    // Position the mesh at the center of its bounds, on the gameplay plane
    mesh.position.set(
      platform.minX + width / 2,
      platform.minY + height / 2,
      0 // gameplay plane Z
    )

    root.add(mesh)
    meshes.push(mesh)
  }

  return {
    success: true,
    root,
    colliders,
    spawn: data.spawn,
    deathY: data.deathY,
    cameraBounds: data.cameraBounds,
    meshes,
    enemies: data.enemies,
  }
}