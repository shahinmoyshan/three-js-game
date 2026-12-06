import type { LevelSelectorOption } from '../levels/level-loader'

export interface ChapterSelectOptions {
  levels: readonly LevelSelectorOption[]
  isUnlocked: (index: number) => boolean
  isCompleted: (index: number) => boolean
  onSelect: (index: number) => void
  onClose: () => void
}

/**
 * Step 9.5 — Chapter select overlay. Lists the story chapters in order and
 * locks any chapter the player has not reached yet.
 */
export class ChapterSelect {
  private readonly root: HTMLElement
  private readonly list: HTMLElement
  private readonly levels: readonly LevelSelectorOption[]
  private readonly isUnlocked: (index: number) => boolean
  private readonly isCompleted: (index: number) => boolean
  private readonly onSelect: (index: number) => void

  constructor(options: ChapterSelectOptions) {
    this.levels = options.levels
    this.isUnlocked = options.isUnlocked
    this.isCompleted = options.isCompleted
    this.onSelect = options.onSelect

    this.root = document.createElement('div')
    this.root.className = 'game-menu'
    this.root.setAttribute('aria-label', 'Chapter select')
    this.root.hidden = true
    this.root.innerHTML = `
      <div class="game-menu__backdrop"></div>
      <div class="game-menu__panel game-menu__panel--chapters">
        <h2 class="game-menu__title">Chapters</h2>
        <p class="game-menu__tagline">Pick up any chapter you have reached.</p>
        <div class="chapter-list" data-chapter-list></div>
        <div class="game-menu__buttons">
          <button class="game-menu__btn" type="button" data-chapter-action="close">Back</button>
        </div>
      </div>
    `
    this.list = this.root.querySelector<HTMLElement>('[data-chapter-list]')!
    this.root
      .querySelector<HTMLButtonElement>('[data-chapter-action="close"]')!
      .addEventListener('click', () => options.onClose())
    document.body.appendChild(this.root)
  }

  show(): void {
    this.render()
    this.root.hidden = false
    this.root.querySelector<HTMLButtonElement>('.chapter-list__btn:not(:disabled)')?.focus()
  }

  hide(): void {
    this.root.hidden = true
  }

  dispose(): void {
    this.root.remove()
  }

  private render(): void {
    this.list.innerHTML = ''
    this.levels.forEach((level, index) => {
      const unlocked = this.isUnlocked(index)
      const completed = this.isCompleted(index)
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'chapter-list__btn'
      button.disabled = !unlocked
      button.innerHTML = `
        <span class="chapter-list__index">${String(index + 1).padStart(2, '0')}</span>
        <span class="chapter-list__body">
          <span class="chapter-list__name">${level.label}</span>
          <span class="chapter-list__description">${unlocked ? level.description : 'Locked'}</span>
        </span>
        <span class="chapter-list__state" aria-hidden="true">${completed ? '✓' : unlocked ? '›' : '🔒'}</span>
      `
      if (unlocked) button.addEventListener('click', () => this.onSelect(index))
      this.list.appendChild(button)
    })
  }
}
