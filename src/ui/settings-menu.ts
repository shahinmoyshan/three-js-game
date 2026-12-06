import { AudioManager } from '../core/audio'
import type { Binding, InputManager } from '../core/input'
import type { GameSettings, QualityLevel } from '../systems/save-load'
import { keyLabel } from './input-prompts'

export interface SettingsMenuOptions {
  /** Audio manager whose volumes / mute state the sliders write to. */
  audio: AudioManager
  /** Input manager whose bindings the controls section remaps. */
  input: InputManager
  /** Notified whenever a setting changes. */
  onChange?: (settings: GameSettings) => void
  /** Notified whenever the binding map changes. */
  onBindingsChange?: (bindings: Record<string, Binding[]>) => void
  /** Invoked when the player asks to leave the settings overlay. */
  onClose?: () => void
}

interface RemappableAction {
  action: string
  label: string
}

const REMAPPABLE_ACTIONS: RemappableAction[] = [
  { action: 'moveLeft', label: 'Move left' },
  { action: 'moveRight', label: 'Move right' },
  { action: 'moveUp', label: 'Climb up' },
  { action: 'moveDown', label: 'Climb down' },
  { action: 'jump', label: 'Jump' },
  { action: 'crouch', label: 'Crouch' },
  { action: 'interact', label: 'Interact' },
  { action: 'callCompanion', label: 'Call companion' },
  { action: 'sprint', label: 'Sprint' },
  { action: 'respawn', label: 'Respawn' },
  { action: 'pauseToggle', label: 'Pause' },
]

const QUALITY_OPTIONS: Array<{ value: QualityLevel; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
]

/**
 * Step 9.3 — Settings overlay used by both the main menu and the pause menu:
 * volume sliders, mute, quality preset, keyboard remapping, and subtitles.
 */
export class SettingsMenu {
  private readonly audio: AudioManager
  private readonly input: InputManager
  private readonly onChange?: (settings: GameSettings) => void
  private readonly onBindingsChange?: (bindings: Record<string, Binding[]>) => void
  private readonly onClose?: () => void

  private readonly root: HTMLElement
  private readonly masterSlider: HTMLInputElement
  private readonly musicSlider: HTMLInputElement
  private readonly sfxSlider: HTMLInputElement
  private readonly masterValue: HTMLElement
  private readonly musicValue: HTMLElement
  private readonly sfxValue: HTMLElement
  private readonly muteButton: HTMLButtonElement
  private readonly subtitlesToggle: HTMLInputElement
  private readonly qualitySelect: HTMLSelectElement
  private readonly resolutionSlider: HTMLInputElement
  private readonly resolutionValue: HTMLElement
  private readonly controlsList: HTMLElement
  private readonly controlsStatus: HTMLElement

  private settings: GameSettings
  private capturingAction: string | null = null

