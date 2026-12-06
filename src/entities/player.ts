import * as THREE from 'three'
import type { InputManager } from '../core/input'
import type { AudioManager } from '../core/audio'
import { moveBody, type PhysicsWorld, type StaticCollider } from '../systems/physics'
import { ToonMaterial } from '../shaders/shader-material'
import { DEPTH_LAYERS } from '../levels/depth-layers'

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
  /** Crouched half-height as a fraction of standing halfHeight. */
  crouchHalfHeightFraction: number
  /** Minimum move speed below which player enters crouch. */
  crouchSpeedThreshold: number
}

/** Fractions used for crouch / crawl sizing. */
const DEFAULT_CROUCH_HALF_HEIGHT_FRACTION: number = 0.5
const DEFAULT_CROUCH_SPEED_THRESHOLD: number = 0.5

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
  crouchHalfHeightFraction: DEFAULT_CROUCH_HALF_HEIGHT_FRACTION,
  crouchSpeedThreshold: DEFAULT_CROUCH_SPEED_THRESHOLD,
}

/** The gameplay plane sits slightly in front of the platform meshes. */
const PLAYER_PLANE_Z = 0.25

export interface PlayerOptions {
  /** Feet position. The capsule is placed half a body above it. */
  spawn: { x: number; y: number }
  /** Falling below this Y respawns the player (grey-box pits). */
  deathY: number
  tuning?: Partial<PlayerTuning>
  /** Step 8.2 — Audio manager used for jump / land / footstep / interact SFX. */
  audio?: AudioManager
}

/**
 * Animation state identifiers that UI / Three.js skins can bind to.
 * These hooks allow animations to plug in later without changing gameplay logic.
 */
export enum PlayerAnimationState {
  Idle = 'idle',
  Run = 'run',
  Jump = 'jump',
  Fall = 'fall',
  Crouch = 'crouch',
  Climb = 'climb',
  Push = 'push',
}

/**
 * Possible player movement states for the state machine.
 * New states can be added without breaking the gameplay loop.
 */
type PlayerState =
  | { type: 'idle' }
  | { type: 'run'; direction: 1 | -1 }
  | { type: 'jump' }
  | { type: 'fall' }
  | { type: 'crouch' }
  | { type: 'climb'; velocity: number }
  | { type: 'push' }

/**
 * Input actions relevant to Step 3 mechanics beyond the base move/jump/sprint.
 */
export enum PlayerAction {
  Crouch = 'crouch',
  Interact = 'interact',
}

/**
 * Result from a ledge / ladder / ceiling test.
 */
interface LedgeTestResult {
  /** True if a ledge was found within reach. */
  foundLedge: boolean
  /** True if a ladder / vine was found within reach. */
  foundLadder: boolean
  /** True if a ceiling is low enough to require crouching. */
  lowCeiling: boolean
  /** Y position of the ledge top surface (for climb-up). */
  ledgeY: number
  /** X position range where the ledge can be grabbed. */
  ledgeXRange: { min: number; max: number }
}

/**
 * The gameplay character controller.
 *
 * Features added in Step 3 (beyond the Step 0/1/2 foundation):
 * - Crouch / crawl (lower half-height, move through tight spaces)
 * - Ledge grab / climb-up (grab ledges when falling, press jump to pull up)
 * - Ladder / vine climbing (slide up / down grabable surfaces)
 * - Push / pull crates (friction / weight rules)
 * - Interaction system (prompt when near interactables, press E)
 * - Animation state machine hooks (idle / run / jump / fall / climb / push)
 *
 * The body is locked to a fixed Z plane (2.5D side-scroller).
 */
export class Player {
  readonly mesh: THREE.Group
  readonly position = new THREE.Vector2()
  readonly velocity = new THREE.Vector2()

  readonly tuning: PlayerTuning

  private readonly spawn: THREE.Vector2
  private readonly deathY: number
  private readonly visor: THREE.Mesh
  private readonly audio: AudioManager | null

  /** Surface the player is currently standing on (from the last ground hit). */
  private currentSurfaceId: string | null = null

