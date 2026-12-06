import * as THREE from 'three'
import type { InputManager } from './input'
import type { ViewportSize } from './renderer'

const WORLD_UP = new THREE.Vector3(0, 1, 0)

const DEFAULT_FOV = 34
const DEFAULT_NEAR = 0.1
const DEFAULT_FAR = 160

/** How high above the look-at point the camera sits. */
const CAMERA_HEIGHT = 1.2
const CAMERA_DISTANCE = 9.5

/**
 * The camera focus stays inside this rectangle. Authored by the level so the
 * rig never shows past the playable space; the rig clamps the *look-at point*,
 * not the camera position, which keeps the framing stable at any aspect ratio.
 */
export interface CameraBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export interface CameraFollowOptions {
  /** Vertical offset from the followed target to the look-at point. */
  heightOffset?: number
  /** Pixels-per-second of velocity translated into horizontal look-ahead units. */
  lookAheadScale?: number
  /** Maximum look-ahead distance in world units. */
  maxLookAhead?: number
  /** Higher values catch up to the target faster (horizontal). */
  sharpness?: number
  /** Vertical catch-up is deliberately softer than horizontal. */
  verticalSharpness?: number
  /** Higher values make the look-ahead react faster to direction changes. */
  lookAheadSharpness?: number
}

const DEFAULT_FOLLOW: Required<CameraFollowOptions> = {
  heightOffset: 0.5,
  lookAheadScale: 0.24,
  maxLookAhead: 2,
  sharpness: 8,
  verticalSharpness: 5,
  lookAheadSharpness: 3.5,
}

/**
 * The gameplay camera. A narrow field of view keeps the scene readable as a
 * stage; sitting slightly above the target adds the shallow 2.5D perspective.
 *
 * The rig follows a target with frame-rate-independent smoothing, leads the
 * target in its movement direction, and keeps the focus inside level bounds.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera

  private readonly followOptions: Required<CameraFollowOptions>
  private readonly focus = new THREE.Vector3(0, 1.25, 0)
  private bounds: CameraBounds | null = null
  private lookAhead = 0
  private hasTarget = false

  constructor(options: CameraFollowOptions = {}) {
    this.followOptions = { ...DEFAULT_FOLLOW, ...options }

    this.camera = new THREE.PerspectiveCamera(DEFAULT_FOV, 1, DEFAULT_NEAR, DEFAULT_FAR)
    this.applyTransform()
  }

  resize({ width, height }: ViewportSize): void {
    this.camera.aspect = Math.max(width, 1) / Math.max(height, 1)
    this.camera.updateProjectionMatrix()
  }

  setBounds(bounds: CameraBounds): void {
    this.bounds = bounds
    this.clampFocus()
    this.applyTransform()
  }

  /** Immediately places the rig on the target, skipping smoothing. */
  snapTo(targetX: number, targetY: number, velocityX = 0): void {
    this.lookAhead = this.computeLookAhead(velocityX)
    this.focus.set(
      targetX + this.lookAhead,
      targetY + this.followOptions.heightOffset,
      0,
    )
    this.clampFocus()
    this.hasTarget = true
    this.applyTransform()
  }

  /**
   * Call once per rendered frame with the simulation target. Visual smoothing
   * uses the real frame delta so the camera remains fluid at any refresh rate.
   */
  follow(targetX: number, targetY: number, velocityX: number, delta: number): void {
    if (!this.hasTarget) {
      this.snapTo(targetX, targetY, velocityX)
      return
    }

    const dt = Math.max(delta, 0)
    const { heightOffset, sharpness, verticalSharpness, lookAheadSharpness } =
      this.followOptions

    this.lookAhead = damp(
      this.lookAhead,
      this.computeLookAhead(velocityX),
      lookAheadSharpness,
      dt,
    )

    const desired = this.clampValues(targetX + this.lookAhead, targetY + heightOffset)
    this.focus.x = damp(this.focus.x, desired.x, sharpness, dt)
    this.focus.y = damp(this.focus.y, desired.y, verticalSharpness, dt)

    // Smoothing can overshoot past a bound; clamp the result as well.
    this.clampFocus()
    this.applyTransform()
  }

  private computeLookAhead(velocityX: number): number {
    return THREE.MathUtils.clamp(
      velocityX * this.followOptions.lookAheadScale,
      -this.followOptions.maxLookAhead,
      this.followOptions.maxLookAhead,
    )
  }

  private clampValues(x: number, y: number): { x: number; y: number } {
    if (!this.bounds) return { x, y }
    return {
      x: THREE.MathUtils.clamp(x, this.bounds.minX, this.bounds.maxX),
      y: THREE.MathUtils.clamp(y, this.bounds.minY, this.bounds.maxY),
    }
  }

  private clampFocus(): void {
    const clamped = this.clampValues(this.focus.x, this.focus.y)
    this.focus.x = clamped.x
    this.focus.y = clamped.y
  }

  private applyTransform(): void {
    this.camera.position.set(this.focus.x, this.focus.y + CAMERA_HEIGHT, CAMERA_DISTANCE)
    this.camera.lookAt(this.focus.x, this.focus.y, 0)
  }
}

