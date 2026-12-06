import * as THREE from 'three'
import type { AudioManager } from '../core/audio'
import { moveBody, type PhysicsWorld } from '../systems/physics'
import { DEPTH_LAYERS } from '../levels/depth-layers'
import { ToonMaterial } from '../shaders/shader-material'

/**
 * Enemy tuning constants – these are the levers used to tune feel;
 * values were chosen for a forgiving, cinematic stealth feel.
 */
export interface EnemyTuning {
  moveSpeed: number
  patrolWaitTime: number
  visionRange: number
  visionAngle: number
  visionResolution: number
  detectionRate: number      // how fast the detection meter fills (units per second)
  detectionDecay: number     // how fast the meter decays when clear (units per second)
  detectionThreshold: number // meter value that triggers chase
  halfWidth: number
  halfHeight: number
  maxFallSpeed: number
}

/** Default enemy tuning values. */
const DEFAULT_ENEMY_TUNING: EnemyTuning = {
  moveSpeed: 2.0,
  patrolWaitTime: 2.0,
  visionRange: 12,
  visionAngle: 90,      // degrees, total cone angle
  visionResolution: 3,  // number of rays per half-angle
  detectionRate: 3.0,   // meter fill rate when player in vision
  detectionDecay: 2.0,  // meter decay rate when player not visible
  detectionThreshold: 5.0, // meter value that triggers chase
  halfWidth: 0.4,
  halfHeight: 1.0,
  maxFallSpeed: 20,
}

/**
 * Enemy animation state identifiers.
 */
export enum EnemyAnimationState {
  Idle = 'idle',
  Run = 'run',
  Investigate = 'investigate',
  Chase = 'chase',
}

/**
 * Enemy logical states for the state machine.
 */
type EnemyState =
  | { type: 'patrol' }
  | { type: 'suspicious' }
  | { type: 'chase' }
  | { type: 'return' }

/**
 * Waypoint for patrol paths.
 */
export interface EnemyWaypoint {
  x: number
  y: number
}

/**
 * Result of a vision check: whether the player is visible and the current
 * detection meter value.
 */
export interface VisionResult {
  visible: boolean
  detectionMeter: number // 0.0 = clear, >0 = filling, reaches threshold = chase
}

/**
 * Hiding spot definition – areas where line-of-sight is broken.
 */
export interface HidingSpot {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/**
 * An enemy character that patrols, has vision, and can chase the player.
 *
 * Features:
 * - Point-to-point patrol with wait times at waypoints
 * - Vision cone (sector check) with a detection meter
 * - States: patrol, suspicious, chase, return
 * - Hiding spots break line of sight
 * - Distractions can pull attention away
 */
export class Enemy {
  readonly mesh: THREE.Group
  readonly position = new THREE.Vector2()
  readonly velocity = new THREE.Vector2()
  readonly tuning: EnemyTuning
  private readonly spawn: THREE.Vector2
  private readonly audio: AudioManager | null
  private readonly eye: THREE.Mesh
  private _halfWidth = 0.4
  private _halfHeight = 1.0
  private animationState: EnemyAnimationState = EnemyAnimationState.Idle
  private state: EnemyState = { type: 'patrol' }
  private waypoints: EnemyWaypoint[] = []
  private waypointIndex = 0
  private waitTimer = 0
  private detectionMeter = 0
  private lastSeenPlayerPos: THREE.Vector2 | null = null
  private distracted = false
  private distractionTimer = 0
  private facing: 1 | -1 = 1

  get animationStateValue(): EnemyAnimationState {
    return this.animationState
  }

  /** Current detection meter value (0 = clear, >= threshold = chased). */
  getDetectionMeter(): number {
    return this.detectionMeter
  }

  /** Current enemy state. */
  getState(): EnemyState {
    return this.state
  }

  get halfWidth(): number {
    return this._halfWidth
  }

  set halfWidth(value: number) {
    this._halfWidth = value
  }

  get halfHeight(): number {
    return this._halfHeight
  }

  set halfHeight(value: number) {
    this._halfHeight = value
  }