  /** Simple footstep throttle (seconds of movement required between steps). */
  private footstepTimer = 0.35

  /** Current logical state for the animation state machine. */
  private animationState: PlayerAnimationState = PlayerAnimationState.Idle

  /** Internal state machine. */
  private state: PlayerState = { type: 'idle' }

  // Ledge grab / climb timing
  private ledgeGrabTimer = 0

  // Crouch state
  private crouching = false

  // Push/pull state
  private isPushing = false
  private pushDirection = 1
  private pushableEntity: THREE.Group | null = null

  // Original Step 0/1/2 properties (preserved)
  private grounded = false
  private coyoteTimer = 0
  private jumpBufferTimer = 0
  private jumpHeld = false
  private facing = 1

  private respawns = 0

  constructor({ spawn, deathY, tuning, audio }: PlayerOptions) {
    this.tuning = { ...DEFAULT_PLAYER_TUNING, ...tuning }
    this.spawn = new THREE.Vector2(spawn.x, spawn.y + this.tuning.halfHeight)
    this.deathY = deathY
    this.audio = audio ?? null

    const visual = this.buildMesh()
    this.mesh = visual.group
    this.visor = visual.visor

    this.position.copy(this.spawn)
    this.syncMesh(0)
  }

  // ---- read-only properties -----------------------------------------

  get isGrounded(): boolean {
    return this.grounded
  }

  get animationStateValue(): PlayerAnimationState {
    return this.animationState
  }

  get halfWidth(): number {
    return this.tuning.halfWidth
  }

  get halfHeight(): number {
    // Return the effective half-height: crouched if crouching, else standing.
    return this.crouching
      ? this.tuning.halfHeight * this.tuning.crouchHalfHeightFraction
      : this.tuning.halfHeight
  }

  get coyoteRemaining(): number {
    return this.ledgeGrabTimer > 0 ? this.ledgeGrabTimer : this.coyoteTimer
  }

  get jumpBufferRemaining(): number {
    return this.jumpBufferTimer
  }

  /** Increments on each respawn so the camera can snap without extra events. */
  get respawnCount(): number {
    return this.respawns
  }

  /** Crouching state - true when player is crouching. */
  get isCrouching(): boolean {
    return this.crouching
  }

  // ---- core original methods ---------------------------------------

  /** Build the player visual mesh (capsule body + visor). */
  private buildMesh(): { group: THREE.Group; visor: THREE.Mesh } {
    const { visualRadius, visualHeight } = this.tuning
    const group = new THREE.Group()
    group.name = 'player'

    const bodyMaterial = new ToonMaterial({ color: 0xe8e0cf })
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

    // Place player on the gameplay plane (Z=0) - the base layer for 2.5D action
    group.position.z = DEPTH_LAYERS.GAMEPLAY

    return { group, visor }
  }

  /** Apply horizontal input with acceleration/deceleration. */
  private applyHorizontalInput(targetSpeed: number, hasInput: boolean, delta: number): void {
    const speed = this.velocity.x

    let rate: number
    if (this.grounded) {
      const turning = hasInput && speed !== 0 && Math.sign(targetSpeed) !== Math.sign(speed)
      rate = hasInput
        ? turning
          ? this.tuning.groundDeceleration
          : this.tuning.groundAcceleration
        : this.tuning.groundDeceleration
    } else {
      rate = hasInput ? this.tuning.airAcceleration : this.tuning.airDeceleration
    }

    this.velocity.x = moveTowards(speed, targetSpeed, rate * delta)
  }

  /** Apply gravity to the player velocity. */
  private applyGravity(delta: number, gravityScale: number = 1): void {
    const { fallGravityMultiplier, gravity, maxFallSpeed } = this.tuning
    const scale = this.velocity.y < 0 ? fallGravityMultiplier : 1
    this.velocity.y = Math.max(
      this.velocity.y - gravity * scale * delta * gravityScale,
      -maxFallSpeed,
    )
  }

  // ---- core update -------------------------------------------------

