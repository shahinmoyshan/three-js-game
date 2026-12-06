export type InputSource = 'keyboard' | 'gamepad'

export type Binding =
  | { type: 'key'; code: string }
  | { type: 'gamepadButton'; index: number }
  | { type: 'gamepadAxis'; axis: number; direction: -1 | 1 }

export type ActionMap = Readonly<Record<string, readonly Binding[]>>

export interface ActionEvent {
  action: string
  phase: 'pressed' | 'released'
  source: InputSource
  /** Analog strength in 0..1 (1 for digital inputs). */
  value: number
}

export type ActionListener = (event: ActionEvent) => void

const GAMEPAD_DEADZONE = 0.2

/**
 * The default bindings are keyboard-first, with a standard-mapping gamepad as
 * an alternative. Actions are semantic, so controls can be remapped later
 * without touching gameplay code.
 */
export const DEFAULT_ACTION_MAP: ActionMap = {
  moveLeft: [
    { type: 'key', code: 'KeyA' },
    { type: 'key', code: 'ArrowLeft' },
    { type: 'gamepadAxis', axis: 0, direction: -1 },
    { type: 'gamepadButton', index: 14 },
  ],
  moveRight: [
    { type: 'key', code: 'KeyD' },
    { type: 'key', code: 'ArrowRight' },
    { type: 'gamepadAxis', axis: 0, direction: 1 },
    { type: 'gamepadButton', index: 15 },
  ],
  moveUp: [
    { type: 'key', code: 'KeyW' },
    { type: 'key', code: 'ArrowUp' },
    { type: 'gamepadAxis', axis: 1, direction: -1 },
    { type: 'gamepadButton', index: 12 },
  ],
  moveDown: [
    { type: 'key', code: 'KeyS' },
    { type: 'key', code: 'ArrowDown' },
    { type: 'gamepadAxis', axis: 1, direction: 1 },
    { type: 'gamepadButton', index: 13 },
  ],
  jump: [
    { type: 'key', code: 'Space' },
    { type: 'gamepadButton', index: 0 },
  ],
  crouch: [
    { type: 'key', code: 'ShiftLeft' },
    { type: 'key', code: 'ShiftRight' },
    { type: 'gamepadButton', index: 4 },
  ],
  interact: [
    { type: 'key', code: 'KeyE' },
    { type: 'gamepadButton', index: 2 },
  ],
  callCompanion: [
    { type: 'key', code: 'KeyC' },
    { type: 'gamepadButton', index: 3 },
  ],
  distractEnemies: [
    { type: 'key', code: 'KeyC' },
    { type: 'gamepadButton', index: 3 },
  ],
  sprint: [
    { type: 'key', code: 'ShiftLeft' },
    { type: 'key', code: 'ShiftRight' },
    { type: 'gamepadButton', index: 7 },
  ],
  respawn: [
    { type: 'key', code: 'KeyR' },
    { type: 'gamepadButton', index: 8 },
  ],
  freeFlyUp: [
    { type: 'key', code: 'KeyE' },
    { type: 'gamepadButton', index: 4 },
  ],
  freeFlyDown: [
    { type: 'key', code: 'KeyQ' },
    { type: 'gamepadButton', index: 5 },
  ],
  toggleDebug: [{ type: 'key', code: 'F3' }],
  toggleFreeFly: [{ type: 'key', code: 'F4' }],
  pauseToggle: [
    { type: 'key', code: 'Escape' },
    { type: 'gamepadButton', index: 9 },
  ],
}

interface GamepadSnapshot {
  buttons: readonly GamepadButton[]
  axes: readonly number[]
}

interface BindingValue {
  value: number
  source: InputSource
}

/**
 * Polls keyboard and gamepad state once per frame and exposes semantic actions
 * (move, jump, interact) plus edge-triggered press/release queries.
 */
export class InputManager {
  private actionMap: Map<string, Binding[]>
  private readonly heldKeys = new Set<string>()
  private readonly pendingKeys = new Set<string>()
  private readonly actionListeners = new Set<ActionListener>()

  /** False while a menu overlay owns the keyboard, so native focus works. */
  private gameplayActive = true

  private values = new Map<string, number>()
  private previousValues = new Map<string, number>()
  private sources = new Map<string, InputSource>()
  private pressed = new Set<string>()
  private released = new Set<string>()
  private lastSource: InputSource = 'keyboard'