  constructor({ spawn, tuning, waypoints, audio }: { spawn: { x: number; y: number }; tuning?: Partial<EnemyTuning>; waypoints?: EnemyWaypoint[]; audio?: AudioManager }) {
    this.tuning = { ...DEFAULT_ENEMY_TUNING, ...tuning }
    this.spawn = new THREE.Vector2(spawn.x, spawn.y)
    this.position.copy(this.spawn)
    this.audio = audio ?? null

    // Store waypoints; if none provided, create a simple back-and-forth pair
    this.waypoints = waypoints && waypoints.length > 0
      ? waypoints
      : [
          { x: spawn.x - 3, y: spawn.y },
          { x: spawn.x + 3, y: spawn.y },
        ]
    this.waitTimer = this.tuning.patrolWaitTime

    const visual = this.buildMesh()
    this.mesh = visual.group
    this.eye = visual.eye
    this.position.copy(this.spawn)
    this.syncMesh()
  }

  /** Update the enemy each frame. */
  update(delta: number, world: PhysicsWorld, playerPosition: THREE.Vector2, hidingSpots: HidingSpot[] = []): void {
    // Handle distraction
    if (this.distracted) {
      this.distractionTimer = Math.max(0, this.distractionTimer - delta)
      if (this.distractionTimer <= 0) {
        this.distracted = false
        this.lastSeenPlayerPos = null
      }
    }

    // Handle state-based behavior
    switch (this.state.type) {
      case 'patrol':
        this.updatePatrol(delta, world, playerPosition, hidingSpots)
        break
      case 'suspicious':
        this.updateSuspicious(delta, world, playerPosition, hidingSpots)
        break
      case 'chase':
        this.updateChase(delta, world, playerPosition, hidingSpots)
        break
      case 'return':
        this.updateReturn(delta, world, playerPosition, hidingSpots)
        break
    }

    // Update animation
    this.updateAnimationState(delta)

    // Sync mesh
    this.syncMesh(delta)
  }

  /** Patrol: move between waypoints with wait times. */
  private updatePatrol(delta: number, world: PhysicsWorld, playerPosition: THREE.Vector2, hidingSpots: HidingSpot[]): void {
    // Check vision on each frame
    const vision = this.checkVision(playerPosition, hidingSpots)

    if (vision.visible) {
      this.lastSeenPlayerPos = playerPosition.clone()
      // Player spotted! Transition to suspicious, then chase
      this.detectionMeter = Math.min(this.tuning.detectionThreshold, this.detectionMeter + vision.detectionMeter * delta * this.tuning.detectionRate)
      if (this.detectionMeter >= this.tuning.detectionThreshold) {
        this.state = { type: 'suspicious' }
        this.detectionMeter = 0
        this.audio?.playEnemyAlert()
        this.setAnimationState(EnemyAnimationState.Investigate)
      }
    } else {
      // Player not visible – decay detection meter
      this.detectionMeter = Math.max(0, this.detectionMeter - delta * this.tuning.detectionDecay)
    }

    // Movement: if not waiting, move toward next waypoint
    if (this.waitTimer > 0) {
      this.waitTimer = Math.max(0, this.waitTimer - delta)
      if (this.waitTimer <= 0) {
        // Move to next waypoint
        this.waypointIndex = (this.waypointIndex + 1) % this.waypoints.length
      }
      // While waiting, don't move horizontally
      this.velocity.x = 0
      this.setAnimationState(EnemyAnimationState.Idle)
      return
    }

    // Move toward the next waypoint
    const target = this.waypoints[this.waypointIndex]
    const dx = target.x - this.position.x
    if (Math.abs(dx) < 0.1) {
      this.position.x = target.x
      this.velocity.x = 0
      this.waitTimer = this.tuning.patrolWaitTime
      this.setAnimationState(EnemyAnimationState.Idle)
      return
    }

    const direction = dx > 0 ? 1 : -1
    this.velocity.x = direction * this.tuning.moveSpeed

    const stepX = this.velocity.x * delta
    const xResult = moveBody(
      world,
      this.position,
      { halfWidth: this.halfWidth, halfHeight: this.halfHeight },
      stepX,
      0,
    )

    if (xResult.hitWall) {
      this.velocity.x = 0
      this.waitTimer = this.tuning.patrolWaitTime
      this.setAnimationState(EnemyAnimationState.Idle)
      return
    }

    // Check if we've reached or passed the waypoint
    if (Math.abs(this.position.x - target.x) < 0.1 || Math.sign(target.x - this.position.x) !== direction) {
      this.position.x = target.x
      this.velocity.x = 0
      this.waitTimer = this.tuning.patrolWaitTime
      this.setAnimationState(EnemyAnimationState.Idle)
    } else {
      this.setAnimationState(EnemyAnimationState.Run)
    }
  }

