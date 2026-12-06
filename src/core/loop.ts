export interface GameLoopHooks {
  /** Runs once per animation frame, before any fixed updates (input polling). */
  onFrame?: (frameDelta: number) => void
  /** Runs at a fixed rate; use for simulation and gameplay state. */
  onFixedUpdate: (fixedDelta: number, tick: number) => void
  /** Runs once per animation frame after the fixed updates. */
  onRender: (alpha: number, frameDelta: number) => void
}

export interface GameLoopOptions {
  /** Simulation step in seconds. Defaults to 1/60. */
  fixedDelta?: number
  /** Longest delta fed into the simulation (protects against tab switches). */
  maxFrameDelta?: number
  /** Upper bound on catch-up steps per frame (protects against spiralling). */
  maxUpdatesPerFrame?: number
}

export interface GameLoopStats {
  fps: number
  updatesPerSecond: number
  frameTimeMs: number
}

export const FIXED_TIMESTEP = 1 / 60

/**
 * Fixed-timestep accumulator loop: gameplay ticks at a stable rate while the
 * renderer keeps up with the display. `alpha` is the fraction of a fixed step
 * left over, available for visual interpolation in a later step.
 */
export class GameLoop {
  readonly stats: GameLoopStats = {
    fps: 0,
    updatesPerSecond: 0,
    frameTimeMs: 0,
  }

  private readonly hooks: GameLoopHooks
  private readonly fixedDelta: number
  private readonly maxFrameDelta: number
  private readonly maxUpdatesPerFrame: number

  private accumulator = 0
  private lastTimestamp = 0
  private tick = 0
  private rafId: number | null = null
  private running = false

  private statsWindowStart = 0
  private framesInWindow = 0
  private updatesInWindow = 0

  constructor(hooks: GameLoopHooks, options: GameLoopOptions = {}) {
    this.hooks = hooks
    this.fixedDelta = options.fixedDelta ?? FIXED_TIMESTEP
    this.maxFrameDelta = options.maxFrameDelta ?? 0.1
    this.maxUpdatesPerFrame = options.maxUpdatesPerFrame ?? 6
  }

  get isRunning(): boolean {
    return this.running
  }

  start(): void {
    if (this.running) return

    this.running = true
    this.accumulator = 0
    this.lastTimestamp = performance.now()
    this.statsWindowStart = this.lastTimestamp
    this.framesInWindow = 0
    this.updatesInWindow = 0
    this.rafId = requestAnimationFrame(this.frame)
  }

  stop(): void {
    this.running = false
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
  }

  private readonly frame = (timestamp: number): void => {
    if (!this.running) return

    const rawDelta = (timestamp - this.lastTimestamp) / 1000
    this.lastTimestamp = timestamp
    const frameDelta = Math.min(Math.max(rawDelta, 0), this.maxFrameDelta)

    this.stats.frameTimeMs = frameDelta * 1000
    this.framesInWindow += 1

    this.hooks.onFrame?.(frameDelta)

    this.accumulator += frameDelta
    let updates = 0
    while (this.accumulator >= this.fixedDelta && updates < this.maxUpdatesPerFrame) {
      this.hooks.onFixedUpdate(this.fixedDelta, this.tick)
      this.tick += 1
      this.accumulator -= this.fixedDelta
      updates += 1
      this.updatesInWindow += 1
    }

    if (updates === this.maxUpdatesPerFrame) {
      // The machine cannot keep up; drop the backlog instead of compounding it.
      this.accumulator = 0
    }

    this.hooks.onRender(this.accumulator / this.fixedDelta, frameDelta)
    this.updateStats(timestamp)

    if (this.running) {
      this.rafId = requestAnimationFrame(this.frame)
    }
  }

  private updateStats(timestamp: number): void {
    const elapsed = timestamp - this.statsWindowStart
    if (elapsed < 500) return

    this.stats.fps = (this.framesInWindow * 1000) / elapsed
    this.stats.updatesPerSecond = (this.updatesInWindow * 1000) / elapsed
    this.framesInWindow = 0
    this.updatesInWindow = 0
    this.statsWindowStart = timestamp
  }
}
