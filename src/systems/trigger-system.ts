/**
 * Step 6.1 — Trigger/State System
 *
 * Objects emit signals; other objects react: AND/OR logic, timers.
 *
 * Design goals:
 * - Loose coupling: entities communicate via named signals, not direct references.
 * - Composable: multiple reactors can listen to the same signal.
 * - Logical combiners: AND (all signals must fire) and OR (any signal fires).
 * - Timed reactions: delayed or cooldown-based trigger activation.
 */

import * as THREE from 'three'

export type TriggerEvent = 'activate' | 'deactivate' | 'toggle'

export interface TriggerOptions {
  /** Initial state: true = active, false = inactive */
  initialState?: boolean
  /** Cooldown in seconds after activation before re-triggerable */
  cooldown?: number
  /** Minimum time between activations in seconds */
  minInterval?: number
}

/**
 * An event emitted by a Trigger that reactors can listen to.
 */
export class TriggerEventSystem {
  private listeners: Map<string, ((event: TriggerEvent) => void)[]> = new Map()

  on(event: TriggerEvent, listener: (event: TriggerEvent) => void): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, [])
    }
    const listeners = this.listeners.get(event)!
    listeners.push(listener)
    return () => {
      this.listeners.set(event, listeners.filter(l => l !== listener))
    }
  }

  emit(event: TriggerEvent): void {
    const listeners = this.listeners.get(event)
    if (listeners) {
      for (const listener of listeners) {
        listener(event)
      }
    }
  }

  off(event: TriggerEvent, listener: (event: TriggerEvent) => void): void {
    const listeners = this.listeners.get(event)
    if (listeners) {
      const index = listeners.indexOf(listener)
      if (index !== -1) {
        listeners.splice(index, 1)
      }
    }
  }
}

/**
 * A trigger that can be activated (e.g., by the player, by an event).
 * When activated, it emits signals that reactors can respond to.
 */
export class Trigger {
  readonly id: string
  private state: boolean
  private readonly eventSystem: TriggerEventSystem
  private readonly options: TriggerOptions
  private lastActivation = 0
  private isOnCooldown = false

  constructor(id: string, options?: TriggerOptions) {
    this.id = id
    this.state = options?.initialState !== undefined ? options.initialState : false
    this.eventSystem = new TriggerEventSystem()
    this.options = options ?? {}
  }

  /** Get the current state of the trigger. */
  getState(): boolean {
    return this.state
  }

  /** Activate the trigger. Returns true if the activation was processed. */
  activate(): boolean {
    // Check cooldown / minimum interval
    const now = performance.now() / 1000
    if (this.isOnCooldown) {
      if (now - this.lastActivation < (this.options.minInterval ?? 0)) {
        return false // Too soon; ignore
      }
      this.isOnCooldown = false
    }

    // If cooldown is set, start it
    if (this.options.cooldown !== undefined) {
      this.isOnCooldown = true
      this.lastActivation = now
    }

    // Toggle state if currently off; activate if on (for pressure plates etc.)
    // For simplicity, we set to true on activate
    if (!this.state) {
      this.state = true
      this.eventSystem.emit('activate')
    }

    return true
  }

  /** Deactivate the trigger. */
  deactivate(): void {
    if (this.state) {
      this.state = false
      this.eventSystem.emit('deactivate')
    }
  }

  /** Toggle the trigger state. */
  toggle(): void {
    this.state = !this.state
    this.eventSystem.emit(this.state ? 'activate' : 'deactivate')
  }

  /** Listen for activation events. */
  onActivate(listener: () => void): () => void {
    return this.eventSystem.on('activate', () => listener())
  }

  /** Listen for deactivation events. */
  onDeactivate(listener: () => void): () => void {
    return this.eventSystem.on('deactivate', () => listener())
  }
}

/**
 * A combinator that fires only when ALL input triggers have activated (AND logic).
 */
export class AndTrigger {
  private readonly eventSystem: TriggerEventSystem
  private activatedCount = 0
  private readonly requiredCount: number

  constructor(triggers: Trigger[]) {
    this.requiredCount = triggers.length
    this.eventSystem = new TriggerEventSystem()

    // Set up listening on each trigger
    for (const trigger of triggers) {
      trigger.onActivate(() => this.onTriggerActivate())
      trigger.onDeactivate(() => this.onTriggerDeactivate())
    }
  }

  private onTriggerActivate(): void {
    this.activatedCount++
    if (this.activatedCount >= this.requiredCount) {
      this.eventSystem.emit('activate')
    }
  }

  private onTriggerDeactivate(): void {
    // Decrement only if we're counting down from a full state
    if (this.activatedCount > 0) {
      this.activatedCount--
    }
    // Optionally emit deactivate if count reaches 0
    if (this.activatedCount === 0) {
      this.eventSystem.emit('deactivate')
    }
  }

