/**
 * Step 2.4 — Depth layers for 2.5D staging.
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

export const DEPTH_LAYERS = {
  /** Furthest back - sky/horizon/large scenery */
  BACKGROUND: 0,
  /** Midground - distant platforms, decorations */
  MIDGROUND: 1,
  /** Gameplay plane - where the action happens */
  GAMEPLAY: 2,
  /** Foreground - elements close to camera, UI-like elements */
  FOREGROUND: 3,
} as const

export type DepthLayerKey = keyof typeof DEPTH_LAYERS

// Simple flat lookup — avoid Record type indexing headaches
const DEPTH_Z_MAP: Record<number, number> = {
  [DEPTH_LAYERS.BACKGROUND]: -10,
  [DEPTH_LAYERS.MIDGROUND]: -5,
  [DEPTH_LAYERS.GAMEPLAY]: 0,
  [DEPTH_LAYERS.FOREGROUND]: 2,
}

export function getZForLayer(layer: DepthLayerKey): number {
  const key = DEPTH_LAYERS[layer]
  return DEPTH_Z_MAP[key]
}

export function isLayerForeground(layer: DepthLayerKey): boolean {
  // Compare by value: cast both to number for the check
  return Number(layer) === DEPTH_LAYERS.FOREGROUND
}

export function isLayerBackground(layer: DepthLayerKey): boolean {
  return Number(layer) === DEPTH_LAYERS.BACKGROUND
}