export interface PauseMenuOptions {
  onResume: () => void
  onOpenSettings: () => void
  onBackToMenu: () => void
}

/**
 * Pause overlay: Resume, Settings, Back to menu.
 */
export class PauseMenu {
  private readonly root: HTMLElement

  constructor(options: PauseMenuOptions) {
    this.root = document.createElement('div')
    this.root.className = 'game-menu'
    this.root.setAttribute('aria-label', 'Pause menu')
    this.root.hidden = true
    this.root.innerHTML = `
      <div class="game-menu__backdrop"></div>
      <div class="game-menu__panel">
        <h2 class="game-menu__title">Paused</h2>
        <div class="game-menu__buttons">
          <button class="game-menu__btn game-menu__btn--primary" type="button" data-menu-action="resume">Resume</button>
          <button class="game-menu__btn" type="button" data-menu-action="settings">Settings</button>
          <button class="game-menu__btn" type="button" data-menu-action="back-to-menu">Back to menu</button>
        </div>
      </div>
    `

    const resumeButton = this.root.querySelector<HTMLButtonElement>('[data-menu-action="resume"]')!
    const settingsButton = this.root.querySelector<HTMLButtonElement>('[data-menu-action="settings"]')!
    const backButton = this.root.querySelector<HTMLButtonElement>('[data-menu-action="back-to-menu"]')!

    resumeButton.addEventListener('click', () => options.onResume())
    settingsButton.addEventListener('click', () => options.onOpenSettings())
    backButton.addEventListener('click', () => options.onBackToMenu())

    document.body.appendChild(this.root)
  }

  show(): void {
    this.root.hidden = false
    this.root.querySelector<HTMLButtonElement>('[data-menu-action="resume"]')?.focus()
  }

  hide(): void {
    this.root.hidden = true
  }

  dispose(): void {
    this.root.remove()
  }
}
