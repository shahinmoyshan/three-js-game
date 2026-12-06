/**
 * Step 6.2 — Checkpoints and Death/Respawn with Fade
 *
 * When the player falls below the deathY threshold, the screen fades to black,
 * the player respawns at the last checkpoint, and play continues.
 *
 * Features:
 * - Fade-in/fade-out effects on death/respawn
 * - Checkpoint system: set checkpoints via Trigger or script
 * - Respawn at last checkpoint (or default spawn)
 * - Optional respawn count tracking for camera/score
 */

import * as THREE from 'three'

export interface CheckpointOptions {
  /** Falling below this Y kills the player */
  deathY: number
  /** Color of the fade overlay (default: black) */
  fadeColor?: number
  /** Duration of fade in/out in seconds (default: 0.5) */
  fadeDuration?: number
}

/**
 * Manages death, checkpoints, and fade-respawn flow.
 */
export class CheckpointSystem {
  private readonly deathY: number
  private readonly fadeDuration: number
  private readonly fadeColor: number

  private fadeOverlay: THREE.Mesh | null = null
  private isFadingOut = false
  private isFadingIn = false

  private lastSpawn: THREE.Vector2
  private onRespawnCallbacks: Array<() => void> = []

  constructor(options: CheckpointOptions, initialSpawn: THREE.Vector2) {
    this.deathY = options.deathY
    this.fadeDuration = options.fadeDuration ?? 0.5
    this.fadeColor = options.fadeColor ?? 0x000000
    this.lastSpawn = initialSpawn.clone()

    this.initFadeOverlay()
  }

  private initFadeOverlay(): void {
    const geometry = new THREE.PlaneGeometry(100, 100)
    const material = new THREE.MeshBasicMaterial({
      color: this.fadeColor,
      opacity: 0,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    })
    this.fadeOverlay = new THREE.Mesh(geometry, material)
    this.fadeOverlay.position.z = 5
    this.fadeOverlay.renderOrder = 9999
    this.fadeOverlay.frustumCulled = false
  }

  /** Get the fade overlay mesh (add to scene). */
  getOverlay(): THREE.Mesh | null {
    return this.fadeOverlay
  }

  /** Keep the fade overlay centered on the active camera/view across wide levels. */
  setOverlayPosition(x: number, y: number): void {
    if (!this.fadeOverlay) return
    this.fadeOverlay.position.x = x
    this.fadeOverlay.position.y = y
  }

  /** Set the last checkpoint spawn position. */
  setCheckpoint(position: THREE.Vector2): void {
    this.lastSpawn = position.clone()
  }

  /** Get the last checkpoint position. */
  getCheckpoint(): THREE.Vector2 {
    return this.lastSpawn.clone()
  }

  /** Called each frame. Check death condition and handle fade. */
  update(delta: number, playerPosition: THREE.Vector2): { respawn: boolean; checkpointReached: boolean } {
    this.setOverlayPosition(playerPosition.x, playerPosition.y)

    // Check if player fell below deathY
    if (playerPosition.y < this.deathY && !this.isFadingOut) {
      this.startFadeOut()
      return { respawn: true, checkpointReached: false }
    }

    // Handle fade-out -> fade-in transition
    if (this.isFadingOut) {
      this.updateFadeOut(delta)
    }

    if (this.isFadingIn) {
      this.updateFadeIn(delta)
    }

    return { respawn: false, checkpointReached: false }
  }

  private getMaterial(): THREE.Material {
    const m = this.fadeOverlay!.material
    // MeshBasicMaterial has a single material; handle array case
    if (Array.isArray(m)) return m[0]
    return m
  }

  private startFadeOut(): void {
    if (this.fadeOverlay) {
      const material = this.getMaterial() as THREE.MeshBasicMaterial
      material.opacity = 0
      // Add to scene would be done by the caller
      this.isFadingOut = true
      this.isFadingIn = false
    }
  }

  private updateFadeOut(delta: number): void {
    if (!this.fadeOverlay) return

    const material = this.getMaterial() as THREE.MeshBasicMaterial
    let opacity = material.opacity
    opacity = Math.min(1, opacity + (delta / this.fadeDuration))
    material.opacity = opacity

    // When fully faded, respawn
    if (opacity >= 1) {
      this.respawnPlayer()
      this.startFadeIn()
    }
  }

  private startFadeIn(): void {
    if (this.fadeOverlay) {
      const material = this.getMaterial() as THREE.MeshBasicMaterial
      material.opacity = 1
    }
    this.isFadingOut = false
    this.isFadingIn = true
  }

  private updateFadeIn(delta: number): void {
    if (!this.fadeOverlay) return

    const material = this.getMaterial() as THREE.MeshBasicMaterial
    let opacity = material.opacity
    opacity = Math.max(0, opacity - (delta / this.fadeDuration))
    material.opacity = opacity

    // When fully faded out, remove overlay
    if (opacity <= 0) {
      // Optional: remove from scene or keep dormant
      this.isFadingIn = false
    }
  }

  /** Trigger a respawn from outside the system. */
  respawnPlayer(): void {
    // Call all registered respawn callbacks
    for (const cb of this.onRespawnCallbacks) {
      cb()
    }

    // Reset fade state
    if (this.fadeOverlay) {
      const material = this.fadeOverlay.material as THREE.MeshBasicMaterial
      material.opacity = 0
    }
    this.isFadingOut = false
    this.isFadingIn = false
  }

  /** Register a callback to run when the player respawns. */
  onRespawn(callback: () => void): void {
    this.onRespawnCallbacks.push(callback)
  }

  /** Dispose of resources. */
  dispose(): void {
    if (this.fadeOverlay) {
      this.fadeOverlay.removeFromParent()
      this.fadeOverlay.geometry.dispose()
      if (Array.isArray(this.fadeOverlay.material)) {
        for (const material of this.fadeOverlay.material) material.dispose()
      } else {
        this.fadeOverlay.material.dispose()
      }
      this.fadeOverlay = null
    }
    this.onRespawnCallbacks.length = 0
    this.isFadingOut = false
    this.isFadingIn = false
  }
}