  /** Suspicious: player was seen but not enough for full chase yet. */
  private updateSuspicious(delta: number, world: PhysicsWorld, playerPosition: THREE.Vector2, hidingSpots: HidingSpot[]): void {
    const vision = this.checkVision(playerPosition, hidingSpots)

    if (vision.visible) {
      this.lastSeenPlayerPos = playerPosition.clone()
      // Player still visible – increase detection
      this.detectionMeter = Math.min(this.tuning.detectionThreshold, this.detectionMeter + vision.detectionMeter * delta * this.tuning.detectionRate)
      if (this.detectionMeter >= this.tuning.detectionThreshold) {
        this.state = { type: 'chase' }
        this.audio?.playEnemyChase()
        this.setAnimationState(EnemyAnimationState.Chase)
      }
    } else {
      // Player lost – decay and return to patrol
      this.detectionMeter = Math.max(0, this.detectionMeter - delta * this.tuning.detectionDecay)
      if (this.detectionMeter <= 0) {
        this.state = { type: 'patrol' }
        this.setAnimationState(EnemyAnimationState.Idle)
      }
    }

    // Move slowly toward last known position
    if (this.lastSeenPlayerPos && Math.abs(this.lastSeenPlayerPos.x - this.position.x) > 0.1) {
      const dir = this.lastSeenPlayerPos.x > this.position.x ? 1 : -1
      this.velocity.x = dir * this.tuning.moveSpeed * 0.5
      const xResult = moveBody(
        world,
        this.position,
        { halfWidth: this.halfWidth, halfHeight: this.halfHeight },
        this.velocity.x * delta,
        0,
      )
      if (xResult.hitWall) this.velocity.x = 0
    } else {
      this.velocity.x = 0
    }
  }

  /** Chase: actively pursue the player. */
  private updateChase(delta: number, world: PhysicsWorld, playerPosition: THREE.Vector2, hidingSpots: HidingSpot[]): void {
    const vision = this.checkVision(playerPosition, hidingSpots)

    if (vision.visible) {
      // Player still visible – reset return timer, keep chasing
      this.lastSeenPlayerPos = playerPosition.clone()
      this.detectionMeter = Math.min(this.tuning.detectionThreshold, this.detectionMeter + vision.detectionMeter * delta * this.tuning.detectionRate)
    } else {
      // Player lost – remember last seen position, start return
      this.lastSeenPlayerPos = playerPosition.clone()
      this.state = { type: 'return' }
      this.waitTimer = this.tuning.patrolWaitTime
      this.setAnimationState(EnemyAnimationState.Idle)
      this.detectionMeter = 0
    }

    // Move toward player
    const dir = playerPosition.x > this.position.x ? 1 : -1
    this.velocity.x = dir * this.tuning.moveSpeed * 1.5

    // Simple swept AABB movement with collision
    const xResult = moveBody(
      world,
      this.position,
      { halfWidth: this.halfWidth, halfHeight: this.halfHeight },
      this.velocity.x * delta,
      0,
    )
    if (xResult.hitWall) this.velocity.x = 0

    // Also move Y with gravity
    this.velocity.y = Math.max(this.velocity.y - 20 * delta, -this.tuning.maxFallSpeed)
    const yResult = moveBody(
      world,
      this.position,
      { halfWidth: this.halfWidth, halfHeight: this.halfHeight },
      0,
      this.velocity.y * delta,
    )
    if (yResult.hitGround) this.velocity.y = Math.min(this.velocity.y, 0)
  }

