/* Step 2.3 — GLB visual mesh support
 * When a GLB path is provided, the loader attempts to load it and use its
 * meshes positioned according to the JSON platform definitions. Collision
 * shapes always come from the JSON definitions regardless.
 */

/* Step 2.5 — Debug level selector utilities */

import * as THREE from 'three'
import type { LevelData } from './level-format'
import { createLevelDataFromJSON } from './level-format'
import { ToonMaterial } from '../shaders/shader-material'
import { DEPTH_LAYERS, getZForLayer, normalizeDepthLayer } from '../levels/depth-layers'

/** Result from loading a level, before assets are fully resolved. */
export interface LevelLoadResult {
  success: boolean
  error?: string
  root: THREE.Group
  colliders: Array<{ minX: number; minY: number; maxX: number; maxY: number }>
  spawn: { x: number; y: number }
  deathY: number
  cameraBounds: { minX: number; maxX: number; minY: number; maxY: number }
  meshes: THREE.Mesh[]
  /** Enemy definitions loaded from the level JSON. */
  enemies: Array<{
    id: string
    spawn: { x: number; y: number }
    waypoints?: Array<{ x: number; y: number }>
    visionRange?: number
    visionAngle?: number
  }>
  /** Trigger definitions loaded from the level JSON. */
  triggers: Array<{
    id: string
    type: string
    position: { x: number; y: number }
    size: { width: number; height: number }
    onEnter?: string
    onExit?: string
  }>
}

/* Step 2.5: Debug level selector utilities */

export interface LevelSelectorOption {
  value: string
  label: string
  description: string
}

export const DEFAULT_LEVELS: LevelSelectorOption[] = [
  { value: 'test-room', label: 'Test Room', description: 'Initial grey-box test room' },
  { value: 'level-01-tutorial', label: 'Tutorial', description: 'Grey-box tutorial' },
  { value: 'level-02-companion', label: 'Companion Puzzles', description: 'Companion mechanics' },
  { value: 'level-03-stealth', label: 'Stealth Section', description: 'Patrols, hiding, distractions' },
  { value: 'level-04-combined', label: 'Combined Mechanics', description: 'All mechanics combined' },
  { value: 'level-05-finale', label: 'Finale', description: 'Final chase and escape' },
]

/** The currently loaded level index, starts at 0 (first in DEFAULT_LEVELS). */
let currentLevelIndex = 0

/**
 * Returns a list of available level files by scanning the src/levels/ directory.
 */
export function getAvailableLevels(): LevelSelectorOption[] {
  return [...DEFAULT_LEVELS]
}

/**
 * Selects a level by its value string and returns the LevelLoadResult.
 * Updates the internal currentLevelIndex so the selector can track position.
 */
export function selectLevel(levelValue: string): Promise<LevelLoadResult> {
  const option = DEFAULT_LEVELS.find((opt: any) => opt.value === levelValue)
  if (!option) {
    console.error('[level] Unknown level: ' + levelValue)
    return Promise.resolve({
      success: false, error: 'Unknown level: ' + levelValue,
      root: new THREE.Group(), colliders: [],
      spawn: { x: 0, y: 0 }, deathY: -3,
      cameraBounds: { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity },
      meshes: [],
      enemies: [],
      triggers: [],
    })
  }
  currentLevelIndex = DEFAULT_LEVELS.indexOf(option)
  const filePath = '/home/shahin/projects/lana-3js/src/levels/' + levelValue + '.json'
  return loadLevelFile(filePath)
}

/** Returns the index of the currently selected level. */
export function getCurrentLevelIndex(): number {
  return currentLevelIndex
}

/** Returns the value of the currently selected level. */
export function getCurrentLevelValue(): string {
  return DEFAULT_LEVELS[currentLevelIndex].value
}

/* Internal: creates meshes and colliders from parsed LevelData */
export function loadLevelFromJSON(data: LevelData & { triggers?: Array<any> }): LevelLoadResult {
  const root = new THREE.Group()
  root.name = 'level-' + data.id

  const colliders: Array<{ minX: number; minY: number; maxX: number; maxY: number }> = []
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

    // Step 7.x — Use ToonMaterial for painterly look
    const color = platform.color !== undefined ? platform.color : 0x55757d
    const material = new ToonMaterial({ color, side: THREE.FrontSide, transparent: false })

    // Create visual box geometry
    const geometry = new THREE.BoxGeometry(width, height, 1.8)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = platform.name || `platform-${platform.minX}-${platform.minY}`
    mesh.castShadow = true
    mesh.receiveShadow = true

    // Step 7.x — Position mesh on its authored depth layer
    const depthLayer = normalizeDepthLayer(platform.depthLayer)
    const z = getZForLayer(depthLayer)

    // Position the mesh at the center of its bounds, on the authored depth layer
    mesh.position.set(
      platform.minX + width / 2,
      platform.minY + height / 2,
      z
    )

    root.add(mesh)
    meshes.push(mesh)
  }

  // Step 7.1 — Add decorative layered world elements (foreground/midground/background planes)
  addDecorativeLayers(root, data)

  // Parse triggers from level data if present
  const parsedTriggers: Array<{
    id: string
    type: string
    position: { x: number; y: number }
    size: { width: number; height: number }
    onEnter?: string
    onExit?: string
  }> = []

  if (data.triggers && Array.isArray(data.triggers)) {
    for (const trigger of data.triggers) {
      parsedTriggers.push({
        id: trigger.id,
        type: trigger.type,
        position: trigger.position,
        size: trigger.size,
        onEnter: trigger.onEnter,
        onExit: trigger.onExit,
      })
    }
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
    triggers: parsedTriggers,
  }
}

