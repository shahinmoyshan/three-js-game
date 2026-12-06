import * as THREE from 'three'

const DEFAULT_COLOR = 0x7fd3c1

interface ColliderEntry {
  box: THREE.Box3
  helper: THREE.Box3Helper
}

/**
 * Renders AABB colliders as wireframe boxes. Gameplay systems register their
 * boxes here; the debug panel decides whether the overlay is visible.
 */
export class ColliderDebugView {
  readonly root = new THREE.Group()
  private readonly entries = new Map<string, ColliderEntry>()

  constructor() {
    this.root.name = 'collider-debug'
    this.root.visible = false
  }

  setVisible(visible: boolean): void {
    this.root.visible = visible
  }

  /**
   * Registers a box under a stable id and returns the live Box3 so callers can
   * mutate it instead of allocating one every frame.
   */
  register(id: string, box: THREE.Box3 = new THREE.Box3(), color = DEFAULT_COLOR): THREE.Box3 {
    const existing = this.entries.get(id)
    if (existing) {
      existing.box.copy(box)
      return existing.box
    }

    const helper = new THREE.Box3Helper(box, color)
    helper.name = `collider:${id}`
    helper.renderOrder = 999
    helper.frustumCulled = false
    const material = helper.material as THREE.LineBasicMaterial
    material.depthTest = false
    material.transparent = true
    material.opacity = 0.9

    this.entries.set(id, { box, helper })
    this.root.add(helper)
    return box
  }

  updateFromObject(id: string, object: THREE.Object3D): void {
    const entry = this.entries.get(id)
    if (!entry) return
    entry.box.setFromObject(object)
  }

  unregister(id: string): void {
    const entry = this.entries.get(id)
    if (!entry) return

    this.root.remove(entry.helper)
    entry.helper.geometry.dispose()
    ;(entry.helper.material as THREE.LineBasicMaterial).dispose()
    this.entries.delete(id)
  }

  clear(): void {
    for (const id of [...this.entries.keys()]) this.unregister(id)
  }

  dispose(): void {
    this.clear()
    this.root.removeFromParent()
  }
}