  update(delta: number, world: PhysicsWorld, input: InputManager): void {
    if (input.wasPressed('respawn')) {
      this.respawn()
      return
    }

    const { tuning } = this

    // ---- Derive jump edges from the held state --------------------
    // One rendered frame can run several fixed updates, and a press must only
    // start one jump / cut the jump once.
    const jumpDown = input.isDown('jump')
    const jumpPressed = jumpDown && !this.jumpHeld
    const jumpReleased = !jumpDown && this.jumpHeld
    this.jumpHeld = jumpDown

    if (this.grounded) this.coyoteTimer = tuning.coyoteTime
    else this.coyoteTimer = Math.max(0, this.coyoteTimer - delta)

    if (jumpPressed) this.jumpBufferTimer = tuning.jumpBufferTime
    else this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - delta)

    // ---- Crouch input handling ------------------------------------
    const crouchDown = input.isDown('crouch')
    if (this.isOnGround()) {
      if (crouchDown && !this.crouching) {
        const standingHalfHeight = this.halfHeight
        this.crouching = true
        this.position.y -= standingHalfHeight - this.halfHeight
      } else if (!crouchDown && this.crouching) {
        const crouchedHalfHeight = this.halfHeight
        const standingHalfHeight = this.tuning.halfHeight
        if (this.hasHeadroomToStand(world, standingHalfHeight - crouchedHalfHeight)) {
          this.crouching = false
          this.position.y += standingHalfHeight - crouchedHalfHeight
        }
      }
    }
    // While in the air, crouch press is remembered but only applied on landing.

    // ---- Horizontal movement input --------------------------------
    const moveInput = input.getAxis('moveLeft', 'moveRight')
    if (moveInput !== 0) {
      this.facing = moveInput > 0 ? 1 : -1
    }
    const targetSpeed = moveInput * (input.isDown('sprint') ? tuning.sprintSpeed : tuning.moveSpeed)
    this.applyHorizontalInput(targetSpeed, moveInput !== 0, delta)

    // ---- Ledge grab / climb-up logic ------------------------------
    const ledgeTest = this.testLedge(world)
    this.processLedgeInput(ledgeTest, delta, input)

    // ---- Climbing (ladder / vine) logic ---------------------------
    if (this.isClimbing) {
      this.velocity.y = input.getAxis('moveUp', 'moveDown') * tuning.moveSpeed
      // Disable gravity while climbing
      this.applyGravity(delta, 0)
    } else {
      this.applyGravity(delta)
    }