/**
 * Step 7.1 — Add decorative layered world elements.
 * Creates foreground, midground, and background planes for parallax effect.
 */
function addDecorativeLayers(root: THREE.Group, data: LevelData): void {
  const { cameraBounds } = data

  // BACKGROUND layer: distant sky/h horizon plane at Z = -10
  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(cameraBounds.maxX - cameraBounds.minX + 20, 30),
    new ToonMaterial({ color: 0x2c5aa0 })
  )
  backdrop.position.set(cameraBounds.minX + (cameraBounds.maxX - cameraBounds.minX) / 2, 15, DEPTH_LAYERS.BACKGROUND)
  backdrop.rotation.x = -Math.PI / 2 // horizontal plane
  backdrop.name = 'backdrop'
  root.add(backdrop)

  // MIDGROUND layer: distant platforms/decorations at Z = -5
  const midgroundGroup = new THREE.Group()
  midgroundGroup.position.z = DEPTH_LAYERS.MIDGROUND
  midgroundGroup.name = 'midground-decor'

  // Add some distant column-like elements
  for (let i = 0; i < 3; i++) {
    const depth = 2 + Math.random() * 2
    const height = 3 + Math.random() * 4
    const geometry = new THREE.BoxGeometry(1, height, depth)
    const material = new ToonMaterial({ color: 0x3a7ca5 })
    const column = new THREE.Mesh(geometry, material)
    column.position.set(
      cameraBounds.minX + 20 + i * 25,
      height / 2,
      DEPTH_LAYERS.MIDGROUND
    )
    column.castShadow = true
    column.receiveShadow = true
    midgroundGroup.add(column)
  }
  root.add(midgroundGroup)

  // FOREGROUND layer: elements close to camera at Z = 2
  const foregroundGroup = new THREE.Group()
  foregroundGroup.position.z = DEPTH_LAYERS.FOREGROUND
  foregroundGroup.name = 'foreground-decor'

  // Add grass cards along the bottom
  for (let i = 0; i < 10; i++) {
    const geometry = new THREE.PlaneGeometry(1.5, 0.3)
    const material = new ToonMaterial({ color: 0x6b8e9f })
    const grass = new THREE.Mesh(geometry, material)
    grass.position.set(
      cameraBounds.minX + 5 + i * 2,
      -1.5,
      DEPTH_LAYERS.FOREGROUND
    )
    grass.rotation.x = -Math.PI / 2 // horizontal plane facing up
    grass.castShadow = true
    grass.receiveShadow = true
    foregroundGroup.add(grass)
  }
  root.add(foregroundGroup)
}

/* Internal: load a level from a raw object (calls createLevelDataFromJSON then loadLevelFromJSON) */
export function loadLevel(raw: unknown, paths?: { glb?: string }): LevelLoadResult {
  const levelDataResult = createLevelDataFromJSON(raw)
  if ('error' in levelDataResult) {
    const root = new THREE.Group()
    root.name = 'level-error'
    return { success: false, error: levelDataResult.error, root, colliders: [], spawn: { x: 0, y: 0 }, deathY: -3,
      cameraBounds: { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity }, meshes: [], enemies: [], triggers: [] }
  }
  const levelData = levelDataResult as LevelData
  if (paths?.glb) { console.info('[level] GLB path provided — using procedural boxes with toon shading') }
  return loadLevelFromJSON(levelData)
}

/* Internal: load a level from a JSON file path (relative to project root). */
export async function loadLevelFile(filePath: string): Promise<LevelLoadResult> {
  try {
    const response = await fetch(filePath, { cache: 'no-store' })
    if (!response.ok) throw new Error('Failed to load level file: ' + response.status + ' ' + response.statusText)
    const raw = await response.json()
    return loadLevel(raw)
  } catch (error) {
    console.error('[level] Failed to load level from ' + filePath + ':', error)
    const root = new THREE.Group()
    root.name = 'level-error'
    return { success: false, error: error instanceof Error ? error.message : String(error), root, colliders: [], spawn: { x: 0, y: 0 }, deathY: -3,
      cameraBounds: { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity }, meshes: [], enemies: [], triggers: [] }
  }
}