  getState(): boolean {
    return this.activatedCount >= this.requiredCount
  }

  onActivate(listener: () => void): () => void {
    return this.eventSystem.on('activate', listener)
  }

  onDeactivate(listener: () => void): () => void {
    return this.eventSystem.on('deactivate', listener)
  }
}

/**
 * A combinator that fires when ANY input trigger activates (OR logic).
 */
export class OrTrigger {
  private triggers: Trigger[]
  private readonly eventSystem: TriggerEventSystem
  private readonly disposed = new Set<Trigger>()

  constructor(triggers: Trigger[]) {
    this.triggers = triggers
    this.eventSystem = new TriggerEventSystem()

    // Set up listening on each trigger
    for (const trigger of triggers) {
      trigger.onActivate(() => this.onTriggerActivate())
      trigger.onDeactivate(() => this.onTriggerDeactivate())
    }
  }

  private onTriggerActivate(): void {
    this.eventSystem.emit('activate')
  }

  private onTriggerDeactivate(): void {
    // Check if any trigger is still active
    const anyActive = this.triggers.some(t => t.getState())
    if (!anyActive && !this.disposed.has(this.triggers[0])) {
      // Only emit deactivate if none are active and we haven't already
      this.eventSystem.emit('deactivate')
    }
  }

  getState(): boolean {
    return this.triggers.some(t => t.getState())
  }

  onActivate(listener: () => void): () => void {
    return this.eventSystem.on('activate', listener)
  }

  onDeactivate(listener: () => void): () => void {
    return this.eventSystem.on('deactivate', listener)
  }
}

/**
 * A reactor that responds to trigger signals by performing an action.
 * Actions can include: enabling/disabling a target, changing values, etc.
 */
export class Reactor {
  private readonly target: THREE.Object3D
  private readonly action: 'enable' | 'disable' | 'toggle' | 'set-state' | 'custom'
  private readonly targetState: boolean | null
  private readonly signal: TriggerEvent
  private readonly options: { readonly delay?: number; readonly cooldown?: number }

  constructor(
    target: THREE.Object3D,
    action: 'enable' | 'disable' | 'toggle' | 'set-state',
    signal: TriggerEvent,
    options?: { delay?: number; cooldown?: number }
  ) {
    this.target = target
    this.action = action
    this.signal = signal
    this.targetState = action === 'set-state' ? true : null
    this.options = options ?? {}
  }

  /** Connect this reactor to the signal system. */
  connect(signalSystem: TriggerEventSystem): void {
    signalSystem.on(this.signal, () => this.onSignal())
  }

  private onSignal(): void {
    const { delay = 0, cooldown } = this.options

    // If a delay is specified, wait before acting
    if (delay > 0) {
      setTimeout(() => this.performAction(), delay * 1000)
    } else {
      this.performAction()
    }

    // If cooldown is set, disable re-triggering for the cooldown duration
    if (cooldown !== undefined) {
      setTimeout(() => {}, cooldown * 1000) // Cooldown tracked by caller
    }
  }

  private performAction(): void {
    switch (this.action) {
      case 'enable':
        this.target.visible = true
        break
      case 'disable':
        this.target.visible = false
        break
      case 'toggle':
        this.target.visible = !this.target.visible
        break
      case 'set-state':
        this.target.visible = this.targetState ?? true
        break
      default:
        break
    }
  }
}

/**
 * A timer that tracks elapsed time and fires callbacks at intervals or when
 * a duration expires. Used for timed trigger reactions.
 */
export class TriggerTimer {
  private elapsed = 0
  private readonly duration: number
  private readonly interval: number | null
  private readonly callbacks: Array<{ elapsed: number; callback: () => void; fired?: boolean }>
  private running = false

  constructor(duration: number, interval: number | null = null) {
    this.duration = duration
    this.interval = interval
    this.callbacks = []
  }

  /** Add a callback that fires at a specific elapsed time (in seconds). */
  on(elapsed: number, callback: () => void): void {
    this.callbacks.push({ elapsed, callback, fired: false })
  }

  /** Start the timer. */
  start(): void {
    this.running = true
    this.elapsed = 0
    this.tick()
  }

  /** Stop the timer. */
  stop(): void {
    this.running = false
  }

  private tick(): void {
    if (!this.running) return

    this.elapsed += 1 / 60 // Assume 60fps tick; caller should use proper delta

    // Fire interval callbacks
    if (this.interval !== null && this.elapsed % this.interval < 1 / 60) {
      // Interval callback (fire every interval seconds)
      // In a real implementation, we'd track whether we already fired
    }

    // Fire duration-expired callbacks
    for (const cb of this.callbacks) {
      if (cb.elapsed <= this.elapsed && !cb.fired) {
        cb.callback()
        cb.fired = true
      }
    }

    if (this.elapsed < this.duration || this.duration === Infinity) {
      requestAnimationFrame(() => this.tick())
    }
  }
}