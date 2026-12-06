const FADE_OUT_MS = 380
const FADE_IN_MS = 520
const CHAPTER_CARD_MS = 2600

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

/**
 * Step 9.5 / 9.6 — Full-screen black fade used between levels and menus, plus
 * the chapter title card that appears as a level fades in.
 */
export class ScreenTransition {
  private readonly fadeElement: HTMLElement
  private readonly chapterElement: HTMLElement
  private readonly eyebrowElement: HTMLElement
  private readonly titleElement: HTMLElement
  private chapterTimer: number | null = null

  constructor() {
    this.fadeElement = document.createElement('div')
    this.fadeElement.className = 'screen-fade'
    this.fadeElement.setAttribute('aria-hidden', 'true')
    this.fadeElement.hidden = true

    this.chapterElement = document.createElement('div')
    this.chapterElement.className = 'chapter-card'
    this.chapterElement.setAttribute('aria-live', 'polite')
    this.chapterElement.hidden = true
    this.chapterElement.innerHTML = `
      <p class="chapter-card__eyebrow" data-chapter-eyebrow></p>
      <h2 class="chapter-card__title" data-chapter-title></h2>
    `
    this.eyebrowElement = this.chapterElement.querySelector<HTMLElement>('[data-chapter-eyebrow]')!
    this.titleElement = this.chapterElement.querySelector<HTMLElement>('[data-chapter-title]')!

    document.body.append(this.fadeElement, this.chapterElement)
  }

  /** Fades the screen to black. */
  async fadeOut(duration = FADE_OUT_MS): Promise<void> {
    this.fadeElement.hidden = false
    // Force a style flush so the opacity transition runs from 0.
    void this.fadeElement.offsetWidth
    this.fadeElement.classList.add('is-visible')
    await wait(duration)
  }

  /** Fades the screen back in from black. */
  async fadeIn(duration = FADE_IN_MS): Promise<void> {
    this.fadeElement.classList.remove('is-visible')
    await wait(duration)
    this.fadeElement.hidden = true
  }

  /** Shows the chapter title card for a few seconds. */
  showChapter(index: number, title: string): void {
    if (this.chapterTimer !== null) window.clearTimeout(this.chapterTimer)
    this.eyebrowElement.textContent = `Chapter ${index + 1}`
    this.titleElement.textContent = title
    this.chapterElement.hidden = false
    void this.chapterElement.offsetWidth
    this.chapterElement.classList.add('is-visible')
    this.chapterTimer = window.setTimeout(() => {
      this.chapterElement.classList.remove('is-visible')
      this.chapterTimer = window.setTimeout(() => {
        this.chapterElement.hidden = true
        this.chapterTimer = null
      }, 500)
    }, CHAPTER_CARD_MS)
  }

  hideChapter(): void {
    if (this.chapterTimer !== null) window.clearTimeout(this.chapterTimer)
    this.chapterTimer = null
    this.chapterElement.classList.remove('is-visible')
    this.chapterElement.hidden = true
  }

  dispose(): void {
    this.hideChapter()
    this.fadeElement.remove()
    this.chapterElement.remove()
  }
}
