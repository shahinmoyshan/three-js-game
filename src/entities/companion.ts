import * as THREE from 'three'
import { InputManager } from '../core/input'
import type { AudioManager } from '../core/audio'
import { DEPTH_LAYERS } from '../levels/depth-layers'
import { ToonMaterial } from '../shaders/shader-material'

export interface CompanionTuning {
  followDistance: number
  followHeightOffset: number
  moveSpeed: number
  coyoteTime: number
  jumpBufferTime: number
  stuckTimeout: number
  goalRadius: number
}

const DEFAULT_COMPANION_TUNING: CompanionTuning = {
  followDistance: 3.0,
  followHeightOffset: 0.5,
  moveSpeed: 4.0,
  coyoteTime: 0.15,
  jumpBufferTime: 0.1,
  stuckTimeout: 2.0,
  goalRadius: 0.5,
}

export enum CompanionAnimationState {
  Idle = 'idle',
  Run = 'run',
  Jump = 'jump',
  Fall = 'fall',
}

type CompanionState =
  | { type: 'idle' }
  | { type: 'run'; direction: 1 | -1 }
  | { type: 'jump' }
  | { type: 'fall' }

export class Companion {
  readonly mesh: THREE.Group
  readonly position = new THREE.Vector2()
  readonly velocity = new THREE.Vector2()
  readonly tuning: CompanionTuning
  private readonly spawn: THREE.Vector2
  private readonly audio: AudioManager | null
  private _halfWidth = 0.2
  private _halfHeight = 0.5
  private animationState: CompanionAnimationState = CompanionAnimationState.Idle
  private state: CompanionState = { type: 'idle' }
  private stuckTimer = 0
  private pendingDestination: THREE.Vector2 | null = null
  private callRequested = false