  /** Return: go back to patrol pattern. */
  private updateReturn(delta: number, world: PhysicsWorld, _playerPosition: THREE.Vector2, _hidingSpots: HidingSpot[]): void {
    // After some time, return to patrol
    this.waitTimer = Math.max(0, (this.waitTimer ?? 0) - delta)
    if (this.waitTimer <= 0) {
      this.state = { type: 'patrol' }
      this.setAnimationState(EnemyAnimationState.Idle)
      return
    }

    // Move toward the nearest patrol waypoint
    const targetWaypoint = this.waypoints[this.waypointIndex % this.waypoints.length]
    const dir = targetWaypoint.x > this.position.x ? 1 : -1
    this.velocity.x = dir * this.tuning.moveSpeed

    const xResult = moveBody(
      world,
      this.position,
      { halfWidth: this.halfWidth, halfHeight: this.halfHeight },
      this.velocity.x * delta,
      0,
    )
    if (xResult.hitWall) this.velocity.x = 0
  }

  /** Check vision cone against the player, accounting for hiding spots. */
  private checkVision(playerPosition: THREE.Vector2, hidingSpots: HidingSpot[]): { visible: boolean; detectionMeter: number } {
    if (this.distracted) {
      return { visible: false, detectionMeter: 0 }
    }

    const dx = playerPosition.x - this.position.x
    const dy = playerPosition.y - this.position.y
    const dist = Math.hypot(dx, dy)

    // Check range first
    if (dist > this.tuning.visionRange) {
      return { visible: false, detectionMeter: 0 }
    }

    // Check angle: vision cone is visionAngle total in the direction the enemy is facing.
    const halfAngle = (this.tuning.visionAngle / 2) * (Math.PI / 180) // radians
    const forwardDot = dist > 0.001 ? (dx * this.facing) / dist : 1
    const withinAngle = forwardDot >= Math.cos(halfAngle)

    // Check line-of-sight against hiding spots
    const lineOfSightClear = this.checkLineOfSight(playerPosition, hidingSpots)

    const visible = withinAngle && lineOfSightClear

    // Return detection meter value (0 or scaled by proximity, stronger when closer)
    const closeness = 1 - Math.min(1, dist / Math.max(this.tuning.visionRange, 0.001))
    const meter = visible ? Math.max(0.25, closeness) * this.tuning.detectionThreshold : 0

    return { visible, detectionMeter: meter }
  }

  /** Check line-of-sight against hiding spots. */
  private checkLineOfSight(playerPosition: THREE.Vector2, hidingSpots: HidingSpot[]): boolean {
    // Cast a ray from the enemy to the player and check if any hiding spot blocks it
    const rayStart = new THREE.Vector2(this.position.x, this.position.y)
    const rayEnd = new THREE.Vector2(playerPosition.x, playerPosition.y)
    const dx = rayEnd.x - rayStart.x
    const dy = rayEnd.y - rayStart.y
    const dist = Math.sqrt(dx * dx + dy * dy)

    if (dist === 0) return true

    // Normalize direction
    const normX = dx / dist
    const normY = dy / dist

    // Check each hiding spot for intersection with the ray
    for (const spot of hidingSpots) {
      // Check if the spot overlaps the line segment using simple AABB-ray test
      // Spot center
      const spotCenterX = (spot.minX + spot.maxX) / 2
      const spotCenterY = (spot.minY + spot.maxY) / 2
      const spotHalfW = (spot.maxX - spot.minX) / 2
      const spotHalfH = (spot.maxY - spot.minY) / 2

      // Vector from enemy to spot center
      const toSpotX = spotCenterX - rayStart.x
      const toSpotY = spotCenterY - rayStart.y

      // Project onto ray direction
      const t = toSpotX * normX + toSpotY * normY

      // Clamp t to the segment [0, dist]
      const tClamped = THREE.MathUtils.clamp(t, 0, dist)

      // Closest point on ray to spot center
      const closestX = rayStart.x + normX * tClamped
      const closestY = rayStart.y + normY * tClamped

      // Distance from closest point to spot center
      const distToSpot = Math.sqrt(
        Math.pow(closestX - spotCenterX, 2) + Math.pow(closestY - spotCenterY, 2)
      )

      // If the closest point is within the spot's half-dimensions, it blocks LOS
      if (distToSpot <= spotHalfW || distToSpot <= spotHalfH) {
        // More precise: check if within the full AABB
        const withinX = Math.abs(closestX - spotCenterX) <= spotHalfW
        const withinY = Math.abs(closestY - spotCenterY) <= spotHalfH
        if (withinX && withinY) {
          return false // Line of sight blocked
        }
      }
    }

    return true // No hiding spot blocks the line of sight
  }

