import * as THREE from 'three'
import type { InputManager } from '../core/input'
import { moveBody, type PhysicsWorld } from '../systems/physics'

/**
 * All movement constants in one place. These are the levers used to tune feel;
 * values were chosen for a forgiving, slightly floaty cinematic platformer:
 *
 * - full jump apex ~2.18 units, a tap jump ~0.45 units,
 * - walk speed 5.6 u/s covers a 2.5-unit gap with room to spare,
 * - ground acceleration reaches full speed in roughly 0.12 s.
 */
export interface PlayerTuning {
  moveSpeed: number
  sprintSpeed: number
  groundAcceleration: number
  groundDeceleration: number
  airAcceleration: number
  airDeceleration: number
  gravity: number
  /** Falling is faster than rising, a cheap way to make jumps feel snappy. */
  fallGravityMultiplier: number
  maxFallSpeed: number
  jumpVelocity: number
  /** Vertical velocity kept when jump is released while rising. */
  jumpCutMultiplier: number
  coyoteTime: number
  jumpBufferTime: number
  halfWidth: number
  halfHeight: number
  visualRadius: number
  visualHeight: number
}

export const DEFAULT_PLAYER_TUNING: PlayerTuning = {
  moveSpeed: 5.6,
  sprintSpeed: 7.8,
  groundAcceleration: 50,
  groundDeceleration: 60,
  airAcceleration: 32,
  airDeceleration: 18,
  gravity: 32,
  fallGravityMultiplier: 1.2,
  maxFallSpeed: 20,
  jumpVelocity: 11.8,
  jumpCutMultiplier: 0.45,
  coyoteTime: 0.1,
  jumpBufferTime: 0.12,
  halfWidth: 0.28,
  halfHeight: 0.75,
  visualRadius: 0.3,
  visualHeight: 1.5,
}

/** The gameplay plane sits slightly in front of the platform meshes. */
const PLAYER_PLANE_Z = 0.25

export interface PlayerOptions {
  /** Feet position. The capsule is placed half a body above it. */
  spawn: { x: number; y: number }
  /** Falling below this Y respawns the player (grey-box pits). */
  deathY: number
  tuning?: Partial<PlayerTuning>
}

/**
 * Side-scrolling character controller: horizontal acceleration, gravity,
 * variable-height jump, coyote time, and jump buffering over swept AABB
 * collision. The body is locked to a fixed Z plane.
 */
export class Player {
  readonly mesh: THREE.Group
  readonly position = new THREE.Vector2()
  readonly velocity = new THREE.Vector2()

  readonly tuning: PlayerTuning

  private readonly spawn: THREE.Vector2
  private readonly deathY: number
  private readonly visor: THREE.Mesh

  private grounded = false
  private coyoteTimer = 0
  private jumpBufferTimer = 0
  private jumpHeld = false
  private facing: 1 | -1 = 1
  private respawns = 0

  constructor({ spawn, deathY, tuning }: PlayerOptions) {
    this.tuning = { ...DEFAULT_PLAYER_TUNING, ...tuning }
    this.spawn = new THREE.Vector2(spawn.x, spawn.y + this.tuning.halfHeight)
    this.deathY = deathY

    const visual = this.buildMesh()
    this.mesh = visual.group
    this.visor = visual.visor

    this.position.copy(this.spawn)
    this.syncMesh(0)
  }

  get isGrounded(): boolean {
    return this.grounded
  }

  get coyoteRemaining(): number {
    return this.coyoteTimer
  }

  get jumpBufferRemaining(): number {
    return this.jumpBufferTimer
  }

  /** Increments on every respawn so the camera can snap without extra events. */
  get respawnCount(): number {
    return this.respawns
  }

  get halfWidth(): number {
    return this.tuning.halfWidth
  }

  get halfHeight(): number {
    return this.tuning.halfHeight
  }

  update(delta: number, world: PhysicsWorld, input: InputManager): void {
    if (input.wasPressed('respawn')) {
      this.respawn()
      return
    }

    const { tuning } = this

    // Derive jump edges from the held state instead of input.wasPressed():
    // one rendered frame can run several fixed updates, and a press must only
    // start one jump / cut the jump once.
    const jumpDown = input.isDown('jump')
    const jumpPressed = jumpDown && !this.jumpHeld
    const jumpReleased = !jumpDown && this.jumpHeld
    this.jumpHeld = jumpDown

    if (this.grounded) this.coyoteTimer = tuning.coyoteTime
    else this.coyoteTimer = Math.max(0, this.coyoteTimer - delta)

    if (jumpPressed) this.jumpBufferTimer = tuning.jumpBufferTime
    else this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - delta)

