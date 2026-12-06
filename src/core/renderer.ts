import * as THREE from 'three'

export interface ViewportSize {
  width: number
  height: number
}

export type ResizeListener = (size: ViewportSize) => void

export interface RendererOptions {
  /** Element the WebGL canvas is appended to. It should fill the viewport. */
  container: HTMLElement
  /** Device pixel ratio is clamped to this value to keep fill-rate costs sane. */
  maxPixelRatio?: number
}

const DEFAULT_MAX_PIXEL_RATIO = 2

/**
 * Owns the WebGL renderer and keeps its drawing buffer in sync with the
 * container size and the current device pixel ratio.
 */
export class Renderer {
  readonly webgl: THREE.WebGLRenderer

  private readonly container: HTMLElement
  private maxPixelRatio: number
  private resolutionScale = 1
  private readonly resizeListeners = new Set<ResizeListener>()
  private readonly size: ViewportSize = { width: 1, height: 1 }
  private readonly resizeObserver: ResizeObserver
  private dprQuery: MediaQueryList | null = null
  private disposed = false

  constructor({ container, maxPixelRatio = DEFAULT_MAX_PIXEL_RATIO }: RendererOptions) {
    this.container = container
    this.maxPixelRatio = maxPixelRatio

    this.webgl = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    })
    this.webgl.outputColorSpace = THREE.SRGBColorSpace
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping
    this.webgl.toneMappingExposure = 1
    this.webgl.shadowMap.enabled = true
    this.webgl.shadowMap.type = THREE.PCFSoftShadowMap

    this.webgl.domElement.setAttribute('aria-label', 'Game viewport')
    this.container.appendChild(this.webgl.domElement)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(this.container)
    this.watchDevicePixelRatio()
    this.resize()
  }

  get canvas(): HTMLCanvasElement {
    return this.webgl.domElement
  }

  /** Step 9.3 — Quality presets adjust the pixel-ratio cap at runtime. */
  setMaxPixelRatio(value: number): void {
    this.maxPixelRatio = Math.max(0.5, value)
    this.resize()
  }

  /** Step 10.2 — Resolution scale (0.5..1.0) scales the WebGL buffer. */
  setResolutionScale(value: number): void {
    this.resolutionScale = Math.min(1, Math.max(0.5, value))
    this.resize()
  }

  /** Runs the listener immediately with the current size, then on every resize. */
  onResize(listener: ResizeListener): () => void {
    this.resizeListeners.add(listener)
    listener({ ...this.size })
    return () => {
      this.resizeListeners.delete(listener)
    }
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.webgl.render(scene, camera)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true

    this.resizeObserver.disconnect()
    this.dprQuery?.removeEventListener('change', this.handleDevicePixelRatioChange)
    this.dprQuery = null
    this.resizeListeners.clear()
    this.webgl.dispose()
    if (!this.webgl.getContext().isContextLost()) {
      this.webgl.forceContextLoss()
    }
    this.webgl.domElement.remove()
  }

  private resize(): void {
    const width = Math.max(1, this.container.clientWidth || window.innerWidth)
    const height = Math.max(1, this.container.clientHeight || window.innerHeight)

    const baseRatio = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio)
    this.webgl.setPixelRatio(Math.max(0.25, baseRatio * this.resolutionScale))
    this.webgl.setSize(width, height, false)

    this.size.width = width
    this.size.height = height

    const snapshot: ViewportSize = { ...this.size }
    for (const listener of this.resizeListeners) listener(snapshot)
  }

  /**
   * A resolution media query only fires when the current ratio no longer
   * matches, so the query has to be rebuilt after each change (moving the
   * window between displays, browser zoom, OS scaling changes).
   */
  private watchDevicePixelRatio(): void {
    this.dprQuery?.removeEventListener('change', this.handleDevicePixelRatioChange)
    this.dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
    this.dprQuery.addEventListener('change', this.handleDevicePixelRatioChange)
  }

  private readonly handleDevicePixelRatioChange = (): void => {
    this.watchDevicePixelRatio()
    this.resize()
  }
}