  constructor(actionMap: ActionMap = DEFAULT_ACTION_MAP) {
    this.actionMap = cloneActionMap(actionMap)

    window.addEventListener('keydown', this.handleKeyDown)
    window.addEventListener('keyup', this.handleKeyUp)
    window.addEventListener('blur', this.handleBlur)
    window.addEventListener('gamepadconnected', this.handleGamepadConnected)
    window.addEventListener('gamepaddisconnected', this.handleGamepadDisconnected)
    document.addEventListener('visibilitychange', this.handleVisibilityChange)
  }

  get actions(): string[] {
    return [...this.actionMap.keys()]
  }

  /** Call once per rendered frame, before fixed updates. */
  update(): void {
    if (!this.gameplayActive) {
      // Menus are up: drop any stuck state without polling gameplay input.
      this.values.clear()
      this.previousValues.clear()
      this.sources.clear()
      this.pressed.clear()
      this.released.clear()
      return
    }

    const gamepad = this.pollGamepad()
    const nextValues = new Map<string, number>()
    const nextSources = new Map<string, InputSource>()

    for (const [action, bindings] of this.actionMap) {
      let value = 0
      let source: InputSource = 'keyboard'

      for (const binding of bindings) {
        const result = this.evaluateBinding(binding, gamepad)
        if (result.value > value) {
          value = result.value
          source = result.source
        }
      }

      if (value > 0) {
        nextValues.set(action, value)
        nextSources.set(action, source)
      }
    }

    this.pendingKeys.clear()

    const pressedNow: string[] = []
    const releasedNow: string[] = []
    for (const action of nextValues.keys()) {
      if (!this.previousValues.has(action)) pressedNow.push(action)
    }
    for (const action of this.previousValues.keys()) {
      if (!nextValues.has(action)) releasedNow.push(action)
    }

    const previousSources = this.sources
    this.previousValues = nextValues
    this.values = nextValues
    this.sources = nextSources
    this.pressed = new Set(pressedNow)
    this.released = new Set(releasedNow)

    // Remember which device the player last used so UI prompts can follow it.
    for (const [action, source] of nextSources) {
      if (source === 'gamepad' && (nextValues.get(action) ?? 0) > 0) {
        this.lastSource = 'gamepad'
        break
      }
    }

    for (const action of pressedNow) {
      this.emit({
        action,
        phase: 'pressed',
        source: nextSources.get(action) ?? 'keyboard',
        value: nextValues.get(action) ?? 0,
      })
    }
    for (const action of releasedNow) {
      this.emit({
        action,
        phase: 'released',
        source: previousSources.get(action) ?? 'keyboard',
        value: 0,
      })
    }
  }

  isDown(action: string): boolean {
    return (this.values.get(action) ?? 0) > 0
  }

  wasPressed(action: string): boolean {
    return this.pressed.has(action)
  }

  wasReleased(action: string): boolean {
    return this.released.has(action)
  }

  /** Analog strength in 0..1. */
  getValue(action: string): number {
    return this.values.get(action) ?? 0
  }

  /** Signed analog value in -1..1 for a pair of opposing actions. */
  getAxis(negativeAction: string, positiveAction: string): number {
    return Math.max(-1, Math.min(1, this.getValue(positiveAction) - this.getValue(negativeAction)))
  }

  getBindings(action: string): Binding[] {
    return [...(this.actionMap.get(action) ?? [])]
  }

  /** Whether gameplay input is currently owned by the game or a menu. */
  get isGameplayActive(): boolean {
    return this.gameplayActive
  }

  /** The device used for the most recent input, for keyboard/gamepad prompts. */
  get lastInputSource(): InputSource {
    return this.lastSource
  }

  setBindings(action: string, bindings: readonly Binding[]): void {
    this.actionMap.set(action, [...bindings])
  }

  resetBindings(): void {
    this.actionMap = cloneActionMap(DEFAULT_ACTION_MAP)
    this.previousValues.clear()
  }

  /** Toggles gameplay input; menus (and the pause/settings state) own the keyboard. */
  setGameplayActive(active: boolean): void {
    this.gameplayActive = active
    if (!active) {
      this.heldKeys.clear()
      this.pendingKeys.clear()
      this.values.clear()
      this.previousValues.clear()
      this.sources.clear()
      this.pressed.clear()
      this.released.clear()
    }
  }