  get animationStateValue(): CompanionAnimationState {
    return this.animationState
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

  constructor({ spawn, tuning, audio }: { spawn: { x: number; y: number }; tuning?: Partial<CompanionTuning>; audio?: AudioManager }) {
    this.tuning = { ...DEFAULT_COMPANION_TUNING, ...tuning }
    this.spawn = new THREE.Vector2(spawn.x, spawn.y)
    this.audio = audio ?? null

    const visual = this.buildMesh()
    this.mesh = visual.group
    this.position.copy(this.spawn)
    this.syncMesh()
  }

  update(delta: number, input: InputManager, playerPosition: THREE.Vector2): void {
    const prevX = this.position.x
    const prevY = this.position.y

    this.handleInput(input, delta, playerPosition)

    if (!this.callRequested) {
      if (this.pendingDestination) {
        this.navigateToDestination(delta)
      } else {
        this.updateFollowAI(playerPosition, delta)
      }
    }

    if (delta > 0) {
      this.velocity.set((this.position.x - prevX) / delta, (this.position.y - prevY) / delta)
    } else {
      this.velocity.set(0, 0)
    }

    const moved = Math.hypot(this.position.x - prevX, this.position.y - prevY)
    if (this.callRequested || this.pendingDestination) {
      if (moved < 0.001) {
        this.stuckTimer += delta
        if (this.stuckTimer >= this.tuning.stuckTimeout) {
          this.position.set(
            playerPosition.x - this.tuning.followDistance,
            playerPosition.y + this.tuning.followHeightOffset,
          )
          this.callRequested = false
          this.pendingDestination = null
          this.stuckTimer = 0
        }
      } else {
        this.stuckTimer = 0
      }
    } else {
      this.stuckTimer = 0
    }

    this.updateAnimationState()
    this.syncMesh()
  }

  private handleInput(input: InputManager, delta: number, playerPos: THREE.Vector2): void {
    if (input.wasPressed('callCompanion')) {
      this.callRequested = true
      this.pendingDestination = null
      this.stuckTimer = 0
      this.audio?.playCompanionCall()
      this.setAnimationState(CompanionAnimationState.Run)
    }

    if (this.callRequested) {
      const dirX = playerPos.x - this.position.x
      const dirY = playerPos.y - this.position.y
      const dist = Math.max(0.001, Math.sqrt(dirX * dirX + dirY * dirY))
      const moveThisFrame = this.tuning.moveSpeed * delta
      if (moveThisFrame >= dist) {
        this.position.copy(playerPos)
        this.callRequested = false
        this.setAnimationState(CompanionAnimationState.Idle)
      } else {
        this.position.x += (dirX / dist) * moveThisFrame
        this.position.y += (dirY / dist) * moveThisFrame
      }
    }
  }

  private updateFollowAI(playerPos: THREE.Vector2, delta: number): void {
    const desiredX = playerPos.x - this.tuning.followDistance
    const desiredY = playerPos.y + this.tuning.followHeightOffset
    const approachSpeed = this.tuning.moveSpeed
    const maxMoveThisFrame = approachSpeed * delta

    const distX = Math.abs(desiredX - this.position.x)
    const distY = Math.abs(desiredY - this.position.y)

    if (distX > maxMoveThisFrame) {
      this.position.x += Math.sign(desiredX - this.position.x) * maxMoveThisFrame
    } else {
      this.position.x = desiredX
    }

    if (distY > maxMoveThisFrame) {
      this.position.y += Math.sign(desiredY - this.position.y) * maxMoveThisFrame
    } else {
      this.position.y = desiredY
    }
  }

  private navigateToDestination(delta: number): void {
    if (!this.pendingDestination) return

    const targetX = this.pendingDestination.x
    const targetY = this.pendingDestination.y
    const dirX = targetX - this.position.x
    const dirY = targetY - this.position.y
    const dist = Math.max(0.001, Math.sqrt(dirX * dirX + dirY * dirY))
    const moveThisFrame = this.tuning.moveSpeed * delta

    if (moveThisFrame >= dist) {
      this.position.copy(this.pendingDestination)
      this.pendingDestination = null
      this.stuckTimer = 0
      this.setAnimationState(CompanionAnimationState.Idle)
      return
    }

    // Move directly toward target (simple pathfinding)
    const moveX = (dirX / dist) * moveThisFrame
    const moveY = (dirY / dist) * moveThisFrame
    this.position.x += moveX
    this.position.y += moveY

    const actualDist = Math.sqrt(
      Math.pow(targetX - this.position.x, 2) + Math.pow(targetY - this.position.y, 2),
    )
    if (actualDist < 0.1) {
      this.position.copy(this.pendingDestination)
      this.pendingDestination = null
      this.stuckTimer = 0
      this.setAnimationState(CompanionAnimationState.Idle)
    }
  }

  setDestination(dest: THREE.Vector2): void {
    this.pendingDestination = dest
    this.callRequested = false
    this.setAnimationState(CompanionAnimationState.Run)
  }

  resetCall(): void {
    this.callRequested = false
    this.setAnimationState(CompanionAnimationState.Idle)
  }

  trySqueezeThrough(gapSize: number): boolean {
    const squeezedHalfWidth = this.halfWidth - gapSize / 2
    if (squeezedHalfWidth <= 0) return false

    // Simple check: if squeezed width would be positive, we can squeeze through
    // (In a full implementation, we'd test against level colliders)
    if (squeezedHalfWidth > 0) {
      this.halfWidth = squeezedHalfWidth
      this.syncMesh()
      return true
    }
    return false
  }

  reactToDanger(nearbyEnemies: THREE.Vector3[]): void {
    if (nearbyEnemies.length > 0) {
      this.setAnimationState(CompanionAnimationState.Run)
    }
  }

  private setAnimationState(state: CompanionAnimationState): void {
    this.animationState = state
  }

  private updateAnimationState(): void {
    const type = this.state.type
    if (type === 'idle') {
      if (Math.abs(this.velocity.x) > 0.1) {
        this.setAnimationState(CompanionAnimationState.Run)
      } else {
        this.setAnimationState(CompanionAnimationState.Idle)
      }
    } else if (type === 'run') {
      this.setAnimationState(CompanionAnimationState.Run)
    } else if (type === 'jump') {
      this.setAnimationState(CompanionAnimationState.Jump)
    } else if (type === 'fall') {
      this.setAnimationState(CompanionAnimationState.Fall)
    }

    // Wire animation states to mesh transforms
    switch (this.animationState) {
      case CompanionAnimationState.Idle:
        // No specific transform needed
        break
      case CompanionAnimationState.Run:
        // Simple leg animation flicker could go here
        break
      case CompanionAnimationState.Jump:
        // Optional: tuck legs or change position
        break
      case CompanionAnimationState.Fall:
        // Optional: spread legs or change position
        break
    }
  }

  private syncMesh(): void {
    // Companions render in the foreground layer (in front of the player)
    this.mesh.position.set(this.position.x, this.position.y, DEPTH_LAYERS.FOREGROUND)
    this.mesh.scale.set(1, 1, 1)
  }

  resetState(): void {
    this.velocity.set(0, 0)
    this._halfWidth = 0.2
    this._halfHeight = 0.5
    this.state = { type: 'idle' }
    this.pendingDestination = null
    this.callRequested = false
    this.stuckTimer = 0
    this.setAnimationState(CompanionAnimationState.Idle)
  }

  respawn(): void {
    this.position.copy(this.spawn)
    this.resetState()
    this.syncMesh()
  }

  private buildMesh(): { group: THREE.Group } {
    const group = new THREE.Group()
    group.name = 'companion'

    const material = new ToonMaterial({
      color: 0xff6b6b,
    })

    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(this.halfWidth, Math.max(0.02, 1.0 - this.halfWidth * 2), 10, 20),
      material,
    )
    body.castShadow = true
    body.receiveShadow = true
    group.add(body)

    const frontFeature = new THREE.Mesh(
      new THREE.BoxGeometry(this.halfWidth * 0.5, this.halfWidth * 0.5, this.halfWidth * 0.5),
      new THREE.MeshStandardMaterial({ color: 0xffa500, roughness: 0.5, metalness: 0.2 }),
    )
    frontFeature.position.set(0, 0.6, 0)
    group.add(frontFeature)

    // Place companion slightly in front (FOREGROUND layer) so it appears in front of the player
    group.position.z = DEPTH_LAYERS.FOREGROUND

    return { group }
  }
}