/** Frame-rate-independent exponential smoothing toward a target. */
function damp(current: number, target: number, sharpness: number, delta: number): number {
  return target + (current - target) * Math.exp(-sharpness * delta)
}

export interface FreeFlyOptions {
  /** Base movement speed in world units per second. */
  speed?: number
  /** Multiplier applied while the sprint action is held. */
  boostMultiplier?: number
  /** Radians of rotation per pixel of mouse movement. */
  sensitivity?: number
  /** Higher values reach the target velocity faster. */
  damping?: number
}

/**
 * Debug-only free-fly camera. Enabling it saves the gameplay camera transform
 * and restores it on exit, so debugging never leaves the game camera displaced.
 * Drag with the left mouse button to look (pointer lock is used when available).
 */
export class FreeFlyCamera {
  private enabledState = false
  private readonly camera: THREE.PerspectiveCamera
  private readonly domElement: HTMLElement
  private readonly input: InputManager
  private readonly speed: number
  private readonly boostMultiplier: number
  private readonly sensitivity: number
  private readonly damping: number

  private readonly savedPosition = new THREE.Vector3()
  private readonly savedQuaternion = new THREE.Quaternion()
  private readonly velocity = new THREE.Vector3()
  private readonly moveVector = new THREE.Vector3()

  private yaw = 0
  private pitch = 0
  private dragging = false
  private pointerLocked = false

  onChange: ((enabled: boolean) => void) | null = null

  constructor(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLElement,
    input: InputManager,
    options: FreeFlyOptions = {},
  ) {
    this.camera = camera
    this.domElement = domElement
    this.input = input
    this.speed = options.speed ?? 8
    this.boostMultiplier = options.boostMultiplier ?? 2.5
    this.sensitivity = options.sensitivity ?? 0.0022
    this.damping = options.damping ?? 10

    document.addEventListener('pointerlockchange', this.handlePointerLockChange)
    document.addEventListener('pointerlockerror', this.handlePointerLockError)
    document.addEventListener('mousemove', this.handleMouseMove)
    window.addEventListener('mouseup', this.handleMouseUp)
    this.domElement.addEventListener('mousedown', this.handleMouseDown)
  }

  get enabled(): boolean {
    return this.enabledState
  }

  setEnabled(enabled: boolean): void {
    if (enabled === this.enabledState) return
    this.enabledState = enabled

    if (enabled) {
      this.activate()
    } else {
      this.deactivate()
    }
  }

