export interface EndScreenOptions {
  onPlayAgain: () => void
  onBackToMenu: () => void
}

interface CreditEntry {
  role: string
  names: string[]
}

/**
 * Step 9.8 — End screen with credits, shown after the final chapter.
 */
export class EndScreen {
  private readonly root: HTMLElement

  constructor(options: EndScreenOptions) {
    const credits: CreditEntry[] = [
      { role: 'Design & Development', names: ['lana-3js contributors'] },
      { role: 'Art & Atmosphere', names: ['Procedural toon shading', 'Layered parallax world'] },
      { role: 'Audio', names: ['Procedural WebAudio ambience'] },
      { role: 'Engine', names: ['three.js'] },
      { role: 'Built With', names: ['Vite', 'TypeScript'] },
    ]

    this.root = document.createElement('div')
    this.root.className = 'game-menu game-menu--end'
    this.root.setAttribute('aria-label', 'End credits')
    this.root.hidden = true
    this.root.innerHTML = `
      <div class="game-menu__backdrop"></div>
      <div class="game-menu__panel game-menu__panel--end">
        <p class="end-screen__eyebrow">The journey is complete</p>
        <h2 class="game-menu__title">Thank you for playing</h2>
        <p class="game-menu__tagline">Little 2.5D Puzzle-Platformer</p>
        <dl class="end-screen__credits">
          ${credits
            .map(
              (entry) => `
                <div class="end-screen__credit">
                  <dt>${entry.role}</dt>
                  ${entry.names.map((name) => `<dd>${name}</dd>`).join('')}
                </div>`,
            )
            .join('')}
        </dl>
        <p class="end-screen__thanks">Made with care for quiet adventures.</p>
        <div class="game-menu__buttons">
          <button class="game-menu__btn game-menu__btn--primary" type="button" data-end-action="again">Play again</button>
          <button class="game-menu__btn" type="button" data-end-action="menu">Back to menu</button>
        </div>
      </div>
    `

    this.root
      .querySelector<HTMLButtonElement>('[data-end-action="again"]')!
      .addEventListener('click', () => options.onPlayAgain())
    this.root
      .querySelector<HTMLButtonElement>('[data-end-action="menu"]')!
      .addEventListener('click', () => options.onBackToMenu())

    document.body.appendChild(this.root)
  }

  show(): void {
    this.root.hidden = false
    this.root.querySelector<HTMLButtonElement>('[data-end-action="again"]')?.focus()
  }

  hide(): void {
    this.root.hidden = true
  }

  dispose(): void {
    this.root.remove()
  }
}
