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
  /** Optional surface name (level platform name) for surface feedback like footstep SFX. */
  name?: string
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
  /** First collider resolved during this move, if any. Used for surface feedback (e.g. footstep SFX). */
  hitCollider: StaticCollider | null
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
  const wallResult = sweepX(world, position, size, deltaX)
  const groundResult = sweepY(world, position, size, deltaY)

  const hitCollider = wallResult.hit ? wallResult.collider : groundResult.hitGround ? groundResult.collider : null

  return {
    hitWall: wallResult.hit,
    hitGround: groundResult.hitGround,
    hitCeiling: groundResult.hitCeiling,
    hitCollider,
  }
}

function sweepX(
  world: PhysicsWorld,
  position: { x: number; y: number },
  { halfWidth, halfHeight }: BodySize,
  delta: number,
): { hit: boolean; collider: StaticCollider | null } {
  if (delta === 0) return { hit: false, collider: null }

  const startMinX = position.x - halfWidth
  const startMaxX = position.x + halfWidth
  const minY = position.y - halfHeight
  const maxY = position.y + halfHeight

  let targetX = position.x + delta
  let hit = false
  let hitCollider: StaticCollider | null = null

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
        hitCollider = collider
      }
    } else {
      if (startMinX < collider.maxX - CONTACT_EPSILON) continue
      const limit = collider.maxX + halfWidth
      if (limit > targetX) {
        targetX = limit
        hit = true
        hitCollider = collider
      }
    }
  }

  position.x = targetX
  return { hit, collider: hitCollider }
}

function sweepY(
  world: PhysicsWorld,
  position: { x: number; y: number },
  { halfWidth, halfHeight }: BodySize,
  delta: number,
): { hitGround: boolean; hitCeiling: boolean; collider: StaticCollider | null } {
  if (delta === 0) return { hitGround: false, hitCeiling: false, collider: null }

  const startMinY = position.y - halfHeight
  const startMaxY = position.y + halfHeight
  const minX = position.x - halfWidth
  const maxX = position.x + halfWidth

  let targetY = position.y + delta
  let hitGround = false
  let hitCeiling = false
  let hitCollider: StaticCollider | null = null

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
        hitCollider = collider
      }
    } else {
      if (startMinY < collider.maxY - CONTACT_EPSILON) continue
      const limit = collider.maxY + halfHeight
      if (limit > targetY) {
        targetY = limit
        hitGround = true
        hitCollider = collider
      }
    }
  }

  position.y = targetY
  return { hitGround, hitCeiling, collider: hitCollider }
}
