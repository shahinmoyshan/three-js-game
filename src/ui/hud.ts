import type { InputManager } from '../core/input'
import { renderPromptTemplate, type PromptDevice } from './input-prompts'

export interface HudOptions {
  input: InputManager
  /** Step 9.3 / 8.6 — captions only show when the subtitles setting is on. */
  subtitlesEnabled: () => boolean
}

/**
 * Step 9.7 — In-game HUD: tutorial hints (top-left), a context prompt for the
 * nearest interactable (bottom-center), and a caption line for subtitle-mode
 * sound descriptions. Hint text uses `{action}` tokens that re-render with
 * keyboard or gamepad key caps as the player switches devices.
 */
export class Hud {
  private readonly input: InputManager
  private readonly subtitlesEnabled: () => boolean
  private readonly root: HTMLElement
  private readonly hintElement: HTMLElement
  private readonly promptElement: HTMLElement
  private readonly captionElement: HTMLElement

  private device: PromptDevice = 'keyboard'
  private hintTemplate: string | null = null
  private promptTemplate: string | null = null
  private captionTimer: number | null = null

  constructor(options: HudOptions) {
    this.input = options.input
    this.subtitlesEnabled = options.subtitlesEnabled

    this.root = document.createElement('div')
    this.root.className = 'hud'
    this.root.setAttribute('aria-live', 'polite')
    this.root.innerHTML = `
      <div class="hud__hint" data-hud="hint" hidden></div>
      <div class="hud__caption" data-hud="caption" hidden></div>
      <div class="hud__prompt" data-hud="prompt" hidden></div>
    `
    this.hintElement = this.root.querySelector<HTMLElement>('[data-hud="hint"]')!
    this.promptElement = this.root.querySelector<HTMLElement>('[data-hud="prompt"]')!
    this.captionElement = this.root.querySelector<HTMLElement>('[data-hud="caption"]')!
    document.body.appendChild(this.root)
  }

  /** Shows a hint template such as `'Move with {moveLeft} {moveRight}'`. */
  setHint(template: string | null): void {
    this.hintTemplate = template
    this.renderHint()
  }

  /** Shows a context prompt template such as `'{interact} Interact'`. */
  setPrompt(template: string | null): void {
    this.promptTemplate = template
    this.renderPrompt()
  }

  /** Switches key caps between keyboard and gamepad glyphs. */
  setDevice(device: PromptDevice): void {
    if (device === this.device) return
    this.device = device
    this.renderHint()
    this.renderPrompt()
  }

  /** Re-renders after bindings changed in the settings menu. */
  refresh(): void {
    this.renderHint()
    this.renderPrompt()
  }

  /** Shows a timed caption when subtitles are enabled. */
  showCaption(text: string, seconds = 2.4): void {
    if (!this.subtitlesEnabled()) return
    if (this.captionTimer !== null) window.clearTimeout(this.captionTimer)
    this.captionElement.textContent = text
    this.captionElement.hidden = false
    this.captionTimer = window.setTimeout(() => {
      this.captionElement.hidden = true
      this.captionTimer = null
    }, seconds * 1000)
  }

  /** Hides hints and prompts while menus are up. */
  setVisible(visible: boolean): void {
    this.root.hidden = !visible
  }

  dispose(): void {
    if (this.captionTimer !== null) window.clearTimeout(this.captionTimer)
    this.root.remove()
  }

  private renderHint(): void {
    if (this.hintTemplate === null) {
      this.hintElement.hidden = true
      this.hintElement.innerHTML = ''
      return
    }
    this.hintElement.innerHTML = renderPromptTemplate(this.input, this.hintTemplate, this.device)
    this.hintElement.hidden = false
  }

  private renderPrompt(): void {
    if (this.promptTemplate === null) {
      this.promptElement.hidden = true
      this.promptElement.innerHTML = ''
      return
    }
    this.promptElement.innerHTML = renderPromptTemplate(this.input, this.promptTemplate, this.device)
    this.promptElement.hidden = false
  }
}