    const moveInput = input.getAxis('moveLeft', 'moveRight')
    const targetSpeed = moveInput * (input.isDown('sprint') ? tuning.sprintSpeed : tuning.moveSpeed)
    this.applyHorizontalInput(targetSpeed, moveInput !== 0, delta)

    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this.velocity.y = tuning.jumpVelocity
      this.grounded = false
      this.coyoteTimer = 0
      this.jumpBufferTimer = 0
    } else if (jumpReleased && this.velocity.y > 0) {
      this.velocity.y *= tuning.jumpCutMultiplier
    }

    this.applyGravity(delta)

    const result = moveBody(
      world,
      this.position,
      { halfWidth: tuning.halfWidth, halfHeight: tuning.halfHeight },
      this.velocity.x * delta,
      this.velocity.y * delta,
    )

    if (result.hitWall) this.velocity.x = 0
    if (result.hitCeiling) this.velocity.y = Math.min(this.velocity.y, 0)
    if (result.hitGround) {
      this.velocity.y = Math.min(this.velocity.y, 0)
      this.grounded = true
    } else {
      this.grounded = false
    }

    if (moveInput !== 0) this.facing = moveInput > 0 ? 1 : -1

    this.syncMesh(delta)

    // Pits are the only hazard in the grey-box room; respawn instead of
    // falling forever. The level pipeline will own this rule in Step 2.
    if (this.position.y < this.deathY) this.respawn()
  }

  respawn(): void {
    this.position.copy(this.spawn)
    this.velocity.set(0, 0)
    this.grounded = false
    this.coyoteTimer = 0
    this.jumpBufferTimer = 0
    this.jumpHeld = false
    this.facing = 1
    this.respawns += 1
    this.syncMesh(0)
  }

  private applyHorizontalInput(targetSpeed: number, hasInput: boolean, delta: number): void {
    const { tuning } = this
    const speed = this.velocity.x

    let rate: number
    if (this.grounded) {
      const turning = hasInput && speed !== 0 && Math.sign(targetSpeed) !== Math.sign(speed)
      rate = hasInput
        ? turning
          ? tuning.groundDeceleration
          : tuning.groundAcceleration
        : tuning.groundDeceleration
    } else {
      rate = hasInput ? tuning.airAcceleration : tuning.airDeceleration
    }

    this.velocity.x = moveTowards(speed, targetSpeed, rate * delta)
  }

  private applyGravity(delta: number): void {
    const { tuning } = this
    const scale = this.velocity.y < 0 ? tuning.fallGravityMultiplier : 1
    this.velocity.y = Math.max(
      this.velocity.y - tuning.gravity * scale * delta,
      -tuning.maxFallSpeed,
    )
  }

  private syncMesh(delta: number): void {
    this.mesh.position.set(this.position.x, this.position.y, PLAYER_PLANE_Z)

    // Lean into movement; visual only, so it never affects collision.
    const targetLean = THREE.MathUtils.clamp(this.velocity.x * 0.012, -0.1, 0.1)
    this.mesh.rotation.z = delta > 0
      ? THREE.MathUtils.damp(this.mesh.rotation.z, targetLean, 10, delta)
      : targetLean

    this.visor.position.x = this.facing * this.tuning.visualRadius * 0.55
  }

  private buildMesh(): { group: THREE.Group; visor: THREE.Mesh } {
    const { visualRadius, visualHeight } = this.tuning
    const group = new THREE.Group()
    group.name = 'player'

    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: 0xe8e0cf,
      roughness: 0.7,
      metalness: 0.03,
    })
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(visualRadius, Math.max(0.02, visualHeight - visualRadius * 2), 10, 20),
      bodyMaterial,
    )
    body.castShadow = true
    body.receiveShadow = true
    group.add(body)

    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(visualRadius * 0.6, visualRadius * 0.32, visualRadius * 0.14),
      new THREE.MeshStandardMaterial({ color: 0x33474d, roughness: 0.35, metalness: 0.15 }),
    )
    visor.position.set(visualRadius * 0.55, visualRadius * 0.95, visualRadius)
    group.add(visor)

    return { group, visor }
  }
}

function moveTowards(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target
  return current + Math.sign(target - current) * maxDelta
}
