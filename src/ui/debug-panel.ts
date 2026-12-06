export interface DebugStats {
  fps: number
  updatesPerSecond: number
  frameTimeMs: number
  drawCalls: number
  triangles: number
  /** Compact player readout: grounded state, speed, coyote/buffer windows. */
  playerState: string
  /** Crouch state: "crouching" or "standing". */
  crouchState: string
  /** Companion status: "active" or "none". */
  companionState: string
  /** Enemy animation states. */
  enemyStates: string
}

export interface DebugPanelOptions {
  onToggleColliders: (visible: boolean) => void
  onToggleFreeFly: (enabled: boolean) => void
}

const STAT_REFRESH_INTERVAL_MS = 250

/**
 * Lightweight debug overlay: live frame stats, collider visualization, and the
 * free-fly camera toggle. Kept dependency-free so it can ship in dev builds
 * without pulling a UI library into the game bundle.
 */
export class DebugPanel {
  private readonly root: HTMLElement
  private readonly fpsElement: HTMLElement
  private readonly updatesElement: HTMLElement
  private readonly frameElement: HTMLElement
  private readonly drawCallsElement: HTMLElement
  private readonly trianglesElement: HTMLElement
  private readonly playerElement: HTMLElement
  private readonly inputElement: HTMLElement
  private readonly colliderToggle: HTMLInputElement
  private readonly freeFlyToggle: HTMLInputElement
  private readonly onToggleColliders: (visible: boolean) => void
  private readonly onToggleFreeFly: (enabled: boolean) => void

  private lastStatsRefresh = 0
  private visible = true
  private readonly crouchElement: HTMLElement
  private readonly enemiesElement: HTMLElement

  constructor(options: DebugPanelOptions) {
    this.onToggleColliders = options.onToggleColliders
    this.onToggleFreeFly = options.onToggleFreeFly

    this.root = document.createElement('aside')
    this.root.className = 'debug-panel'
    this.root.setAttribute('aria-label', 'Debug tools')
    this.root.innerHTML = `
      <header class="debug-panel__header">
        <span class="debug-panel__title">Debug</span>
        <button class="debug-panel__hide" type="button" tabindex="-1" aria-label="Hide debug panel" title="Hide (F3)">×</button>
      </header>
      <dl class="debug-panel__stats">
        <div><dt>FPS</dt><dd data-stat="fps">—</dd></div>
        <div><dt>Updates/s</dt><dd data-stat="updates">—</dd></div>
        <div><dt>Frame</dt><dd data-stat="frame">—</dd></div>
        <div><dt>Draw calls</dt><dd data-stat="draws">—</dd></div>
        <div><dt>Triangles</dt><dd data-stat="triangles">—</dd></div>
        <div><dt>Player</dt><dd data-stat="player">—</dd></div>
        <div><dt>Crouch</dt><dd data-stat="crouch">—</dd></div>
        <div><dt>Enemies</dt><dd data-stat="enemies">—</dd></div>
      </dl>
      <p class="debug-panel__input">
        <span>Last input</span>
        <span class="debug-panel__input-value" data-stat="input">—</span>
      </p>
      <div class="debug-panel__toggles">
        <label class="debug-panel__toggle">
          <input type="checkbox" tabindex="-1" data-toggle="colliders" />
          <span>Show colliders</span>
        </label>
        <label class="debug-panel__toggle">
          <input type="checkbox" tabindex="-1" data-toggle="freefly" />
          <span>Free-fly camera <kbd>F4</kbd></span>
        </label>
      </div>
      <p class="debug-panel__hint">WASD / arrows move · Space jump · Shift sprint · R respawn · F4 free-fly</p>
    `

    this.fpsElement = this.query('[data-stat="fps"]')
    this.updatesElement = this.query('[data-stat="updates"]')
    this.frameElement = this.query('[data-stat="frame"]')
    this.drawCallsElement = this.query('[data-stat="draws"]')
    this.trianglesElement = this.query('[data-stat="triangles"]')
    this.playerElement = this.query('[data-stat="player"]')
    this.crouchElement = this.query('[data-stat="crouch"]')
    this.enemiesElement = this.query('[data-stat="enemies"]')
    this.inputElement = this.query('[data-stat="input"]')
    this.colliderToggle = this.query<HTMLInputElement>('[data-toggle="colliders"]')
    this.freeFlyToggle = this.query<HTMLInputElement>('[data-toggle="freefly"]')

    this.colliderToggle.addEventListener('change', () => {
      this.onToggleColliders(this.colliderToggle.checked)
      this.colliderToggle.blur()
    })
    this.freeFlyToggle.addEventListener('change', () => {
      this.onToggleFreeFly(this.freeFlyToggle.checked)
      this.freeFlyToggle.blur()
    })
    this.query<HTMLButtonElement>('.debug-panel__hide').addEventListener('click', () => this.hide())

    // Controls should never keep keyboard focus; Space is a gameplay key.
    const blurFocusedChild = (): void => {
      const active = document.activeElement
      if (active instanceof HTMLElement && this.root.contains(active)) active.blur()
    }
    this.root.addEventListener('pointerup', blurFocusedChild)
    this.root.addEventListener('click', blurFocusedChild)

    document.body.appendChild(this.root)
  }

  show(): void {
    this.visible = true
    this.root.hidden = false
    this.lastStatsRefresh = 0
  }

  hide(): void {
    this.visible = false
    this.root.hidden = true
  }

  toggle(): void {
    if (this.visible) this.hide()
    else this.show()
  }

  setLastInput(label: string): void {
    this.inputElement.textContent = label
    this.inputElement.title = label
  }

  setFreeFlyChecked(enabled: boolean): void {
    this.freeFlyToggle.checked = enabled
  }

  isCollidersChecked(): boolean {
    return this.colliderToggle.checked
  }

  /** Call every frame; DOM writes are throttled to a few updates per second. */
  setStats(stats: DebugStats): void {
    if (!this.visible) return

    const now = performance.now()
    if (now - this.lastStatsRefresh < STAT_REFRESH_INTERVAL_MS) return
    this.lastStatsRefresh = now

    this.fpsElement.textContent = Math.round(stats.fps).toString()
    this.updatesElement.textContent = Math.round(stats.updatesPerSecond).toString()
    this.frameElement.textContent = `${stats.frameTimeMs.toFixed(1)} ms`
    this.drawCallsElement.textContent = stats.drawCalls.toLocaleString()
    this.trianglesElement.textContent = stats.triangles.toLocaleString()
    this.playerElement.textContent = stats.playerState
    this.crouchElement.textContent = stats.crouchState
    this.enemiesElement.textContent = stats.enemyStates
  }

  dispose(): void {
    this.root.remove()
  }

  private query<T extends Element = HTMLElement>(selector: string): T {
    const element = this.root.querySelector<T>(selector)
    if (!element) throw new Error(`Debug panel is missing element: ${selector}`)
    return element
  }
}