  constructor(options: SettingsMenuOptions) {
    this.audio = options.audio
    this.input = options.input
    this.onChange = options.onChange
    this.onBindingsChange = options.onBindingsChange
    this.onClose = options.onClose
    this.settings = {
      masterVolume: options.audio.getMasterVolumeSetting(),
      musicVolume: options.audio.getMusicVolume(),
      sfxVolume: options.audio.getSfxVolume(),
      muted: options.audio.isMuted,
      subtitles: false,
      quality: 'high',
      resolutionScale: 1,
    }

    this.root = document.createElement('div')
    this.root.className = 'game-menu game-menu--settings'
    this.root.setAttribute('aria-label', 'Settings')
    this.root.hidden = true
    this.root.innerHTML = `
      <div class="game-menu__backdrop"></div>
      <div class="game-menu__panel game-menu__panel--settings">
        <h2 class="game-menu__title game-menu__title--settings">Settings</h2>
        <div class="settings-menu">
          <section class="settings-section" aria-label="Audio">
            <h3 class="settings-section__title">Audio</h3>
            <div class="settings-menu__row">
              <label for="settings-master">Master volume</label>
              <input id="settings-master" class="settings-menu__slider" type="range" min="0" max="1" step="0.05" />
              <span class="settings-menu__value" data-settings-value="master">80%</span>
            </div>
            <div class="settings-menu__row">
              <label for="settings-music">Music volume</label>
              <input id="settings-music" class="settings-menu__slider" type="range" min="0" max="1" step="0.05" />
              <span class="settings-menu__value" data-settings-value="music">60%</span>
            </div>
            <div class="settings-menu__row">
              <label for="settings-sfx">SFX volume</label>
              <input id="settings-sfx" class="settings-menu__slider" type="range" min="0" max="1" step="0.05" />
              <span class="settings-menu__value" data-settings-value="sfx">90%</span>
            </div>
            <button class="game-menu__btn game-menu__btn--compact" type="button" data-settings-action="mute">Mute</button>
          </section>

          <section class="settings-section" aria-label="Display">
            <h3 class="settings-section__title">Display</h3>
            <div class="settings-menu__row settings-menu__row--split">
              <label for="settings-quality">Quality</label>
              <select id="settings-quality" class="settings-menu__select">
                ${QUALITY_OPTIONS.map((option) => `<option value="${option.value}">${option.label}</option>`).join('')}
              </select>
            </div>
            <div class="settings-menu__row">
              <label for="settings-resolution">Resolution scale</label>
              <input id="settings-resolution" class="settings-menu__slider" type="range" min="0.5" max="1" step="0.05" />
              <span class="settings-menu__value" data-settings-value="resolution">100%</span>
            </div>
          </section>

          <section class="settings-section" aria-label="Accessibility">
            <h3 class="settings-section__title">Accessibility</h3>
            <div class="settings-menu__row settings-menu__row--split">
              <label for="settings-subtitles">Subtitles</label>
              <input id="settings-subtitles" type="checkbox" />
            </div>
          </section>

          <section class="settings-section" aria-label="Controls">
            <h3 class="settings-section__title">Controls</h3>
            <div class="settings-controls" data-settings-controls></div>
            <p class="settings-controls__status" data-controls-status aria-live="polite"></p>
            <button class="game-menu__btn game-menu__btn--compact" type="button" data-settings-action="reset-bindings">Reset controls</button>
          </section>
        </div>
        <div class="settings-menu__footer">
          <button class="game-menu__btn game-menu__btn--primary" type="button" data-settings-action="close">Done</button>
        </div>
      </div>
    `

    this.masterSlider = this.query<HTMLInputElement>('#settings-master')
    this.musicSlider = this.query<HTMLInputElement>('#settings-music')
    this.sfxSlider = this.query<HTMLInputElement>('#settings-sfx')
    this.masterValue = this.query<HTMLElement>('[data-settings-value="master"]')
    this.musicValue = this.query<HTMLElement>('[data-settings-value="music"]')
    this.sfxValue = this.query<HTMLElement>('[data-settings-value="sfx"]')
    this.muteButton = this.query<HTMLButtonElement>('[data-settings-action="mute"]')
    this.subtitlesToggle = this.query<HTMLInputElement>('#settings-subtitles')
    this.qualitySelect = this.query<HTMLSelectElement>('#settings-quality')
    this.resolutionSlider = this.query<HTMLInputElement>('#settings-resolution')
    this.resolutionValue = this.query<HTMLElement>('[data-settings-value="resolution"]')
    this.controlsList = this.query<HTMLElement>('[data-settings-controls]')
    this.controlsStatus = this.query<HTMLElement>('[data-controls-status]')

    this.masterSlider.addEventListener('input', () => {
      this.audio.setMasterVolume(Number(this.masterSlider.value))
      this.syncFromAudio()
    })
    this.musicSlider.addEventListener('input', () => {
      this.audio.setMusicVolume(Number(this.musicSlider.value))
      this.syncFromAudio()
    })
    this.sfxSlider.addEventListener('input', () => {
      this.audio.setSfxVolume(Number(this.sfxSlider.value))
      this.syncFromAudio()
    })
    this.subtitlesToggle.addEventListener('change', () => {
      this.settings.subtitles = this.subtitlesToggle.checked
      this.emitChange()
    })
    this.qualitySelect.addEventListener('change', () => {
      const value = this.qualitySelect.value
      this.settings.quality = value === 'low' || value === 'medium' ? value : 'high'
      this.emitChange()
    })
    this.resolutionSlider.addEventListener('input', () => {
      this.settings.resolutionScale = Math.min(1, Math.max(0.5, Number(this.resolutionSlider.value)))
      this.resolutionValue.textContent = `${Math.round(this.settings.resolutionScale * 100)}%`
      this.emitChange()
    })
    this.muteButton.addEventListener('click', () => {
      this.audio.setMuted(!this.audio.isMuted)
      this.syncFromAudio()
    })
    this.query<HTMLButtonElement>('[data-settings-action="reset-bindings"]').addEventListener('click', () => {
      this.input.resetBindings()
      this.capturingAction = null
      this.controlsStatus.textContent = 'Controls reset to defaults.'
      this.renderControls()
      this.onBindingsChange?.(this.snapshotBindings())
    })
    this.query<HTMLButtonElement>('[data-settings-action="close"]').addEventListener('click', () => {
      this.cancelCapture()
      this.onClose?.()
    })

    // Capture-phase listener so a rebind consumes the key before menus do.
    window.addEventListener('keydown', this.handleCaptureKey, true)

    document.body.appendChild(this.root)
    this.renderControls()
  }

  /** Shows the overlay using the current persisted settings. */
  show(settings: GameSettings): void {
    this.settings = { ...settings }
    this.capturingAction = null
    this.controlsStatus.textContent = ''
    this.applySettingsToControls()
    this.renderControls()
    this.root.hidden = false
    this.root.querySelector<HTMLButtonElement>('[data-settings-action="close"]')?.focus()
  }