  /** Called once per fixed update while the game loop is running. */
  update(delta: number): void {
    if (!this.enabledState) return

    const strafe = this.input.getAxis('moveLeft', 'moveRight')
    const forward = this.input.getAxis('moveDown', 'moveUp')
    const lift = this.input.getAxis('freeFlyDown', 'freeFlyUp')

    this.moveVector.set(0, 0, 0)
    if (strafe !== 0 || forward !== 0 || lift !== 0) {
      // Fly along the camera's local axes so looking around steers the camera.
      this.moveVector.set(strafe, 0, -forward).applyQuaternion(this.camera.quaternion)
      this.moveVector.addScaledVector(WORLD_UP, lift)
      this.moveVector.normalize()

      const boost = this.input.isDown('sprint') ? this.boostMultiplier : 1
      this.moveVector.multiplyScalar(this.speed * boost)
    }

    const blend = 1 - Math.exp(-this.damping * Math.max(delta, 0))
    this.velocity.lerp(this.moveVector, blend)
    this.camera.position.addScaledVector(this.velocity, Math.max(delta, 0))
  }

  dispose(): void {
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange)
    document.removeEventListener('pointerlockerror', this.handlePointerLockError)
    document.removeEventListener('mousemove', this.handleMouseMove)
    window.removeEventListener('mouseup', this.handleMouseUp)
    this.domElement.removeEventListener('mousedown', this.handleMouseDown)
  }

  private activate(): void {
    this.savedPosition.copy(this.camera.position)
    this.savedQuaternion.copy(this.camera.quaternion)

    // Read the look angles from the saved orientation before switching the
    // Euler order, otherwise the camera would visibly snap on activation.
    const euler = new THREE.Euler().setFromQuaternion(this.savedQuaternion, 'YXZ')
    this.camera.rotation.order = 'YXZ'
    this.yaw = euler.y
    this.pitch = euler.x
    this.camera.rotation.set(this.pitch, this.yaw, 0)

    this.velocity.set(0, 0, 0)
    this.dragging = false
    this.onChange?.(true)
  }

  private deactivate(): void {
    if (document.pointerLockElement === this.domElement) {
      document.exitPointerLock()
    }
    this.pointerLocked = false
    this.dragging = false
    this.camera.position.copy(this.savedPosition)
    this.camera.quaternion.copy(this.savedQuaternion)
    this.velocity.set(0, 0, 0)
    this.onChange?.(false)
  }

  private requestPointerLock(): void {
    if (document.pointerLockElement === this.domElement) return

    const result: unknown = this.domElement.requestPointerLock()
    if (result instanceof Promise) {
      result.catch(() => {
        // `pointerlockerror` reports the failure; drag-look remains available.
      })
    }
  }

  private readonly handlePointerLockChange = (): void => {
    const locked = document.pointerLockElement === this.domElement
    if (this.pointerLocked && !locked && this.enabledState) {
      // Esc released the pointer; leave free-fly so the gameplay camera returns.
      this.setEnabled(false)
      return
    }
    this.pointerLocked = locked
  }

  private readonly handlePointerLockError = (): void => {
    if (this.enabledState) {
      console.warn('[free-fly] Pointer lock is unavailable; use drag-to-look instead.')
    }
  }

  private readonly handleMouseDown = (event: MouseEvent): void => {
    if (!this.enabledState || event.button !== 0) return
    this.dragging = true
    if (!this.pointerLocked) this.requestPointerLock()
  }

  private readonly handleMouseUp = (): void => {
    this.dragging = false
  }

  private readonly handleMouseMove = (event: MouseEvent): void => {
    if (!this.enabledState) return
    if (!this.pointerLocked && !this.dragging) return

    this.yaw -= event.movementX * this.sensitivity
    this.pitch -= event.movementY * this.sensitivity
    this.pitch = THREE.MathUtils.clamp(
      this.pitch,
      -Math.PI / 2 + 0.01,
      Math.PI / 2 - 0.01,
    )
    this.camera.rotation.set(this.pitch, this.yaw, 0)
  }
}