  /** Set the animation state. */
  private setAnimationState(state: EnemyAnimationState): void {
    this.animationState = state
  }

  /** Update the logical state machine every frame. */
  private updateAnimationState(_delta: number): void {
    const type = this.state.type
    if (type === 'patrol') {
      if (Math.abs(this.velocity.x) > 0.1) {
        this.setAnimationState(EnemyAnimationState.Run)
      } else {
        this.setAnimationState(EnemyAnimationState.Idle)
      }
    } else if (type === 'suspicious') {
      this.setAnimationState(EnemyAnimationState.Investigate)
    } else if (type === 'chase') {
      this.setAnimationState(EnemyAnimationState.Chase)
    } else if (type === 'return') {
      this.setAnimationState(EnemyAnimationState.Idle)
    }

    // Wire animation states to mesh transforms
    switch (this.animationState) {
      case EnemyAnimationState.Idle:
        // No specific transform needed
        break
      case EnemyAnimationState.Run:
        // Enemy already rotates to face movement direction in syncMesh
        break
      case EnemyAnimationState.Investigate:
        // Optional: head tilt or scanning motion
        break
      case EnemyAnimationState.Chase:
        // Optional: faster arm swing
        break
    }
  }

  /** Build the enemy visual mesh. */
  private buildMesh(): { group: THREE.Group; eye: THREE.Mesh } {
    const { halfWidth, halfHeight } = this
    const group = new THREE.Group()
    group.name = 'enemy'

    const material = new ToonMaterial({
      color: 0xcc5555,
    })

    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(halfWidth, Math.max(0.02, halfHeight * 2 - halfWidth * 2), 10, 20),
      material,
    )
    body.castShadow = true
    body.receiveShadow = true
    group.add(body)

    const eye = new THREE.Mesh(
      new THREE.SphereGeometry(0.15, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xffcc00, roughness: 0.3, metalness: 0.2 }),
    )
    eye.position.set(0.2, 0.6, 0.25)
    group.add(eye)

    // Place enemies on the midground layer (Z=-5) so they appear behind the player
    group.position.z = DEPTH_LAYERS.MIDGROUND

    return { group, eye }
  }

  /** Sync mesh position and facing. */
  private syncMesh(_delta: number = 0): void {
    // Enemies render on the midground layer (behind the player)
    this.mesh.position.set(this.position.x, this.position.y, DEPTH_LAYERS.MIDGROUND)

    if (this.velocity.x !== 0) {
      this.facing = this.velocity.x > 0 ? 1 : -1
    }
    this.eye.position.x = this.facing * 0.2
  }

  /** Distract the enemy with a noise source. */
  distract(): void {
    this.distracted = true
    this.distractionTimer = 3.0 // seconds
    this.detectionMeter = 0
    this.lastSeenPlayerPos = null
    this.state = { type: 'patrol' }
    this.velocity.x = 0
    this.setAnimationState(EnemyAnimationState.Idle)
    console.info('[enemy] Distracted by noise')
  }

  respawn(): void {
    this.position.copy(this.spawn)
    this.waypointIndex = 0
    this.resetState()
    this.syncMesh(0)
  }

  /** Reset the enemy's detection meter, distraction, and state to patrol. */
  resetState(): void {
    this.velocity.set(0, 0)
    this.detectionMeter = 0
    this.distracted = false
    this.distractionTimer = 0
    this.lastSeenPlayerPos = null
    this.waitTimer = this.tuning.patrolWaitTime
    this.facing = 1
    this.state = { type: 'patrol' }
    this.setAnimationState(EnemyAnimationState.Idle)
  }
}