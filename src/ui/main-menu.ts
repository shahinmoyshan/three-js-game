export interface MainMenuOptions {
  /** Whether a saved run exists, enabling the Continue button. */
  canContinue: () => boolean
  onPlay: () => void
  onContinue: () => void
  /** Step 9.5 — opens chapter select. Omit to hide the button. */
  onChapterSelect?: () => void
  onOpenSettings: () => void
  onQuit: () => void
}

/**
 * Main menu overlay: Play, Continue, Chapters, Settings, Quit.
 */
export class MainMenu {
  private readonly root: HTMLElement
  private readonly continueButton: HTMLButtonElement
  private readonly taglineElement: HTMLElement
  private readonly defaultTagline = 'A small, cinematic journey with a friend.'
  private readonly canContinue: () => boolean

  constructor(options: MainMenuOptions) {
    this.canContinue = options.canContinue

    this.root = document.createElement('div')
    this.root.className = 'game-menu'
    this.root.setAttribute('aria-label', 'Main menu')
    this.root.hidden = true
    this.root.innerHTML = `
      <div class="game-menu__backdrop"></div>
      <div class="game-menu__panel">
        <h1 class="game-menu__title">Little 2.5D Puzzle-Platformer</h1>
        <p class="game-menu__tagline" data-menu-tagline>${this.defaultTagline}</p>
        <div class="game-menu__buttons">
          <button class="game-menu__btn game-menu__btn--primary" type="button" data-menu-action="play">Play</button>
          <button class="game-menu__btn" type="button" data-menu-action="continue">Continue</button>
          ${options.onChapterSelect ? '<button class="game-menu__btn" type="button" data-menu-action="chapters">Chapters</button>' : ''}
          <button class="game-menu__btn" type="button" data-menu-action="settings">Settings</button>
          <button class="game-menu__btn" type="button" data-menu-action="quit">Quit</button>
        </div>
      </div>
    `

    this.continueButton = this.root.querySelector<HTMLButtonElement>('[data-menu-action="continue"]')!
    this.taglineElement = this.root.querySelector<HTMLElement>('[data-menu-tagline]')!

    const playButton = this.root.querySelector<HTMLButtonElement>('[data-menu-action="play"]')!
    const chaptersButton = this.root.querySelector<HTMLButtonElement>('[data-menu-action="chapters"]')
    const settingsButton = this.root.querySelector<HTMLButtonElement>('[data-menu-action="settings"]')!
    const quitButton = this.root.querySelector<HTMLButtonElement>('[data-menu-action="quit"]')!

    playButton.addEventListener('click', () => options.onPlay())
    this.continueButton.addEventListener('click', () => options.onContinue())
    chaptersButton?.addEventListener('click', () => options.onChapterSelect?.())
    settingsButton.addEventListener('click', () => options.onOpenSettings())
    quitButton.addEventListener('click', () => options.onQuit())

    this.refresh()
    document.body.appendChild(this.root)
  }

  show(): void {
    this.setNotice(null)
    this.refresh()
    this.root.hidden = false
    this.focusPrimary()
  }

  hide(): void {
    this.root.hidden = true
  }

  /** Re-evaluates whether Continue is available (a save may appear mid-session). */
  refresh(): void {
    this.continueButton.disabled = !this.canContinue()
  }

  /** Replaces the tagline, e.g. after the browser refuses to close the tab. */
  setNotice(text: string | null): void {
    this.taglineElement.textContent = text ?? this.defaultTagline
  }

  dispose(): void {
    this.root.remove()
  }

  private focusPrimary(): void {
    const primary = this.root.querySelector<HTMLButtonElement>('[data-menu-action="play"]')
    primary?.focus()
  }
}