  hide(): void {
    this.cancelCapture()
    this.root.hidden = true
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleCaptureKey, true)
    this.root.remove()
  }

  private readonly handleCaptureKey = (event: KeyboardEvent): void => {
    if (!this.capturingAction) return
    event.preventDefault()
    event.stopImmediatePropagation()

    if (event.code === 'Escape') {
      this.cancelCapture('Rebind cancelled.')
      return
    }

    const conflict = this.findBindingConflict(event.code, this.capturingAction)
    if (conflict) {
      this.controlsStatus.textContent = `${keyLabel(event.code)} is already bound to ${conflict}.`
      this.cancelCapture()
      return
    }

    const action = this.capturingAction
    const gamepadBindings = this.input.getBindings(action).filter((binding) => binding.type !== 'key')
    this.input.setBindings(action, [{ type: 'key', code: event.code }, ...gamepadBindings])
    this.capturingAction = null
    this.controlsStatus.textContent = `${this.actionLabel(action)} is now ${keyLabel(event.code)}.`
    this.renderControls()
    this.onBindingsChange?.(this.snapshotBindings())
  }

  private findBindingConflict(code: string, exceptAction: string): string | null {
    for (const { action, label } of REMAPPABLE_ACTIONS) {
      if (action === exceptAction) continue
      const bound = this.input
        .getBindings(action)
        .some((binding) => binding.type === 'key' && binding.code === code)
      if (bound) return label
    }
    return null
  }

  private actionLabel(action: string): string {
    return REMAPPABLE_ACTIONS.find((entry) => entry.action === action)?.label ?? action
  }

  private cancelCapture(statusMessage?: string): void {
    if (!this.capturingAction) return
    this.capturingAction = null
    if (statusMessage !== undefined) {
      this.controlsStatus.textContent = statusMessage
    }
    this.renderControls()
  }

  private applySettingsToControls(): void {
    this.masterSlider.value = String(this.settings.masterVolume)
    this.musicSlider.value = String(this.settings.musicVolume)
    this.sfxSlider.value = String(this.settings.sfxVolume)
    this.masterValue.textContent = `${Math.round(this.settings.masterVolume * 100)}%`
    this.musicValue.textContent = `${Math.round(this.settings.musicVolume * 100)}%`
    this.sfxValue.textContent = `${Math.round(this.settings.sfxVolume * 100)}%`
    this.subtitlesToggle.checked = this.settings.subtitles
    this.qualitySelect.value = this.settings.quality
    this.resolutionSlider.value = String(this.settings.resolutionScale)
    this.resolutionValue.textContent = `${Math.round(this.settings.resolutionScale * 100)}%`
    this.muteButton.textContent = this.settings.muted ? 'Unmute' : 'Mute'
  }

  /** Pulls the live audio state into the settings snapshot and emits it. */
  private syncFromAudio(): void {
    this.settings = {
      ...this.settings,
      masterVolume: this.audio.getMasterVolumeSetting(),
      musicVolume: this.audio.getMusicVolume(),
      sfxVolume: this.audio.getSfxVolume(),
      muted: this.audio.isMuted,
    }
    this.applySettingsToControls()
    this.emitChange()
  }

  private emitChange(): void {
    this.onChange?.({ ...this.settings })
  }

  private snapshotBindings(): Record<string, Binding[]> {
    const bindings: Record<string, Binding[]> = {}
    for (const action of this.input.actions) bindings[action] = this.input.getBindings(action)
    return bindings
  }

  private renderControls(): void {
    this.controlsList.innerHTML = REMAPPABLE_ACTIONS.map(({ action, label }) => {
      const key = this.input.getBindings(action).find((binding) => binding.type === 'key')
      const capturing = this.capturingAction === action
      return `
        <div class="settings-controls__row">
          <span class="settings-controls__label">${label}</span>
          <kbd class="prompt-key prompt-key--keyboard">${key ? keyLabel(key.code) : '—'}</kbd>
          <button class="settings-controls__btn" type="button" data-rebind="${action}" ${capturing ? 'aria-pressed="true"' : ''}>
            ${capturing ? 'Press a key…' : 'Rebind'}
          </button>
        </div>
      `
    }).join('')

    for (const button of this.controlsList.querySelectorAll<HTMLButtonElement>('[data-rebind]')) {
      button.addEventListener('click', () => {
        const action = button.dataset.rebind ?? null
        this.capturingAction = action
        this.controlsStatus.textContent = 'Press a key to bind, Escape to cancel.'
        this.renderControls()
        if (action) {
          this.controlsList.querySelector<HTMLButtonElement>(`[data-rebind="${action}"]`)?.focus()
        }
      })
    }
  }

  private query<T extends Element = HTMLElement>(selector: string): T {
    const element = this.root.querySelector<T>(selector)
    if (!element) throw new Error(`Settings menu is missing element: ${selector}`)
    return element
  }
}
