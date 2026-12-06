/**
 * Swept AABB collision for the 2D gameplay plane.
 *
 * The player never leaves the XY plane, so boxes only need two dimensions:
 * depth is a rendering concern. Movement is resolved one axis at a time and
 * each axis is swept against its full travel distance, so a fast body cannot
 * tunnel through a thin collider.
 */

/** Axis-aligned box on the gameplay plane. Z is intentionally ignored. */
export interface StaticCollider {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** Anything a body can collide with: the test room now, level data in Step 2. */
export interface PhysicsWorld {
  readonly colliders: readonly StaticCollider[]
}

export interface BodySize {
  halfWidth: number
  halfHeight: number
}

export interface MoveResult {
  hitWall: boolean
  hitGround: boolean
  hitCeiling: boolean
}

/**
 * Contact is allowed to be this loose so a body resting exactly on a surface
 * is not treated as overlapping it (which would block horizontal movement).
 */
const CONTACT_EPSILON = 0.001

export function boxCollider(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): StaticCollider {
  return { minX, minY, maxX, maxY }
}

/**
 * Moves an AABB body by (deltaX, deltaY), stopping at the first collider on
 * each axis. X resolves before Y so running and landing at the same time
 * resolves into a wall slide / floor landing instead of a corner snag.
 */
export function moveBody(
  world: PhysicsWorld,
  position: { x: number; y: number },
  size: BodySize,
  deltaX: number,
  deltaY: number,
): MoveResult {
  const hitWall = sweepX(world, position, size, deltaX)
  const { hitGround, hitCeiling } = sweepY(world, position, size, deltaY)

  return { hitWall, hitGround, hitCeiling }
}

function sweepX(
  world: PhysicsWorld,
  position: { x: number; y: number },
  { halfWidth, halfHeight }: BodySize,
  delta: number,
): boolean {
  if (delta === 0) return false

  const startMinX = position.x - halfWidth
  const startMaxX = position.x + halfWidth
  const minY = position.y - halfHeight
  const maxY = position.y + halfHeight

  let targetX = position.x + delta
  let hit = false

  for (const collider of world.colliders) {
    // Ignore boxes the body is standing on top of or hanging beneath.
    if (maxY <= collider.minY + CONTACT_EPSILON) continue
    if (minY >= collider.maxY - CONTACT_EPSILON) continue

    if (delta > 0) {
      if (startMaxX > collider.minX + CONTACT_EPSILON) continue
      const limit = collider.minX - halfWidth
      if (limit < targetX) {
        targetX = limit
        hit = true
      }
    } else {
      if (startMinX < collider.maxX - CONTACT_EPSILON) continue
      const limit = collider.maxX + halfWidth
      if (limit > targetX) {
        targetX = limit
        hit = true
      }
    }
  }

  position.x = targetX
  return hit
}

function sweepY(
  world: PhysicsWorld,
  position: { x: number; y: number },
  { halfWidth, halfHeight }: BodySize,
  delta: number,
): { hitGround: boolean; hitCeiling: boolean } {
  if (delta === 0) return { hitGround: false, hitCeiling: false }

  const startMinY = position.y - halfHeight
  const startMaxY = position.y + halfHeight
  const minX = position.x - halfWidth
  const maxX = position.x + halfWidth

  let targetY = position.y + delta
  let hitGround = false
  let hitCeiling = false

  for (const collider of world.colliders) {
    // Ignore boxes the body is standing beside.
    if (maxX <= collider.minX + CONTACT_EPSILON) continue
    if (minX >= collider.maxX - CONTACT_EPSILON) continue

    if (delta > 0) {
      if (startMaxY > collider.minY + CONTACT_EPSILON) continue
      const limit = collider.minY - halfHeight
      if (limit < targetY) {
        targetY = limit
        hitCeiling = true
      }
    } else {
      if (startMinY < collider.maxY - CONTACT_EPSILON) continue
      const limit = collider.maxY + halfHeight
      if (limit > targetY) {
        targetY = limit
        hitGround = true
      }
    }
  }

  position.y = targetY
  return { hitGround, hitCeiling }
}
