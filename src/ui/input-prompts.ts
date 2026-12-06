import type { Binding, InputManager } from '../core/input'

/**
 * Step 9.7 — Device-aware input prompts.
 *
 * Turns semantic actions into short key labels, so hints can read
 * "Jump with [Space]" on a keyboard and "Jump with [A]" on a gamepad.
 * Labels are derived from the live binding map, so remapped controls are
 * reflected automatically.
 */

export type PromptDevice = 'keyboard' | 'gamepad'

const KEY_LABELS: Record<string, string> = {
  KeyA: 'A',
  KeyB: 'B',
  KeyC: 'C',
  KeyD: 'D',
  KeyE: 'E',
  KeyF: 'F',
  KeyG: 'G',
  KeyH: 'H',
  KeyI: 'I',
  KeyJ: 'J',
  KeyK: 'K',
  KeyL: 'L',
  KeyM: 'M',
  KeyN: 'N',
  KeyO: 'O',
  KeyP: 'P',
  KeyQ: 'Q',
  KeyR: 'R',
  KeyS: 'S',
  KeyT: 'T',
  KeyU: 'U',
  KeyV: 'V',
  KeyW: 'W',
  KeyX: 'X',
  KeyY: 'Y',
  KeyZ: 'Z',
  Space: 'Space',
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  ControlLeft: 'Ctrl',
  ControlRight: 'Ctrl',
  AltLeft: 'Alt',
  AltRight: 'Alt',
  Escape: 'Esc',
  Enter: 'Enter',
  Tab: 'Tab',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Digit0: '0',
  Digit1: '1',
  Digit2: '2',
  Digit3: '3',
  Digit4: '4',
  Digit5: '5',
  Digit6: '6',
  Digit7: '7',
  Digit8: '8',
  Digit9: '9',
  F1: 'F1',
  F2: 'F2',
  F3: 'F3',
  F4: 'F4',
}

const GAMEPAD_BUTTON_LABELS: Record<number, string> = {
  0: 'A',
  1: 'B',
  2: 'X',
  3: 'Y',
  4: 'LB',
  5: 'RB',
  6: 'LT',
  7: 'RT',
  8: 'Back',
  9: 'Start',
  10: 'L3',
  11: 'R3',
  12: 'D-Pad ↑',
  13: 'D-Pad ↓',
  14: 'D-Pad ←',
  15: 'D-Pad →',
}

const GAMEPAD_AXIS_LABELS: Record<number, string> = {
  0: 'Left Stick',
  1: 'Left Stick',
  2: 'Right Stick',
  3: 'Right Stick',
}

/** Human-readable label for a keyboard key code (`KeyE` → `E`). */
export function keyLabel(code: string): string {
  return KEY_LABELS[code] ?? code.replace(/^(Key|Digit)/, '')
}

/** Human-readable label for a single binding. */
export function bindingLabel(binding: Binding): string {
  switch (binding.type) {
    case 'key':
      return keyLabel(binding.code)
    case 'gamepadButton':
      return GAMEPAD_BUTTON_LABELS[binding.index] ?? `Button ${binding.index}`
    case 'gamepadAxis':
      return GAMEPAD_AXIS_LABELS[binding.axis] ?? `Axis ${binding.axis}`
  }
}

/** The label the given device shows for an action. */
export function promptLabel(input: InputManager, action: string, device: PromptDevice): string {
  const bindings = input.getBindings(action)
  const binding =
    device === 'keyboard'
      ? bindings.find((candidate) => candidate.type === 'key')
      : bindings.find((candidate) => candidate.type === 'gamepadButton') ??
        bindings.find((candidate) => candidate.type === 'gamepadAxis')
  return binding ? bindingLabel(binding) : '—'
}

/** A styled key cap for the action, e.g. `<kbd class="prompt-key">E</kbd>`. */
export function promptKeyHtml(input: InputManager, action: string, device: PromptDevice): string {
  const label = promptLabel(input, action, device)
  return `<kbd class="prompt-key prompt-key--${device}">${escapeHtml(label)}</kbd>`
}

/**
 * Expands `{action}` tokens in a hint template using the current device:
 * `'Jump with {jump}'` → `'Jump with <kbd>Space</kbd>'`.
 */
export function renderPromptTemplate(input: InputManager, template: string, device: PromptDevice): string {
  return template.replace(/\{(\w+)\}/g, (_match, action: string) =>
    promptKeyHtml(input, action, device),
  )
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