  /**
   * Polls one action's gamepad bindings while menus own the input.
   * Used for Start-to-resume, where the full input update is suspended.
   */
  pollMenuAction(action: string): boolean {
    const gamepad = this.pollGamepad()
    if (!gamepad) return false
    const bindings = this.actionMap.get(action) ?? []
    return bindings.some((binding) => {
      if (binding.type === 'gamepadButton') return gamepad.buttons[binding.index]?.pressed ?? false
      if (binding.type === 'gamepadAxis') {
        return applyDeadzone((gamepad.axes[binding.axis] ?? 0) * binding.direction) > 0
      }
      return false
    })
  }

  onAction(listener: ActionListener): () => void {
    this.actionListeners.add(listener)
    return () => {
      this.actionListeners.delete(listener)
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown)
    window.removeEventListener('keyup', this.handleKeyUp)
    window.removeEventListener('blur', this.handleBlur)
    window.removeEventListener('gamepadconnected', this.handleGamepadConnected)
    window.removeEventListener('gamepaddisconnected', this.handleGamepadDisconnected)
    document.removeEventListener('visibilitychange', this.handleVisibilityChange)
    this.actionListeners.clear()
    this.heldKeys.clear()
    this.pendingKeys.clear()
  }

  private emit(event: ActionEvent): void {
    for (const listener of this.actionListeners) listener(event)
  }

  private pollGamepad(): GamepadSnapshot | null {
    const pads = navigator.getGamepads?.() ?? []
    for (const pad of pads) {
      if (pad?.connected) {
        return { buttons: pad.buttons, axes: pad.axes }
      }
    }
    return null
  }

  private evaluateBinding(binding: Binding, gamepad: GamepadSnapshot | null): BindingValue {
    switch (binding.type) {
      case 'key':
        return {
          value: this.heldKeys.has(binding.code) || this.pendingKeys.has(binding.code) ? 1 : 0,
          source: 'keyboard',
        }

      case 'gamepadButton': {
        const button = gamepad?.buttons[binding.index]
        if (!button) return { value: 0, source: 'gamepad' }
        const raw = Math.max(button.value, button.pressed ? 1 : 0)
        return { value: applyDeadzone(raw), source: 'gamepad' }
      }

      case 'gamepadAxis': {
        const axis = gamepad?.axes[binding.axis] ?? 0
        const signed = axis * binding.direction
        return { value: applyDeadzone(signed), source: 'gamepad' }
      }
    }
  }

  private isBoundKey(code: string): boolean {
    for (const bindings of this.actionMap.values()) {
      for (const binding of bindings) {
        if (binding.type === 'key' && binding.code === code) return true
      }
    }
    return false
  }

  private isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false
    if (target.isContentEditable) return true
    if (target instanceof HTMLInputElement) return !NON_TEXT_INPUT_TYPES.has(target.type)
    return target.tagName === 'TEXTAREA' || target.tagName === 'SELECT'
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.gameplayActive) return
    if (this.isEditableTarget(event.target)) return
    if (!this.isBoundKey(event.code)) return

    event.preventDefault()
    if (event.repeat) return
    this.lastSource = 'keyboard'
    this.heldKeys.add(event.code)
    this.pendingKeys.add(event.code)
  }

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.heldKeys.delete(event.code)
    if (!this.gameplayActive) return
    if (!this.isBoundKey(event.code)) return
    event.preventDefault()
  }

  private readonly handleBlur = (): void => {
    // Without this a key held while the window loses focus would stay stuck.
    this.heldKeys.clear()
    this.pendingKeys.clear()
  }

  private readonly handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.heldKeys.clear()
      this.pendingKeys.clear()
    }
  }

  private readonly handleGamepadConnected = (event: GamepadEvent): void => {
    console.info(`[input] Gamepad connected: ${event.gamepad.id}`)
  }

  private readonly handleGamepadDisconnected = (event: GamepadEvent): void => {
    console.info(`[input] Gamepad disconnected: ${event.gamepad.id}`)
  }
}

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
])

function applyDeadzone(value: number): number {
  if (value <= GAMEPAD_DEADZONE) return 0
  return Math.min((value - GAMEPAD_DEADZONE) / (1 - GAMEPAD_DEADZONE), 1)
}

function cloneActionMap(actionMap: ActionMap): Map<string, Binding[]> {
  return new Map(Object.entries(actionMap).map(([action, bindings]) => [action, [...bindings]]))
}