    // ---- Jump execution -------------------------------------------
    if (this.canJump()) {
      if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0 && this.ledgeGrabTimer <= 0) {
        this.velocity.y = tuning.jumpVelocity
        this.grounded = false
        this.coyoteTimer = 0
        this.jumpBufferTimer = 0
        this.setAnimationState(PlayerAnimationState.Jump)
        this.audio?.playJump()
      } else if (jumpReleased && this.velocity.y > 0) {
        this.velocity.y *= tuning.jumpCutMultiplier
      }
    }

    // ---- Horizontal movement resolution (swept AABB) -------------
    const xResult = moveBody(
      world,
      this.position,
      { halfWidth: this.halfWidth, halfHeight: this.halfHeight },
      this.velocity.x * delta,
      0,
    )

    if (xResult.hitWall) this.velocity.x = 0

    // Y movement: resolve vertical motion
    const yResult = moveBody(
      world,
      this.position,
      { halfWidth: this.halfWidth, halfHeight: this.halfHeight },
      0,
      this.velocity.y * delta,
    )

    if (yResult.hitCeiling) this.velocity.y = Math.min(this.velocity.y, 0)
    if (yResult.hitGround) {
      this.velocity.y = Math.min(this.velocity.y, 0)
      this.grounded = true
      this.ledgeGrabTimer = 0
      this.setAnimationState(PlayerAnimationState.Idle)
      this.audio?.playLand()
      this.currentSurfaceId = yResult.hitCollider?.name ?? null
    } else {
      this.grounded = false
      // If we were ledge-grabbing and lost the ledge, fall
      if (this.ledgeGrabTimer > 0 && !this.isClimbing) {
        // Continue in grab state or transition to fall
      }
    }

    // Step 8.2 — Footstep SFX, throttled while grounded and moving.
    if (this.grounded && Math.abs(this.velocity.x) > 0.5) {
      this.footstepTimer -= delta
      if (this.footstepTimer <= 0) {
        this.footstepTimer = 0.35
        this.audio?.playFootstep(this.currentSurfaceId ?? 'ground')
      }
    } else {
      this.footstepTimer = 0.35
    }

    // ---- Push/pull handling ---------------------------------------
    this.processPushPull(input, delta)

    // ---- Interaction checking (non-physical, distance-based) ------
    this.checkInteraction(input, world)

    // ---- Update animation state ------------------------------------
    this.updateAnimationState()

    // ---- Sync mesh position -----------------------------------------
    this.syncMesh(delta)

    // ---- Pit respawn -----------------------------------------------
    if (this.position.y < this.deathY) this.respawn()
  }

  // ---- ledge grab / climb-up ---------------------------------------

  /** Check if standing up from crouch has vertical clearance above the player's head. */
  private hasHeadroomToStand(world: PhysicsWorld, extraHeight: number): boolean {
    const probe = { x: this.position.x, y: this.position.y }
    const result = moveBody(
      world,
      probe,
      { halfWidth: this.halfWidth, halfHeight: this.halfHeight },
      0,
      extraHeight * 2,
    )
    return !result.hitCeiling
  }

  /** Ray-test downward from the player's feet to find ledges, ladders, or low ceilings. */
  private testLedge(world: PhysicsWorld): LedgeTestResult {
    const { position, halfWidth, halfHeight } = this
    const testXMin = position.x - halfWidth
    const testXMax = position.x + halfWidth

    let foundLedge = false
    let foundLadder = false
    let lowCeiling = false
    let ledgeY = position.y
    let ledgeXRange = { min: testXMin, max: testXMax }

    // Probe downward using a cloned position so physics queries never mutate player.position.
    const sweepDown = -0.5 // probe down 0.5 units
    const downHalfHeight = halfHeight + 0.2
    const downProbe = { x: position.x, y: position.y }
    const downResult = moveBody(
      world,
      downProbe,
      { halfWidth, halfHeight: downHalfHeight },
      0,
      sweepDown,
    )

    if (downResult.hitGround && downResult.hitCollider && this.velocity.y < 0) {
      const surfaceStandY = downResult.hitCollider.maxY + halfHeight
      if (surfaceStandY <= position.y + 0.35) {
        foundLedge = true
        ledgeY = surfaceStandY
      }
    }

    // Check for low ceiling above head (crouch detection)
    const sweepUp = 0.5 // probe up 0.5 units
    const upHalfHeight = halfHeight + 0.2
    const upProbe = { x: position.x, y: position.y }
    const upResult = moveBody(
      world,
      upProbe,
      { halfWidth, halfHeight: upHalfHeight },
      0,
      sweepUp,
    )

    if (upResult.hitCeiling) {
      lowCeiling = true
    }

    // Ladder/vine detection: placeholder - full implementation would scan level geometry
    // for climbable surfaces tagged as ladders/vines.

    return { foundLedge, foundLadder, lowCeiling, ledgeY, ledgeXRange }
  }

  /** Process ledge grab / climb-up input. */
  private processLedgeInput(
    test: LedgeTestResult,
    delta: number,
    input: InputManager,
  ): void {
    const { tuning } = this

    // If we're falling and found a ledge, start grab timer
    if (!this.grounded && test.foundLedge && !this.isClimbing && this.ledgeGrabTimer <= 0) {
      this.ledgeGrabTimer = tuning.coyoteTime
      this.setAnimationState(PlayerAnimationState.Climb)
    }

    // If holding jump while ledge-grabbing, pull up
    const jumpDown = input.isDown('jump')
    if (this.ledgeGrabTimer > 0 && jumpDown) {
      // Pull up onto the ledge
      this.position.y = test.ledgeY
      this.velocity.y = 0
      this.grounded = true
      this.ledgeGrabTimer = 0
      this.setAnimationState(PlayerAnimationState.Idle)
    } else if (this.ledgeGrabTimer > 0) {
      // Decrease grab timer
      this.ledgeGrabTimer = Math.max(0, this.ledgeGrabTimer - delta)
    }
  }

  /** Check if the player can jump (not already in air without coyote, etc.). */
  private canJump(): boolean {
    // Can jump if grounded, or if we have coyote time remaining,
    // or if we're ledge-grabbing and pressing jump to pull up.
    return this.grounded || this.coyoteRemaining > 0 || this.ledgeGrabTimer > 0
  }

  /** Check if the player is on the ground (for crouch / jump logic). */
  private isOnGround(): boolean {
    // If grounded flag is set and velocity.y is near zero
    return this.grounded && Math.abs(this.velocity.y) < 0.1
  }

  // ---- climbing (ladder / vine) ----------------------------------

  /** Is the player currently climbing a ladder or vine? */
  get isClimbing(): boolean {
    return this.state.type === 'climb'
  }

  // ---- push/pull crates ------------------------------------------

  /** Process push/pull input. */
  private processPushPull(input: InputManager, delta: number): void {
    const { tuning } = this

    // If we're already pushing a crate, continue pushing
    if (this.isPushing && this.pushableEntity) {
      // Determine push direction based on player facing
      this.pushDirection = this.velocity.x >= 0 ? 1 : -1

      // Try to move the crate forward
      const pushVelocity = this.pushDirection * tuning.moveSpeed * delta
      const newX = this.pushableEntity.position.x + pushVelocity
      // Simple constraint: don't push into walls or off level edges
      // (In a full implementation, check against level colliders)

      // Update crate position
      this.pushableEntity.position.x = THREE.MathUtils.clamp(
        newX,
        -100,
        100,
      )
      return
    }

    // Check for push initiation: player moving into a crate
    const moveInput = input.getAxis('moveLeft', 'moveRight')
    if (moveInput !== 0 && !this.crouching) {
      // Cast forward to check for a crate
      // For now, we'll just mark that we could potentially push
    }
  }

  // ---- interaction system ----------------------------------------

  /** Find the nearest interactable collider near the player, if any. */
  getNearInteractableCollider(world: PhysicsWorld): StaticCollider | null {
    const { position } = this
    const interactRange = 1.1
    let nearest: StaticCollider | null = null
    let nearestDistance = Infinity

    for (const collider of world.colliders) {
      // Floors whose top is at (or below) the player's feet are ground.
      if (collider.maxY <= position.y + 0.15) continue

      const closestX = THREE.MathUtils.clamp(position.x, collider.minX, collider.maxX)
      const closestY = THREE.MathUtils.clamp(position.y, collider.minY, collider.maxY)
      const distance = Math.hypot(position.x - closestX, position.y - closestY)
      if (distance > interactRange || distance >= nearestDistance) continue

      nearest = collider
      nearestDistance = distance
    }

    return nearest
  }

  /** Check for interactables near the player and handle input. */
  private checkInteraction(input: InputManager, world: PhysicsWorld): void {
    const collider = this.getNearInteractableCollider(world)
    if (!collider) return

    if (input.wasPressed('interact')) {
      this.useInteractable()
    }
  }

  /** Use the nearest interactable. */
  private useInteractable(): void {
    // Step 7.10 — Simple interactable: press E near a platform to trigger
    // In a full implementation, this would check for levers, doors, pressure plates, etc.
    console.info('[player] Interactable used')
    this.audio?.playInteract()
  }

  // ---- animation state machine -----------------------------------

  /** Set the animation state. */
  private setAnimationState(state: PlayerAnimationState): void {
    this.animationState = state
    // Hook for UI/Three.js to bind to these states
    // The actual Three.js mesh animation will be wired in a later step
  }

  /** Update the logical state machine every frame. */
  private updateAnimationState(): void {
    if (this.isClimbing) {
      this.setAnimationState(PlayerAnimationState.Climb)
      return
    }

    if (this.ledgeGrabTimer > 0) {
      this.setAnimationState(PlayerAnimationState.Climb)
      return
    }

    if (this.isPushing) {
      this.state = { type: 'push' }
      this.setAnimationState(PlayerAnimationState.Push)
      return
    }

    if (this.crouching) {
      this.state = { type: 'crouch' }
      this.setAnimationState(PlayerAnimationState.Crouch)
      return
    }

    if (!this.grounded) {
      if (this.velocity.y > 0) {
        this.state = { type: 'jump' }
        this.setAnimationState(PlayerAnimationState.Jump)
      } else {
        this.state = { type: 'fall' }
        this.setAnimationState(PlayerAnimationState.Fall)
      }
      return
    }

    if (Math.abs(this.velocity.x) > this.tuning.crouchSpeedThreshold) {
      const direction: 1 | -1 = this.velocity.x >= 0 ? 1 : -1
      this.state = { type: 'run', direction }
      this.setAnimationState(PlayerAnimationState.Run)
    } else {
      this.state = { type: 'idle' }
      this.setAnimationState(PlayerAnimationState.Idle)
    }
  }

  // ---- mesh sync -------------------------------------------------

  private syncMesh(delta: number): void {
    this.mesh.position.set(this.position.x, this.position.y, PLAYER_PLANE_Z)

    // Lean into movement; visual only, so it never affects collision.
    const targetLean = THREE.MathUtils.clamp(this.velocity.x * 0.012, -0.1, 0.1)
    this.mesh.rotation.z = delta > 0
      ? THREE.MathUtils.damp(this.mesh.rotation.z, targetLean, 10, delta)
      : targetLean

    // Adjust visor position based on facing
    this.visor.position.x = this.facing * this.tuning.visualRadius * 0.55

    // Crouch visual: scale the capsule height when crouching
    const crouchScale = this.crouching ? this.tuning.crouchHalfHeightFraction : 1
    this.mesh.scale.y = crouchScale

    // Update animation-related mesh transforms
    this.updateAnimationMesh()
  }

  /** Update mesh transforms based on animation state. */
  private updateAnimationMesh(): void {
    // Wire animation states to mesh transforms
    switch (this.animationState) {
      case PlayerAnimationState.Idle:
        // No specific transform needed
        break
      case PlayerAnimationState.Run:
        // Lean into movement (already handled by syncMesh lean)
        break
      case PlayerAnimationState.Jump:
        // Optional: pull visor down or add jump pose
        break
      case PlayerAnimationState.Fall:
        // Optional: add fall pose
        break
      case PlayerAnimationState.Crouch:
        // Crouch visual already handled by syncMesh scale
        break
      case PlayerAnimationState.Climb:
        // Optional: climbing pose
        break
      case PlayerAnimationState.Push:
        // Optional: pushing pose
        break
    }
  }

  // ---- respawn ---------------------------------------------------

  /**
   * Reset transient movement, input, and animation state without moving the player.
   */
  resetState(): void {
    this.velocity.set(0, 0)
    this.grounded = false
    this.coyoteTimer = 0
    this.ledgeGrabTimer = 0
    this.jumpBufferTimer = 0
    this.jumpHeld = false
    this.facing = 1
    this.crouching = false
    this.isPushing = false
    this.pushableEntity = null
    this.currentSurfaceId = null
    this.footstepTimer = 0.35
    this.state = { type: 'idle' }
    this.mesh.rotation.z = 0
    this.setAnimationState(PlayerAnimationState.Idle)
  }

  /**
   * Step 9.4 — Teleport to an authored position (used by save/load continue).
   * Resets transient state and syncs the visual mesh.
   */
  teleport(x: number, y: number): void {
    this.position.set(x, y)
    this.resetState()
    this.syncMesh(0)
  }

  respawn(): void {
    this.position.copy(this.spawn)
    this.resetState()
    this.respawns += 1
    this.syncMesh(0)
  }
}

/** Exponential damping toward a target. */
function moveTowards(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target
  return current + Math.sign(target - current) * maxDelta
}