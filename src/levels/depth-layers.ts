/**
 * Depth layers for 2.5D staging.
 *
 * The gameplay camera uses a side-scrolling perspective where Z position
 * determines visual layering. These constants define where different layers
 * sit relative to the gameplay plane (Z = 0).
 *
 * Layer order from back to front:
 *   BACKGROUND  (Z = -10) — sky, horizon, distant scenery
 *   MIDGROUND   (Z = -5)  — distant platforms, far decorations
 *   GAMEPLAY    (Z = 0)   — player, interactive objects, main platforms
 *   FOREGROUND  (Z = 2)   — elements close to camera, UI-like flourishes
 *
 * Content should author geometry so that objects naturally fall into the
 * correct layer. The camera rig does not perform automatic layer sorting;
 * artists place assets at the appropriate Z position.
 */

import * as THREE from 'three'

export const DEPTH_LAYERS = {
  /** Furthest back - sky/horizon/large scenery */
  BACKGROUND: -10,
  /** Midground - distant platforms, decorations */
  MIDGROUND: -5,
  /** Gameplay plane - where the action happens */
  GAMEPLAY: 0,
  /** Foreground - elements close to camera, UI-like elements */
  FOREGROUND: 2,
} as const

export type DepthLayerKey = keyof typeof DEPTH_LAYERS

/** Normalizes a layer string from level data ("background", "midground", ...) to a canonical key. */
export function normalizeDepthLayer(value?: string): DepthLayerKey {
  const key = (value ?? 'GAMEPLAY').toUpperCase() as DepthLayerKey
  return key in DEPTH_LAYERS ? key : 'GAMEPLAY'
}

export function getZForLayer(layer: DepthLayerKey): number {
  return DEPTH_LAYERS[layer]
}

export function isLayerForeground(layer: DepthLayerKey): boolean {
  // Compare by key name: FOREGROUND sits closest to the camera
  return layer === 'FOREGROUND'
}

export function isLayerBackground(layer: DepthLayerKey): boolean {
  // Compare by key name: BACKGROUND sits furthest from the camera
  return layer === 'BACKGROUND'
}

/**
 * Applies a depth layer Z position to a Three.js object.
 * @param object - The Three.js object3D to position
 * @param layer - The depth layer key
 */
export function setObjectLayer(object: THREE.Object3D, layer: DepthLayerKey): void {
  object.position.z = getZForLayer(layer)
}

/**
 * Sets the depth layer for all children of a group that are Meshes.
 * @param group - The Three.js group to recurse into
 * @param layer - The depth layer key
 */
export function setGroupLayer(group: THREE.Group, layer: DepthLayerKey): void {
  const z = getZForLayer(layer)
  for (const child of group.children) {
    if (child instanceof THREE.Mesh) {
      child.position.z = z
    }
    // Recurse into nested groups
    if ((child as any).isGroup) {
      setGroupLayer(child as THREE.Group, layer)
    }
  }
}
