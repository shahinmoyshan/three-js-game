/**
 * Step 9.4 — Save / load game state with localStorage.
 *
 * Persists the player's last run position (level index, player coordinates,
 * checkpoint) plus the settings snapshot so a player who quits mid-level can
 * return later and continue where they left off.
 *
 * - Game state lives under the `lana-save-v1` key.
 * - Settings live under the `lana-settings-v1` key.
 * - Chapter progress lives under `lana-progress-v1`.
 * - Remapped controls live under `lana-bindings-v1`.
 * - All storage access is wrapped in try/catch so private-browsing modes or
 *   quota errors degrade to an empty save instead of crashing the game.
 */

import type { Binding } from '../core/input'

const SAVE_KEY = 'lana-save-v1'
const SETTINGS_KEY = 'lana-settings-v1'
const PROGRESS_KEY = 'lana-progress-v1'
const BINDINGS_KEY = 'lana-bindings-v1'

/** Step 9.3 — Render quality preset. */
export type QualityLevel = 'low' | 'medium' | 'high'

export interface GameSettings {
  masterVolume: number
  musicVolume: number
  sfxVolume: number
  muted: boolean
  subtitles: boolean
  quality: QualityLevel
  resolutionScale: number
}

export interface GameSave {
  version: number
  levelIndex: number
  levelValue: string
  playerX: number
  playerY: number
  /** Checkpoint position the player respawns at (null when never reached). */
  checkpointX: number | null
  checkpointY: number | null
  settings: GameSettings
  updatedAt: number
}

/** Step 9.5 — Chapter unlock state, kept across runs. */
export interface GameProgress {
  /** Highest chapter index the player may select. */
  unlockedLevel: number
  /** Whether the final chapter has been finished at least once. */
  completed: boolean
}

export const DEFAULT_SETTINGS: GameSettings = {
  masterVolume: 0.8,
  musicVolume: 0.6,
  sfxVolume: 0.9,
  muted: false,
  subtitles: false,
  quality: 'high',
  resolutionScale: 1,
}

export const DEFAULT_PROGRESS: GameProgress = {
  unlockedLevel: 0,
  completed: false,
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function clampResolutionScale(value: number): number {
  return Math.min(1, Math.max(0.5, value))
}

function isQualityLevel(value: unknown): value is QualityLevel {
  return value === 'low' || value === 'medium' || value === 'high'
}

/** Lenient settings parser: older saves without newer fields keep their values. */
function parseSettings(value: unknown): GameSettings {
  const fallback = { ...DEFAULT_SETTINGS }
  if (typeof value !== 'object' || value === null) return fallback
  const candidate = value as Partial<Record<keyof GameSettings, unknown>>
  return {
    masterVolume: typeof candidate.masterVolume === 'number' ? clamp01(candidate.masterVolume) : fallback.masterVolume,
    musicVolume: typeof candidate.musicVolume === 'number' ? clamp01(candidate.musicVolume) : fallback.musicVolume,
    sfxVolume: typeof candidate.sfxVolume === 'number' ? clamp01(candidate.sfxVolume) : fallback.sfxVolume,
    muted: typeof candidate.muted === 'boolean' ? candidate.muted : fallback.muted,
    subtitles: typeof candidate.subtitles === 'boolean' ? candidate.subtitles : fallback.subtitles,
    quality: isQualityLevel(candidate.quality) ? candidate.quality : fallback.quality,
    resolutionScale:
      typeof candidate.resolutionScale === 'number'
        ? clampResolutionScale(candidate.resolutionScale)
        : fallback.resolutionScale,
  }
}

function isGameSave(value: unknown): value is Partial<GameSave> {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<GameSave>
  return (
    typeof candidate.version === 'number' &&
    typeof candidate.levelIndex === 'number' &&
    typeof candidate.playerX === 'number' &&
    typeof candidate.playerY === 'number' &&
    typeof candidate.updatedAt === 'number'
  )
}

/** Loads the persisted settings, falling back to defaults when absent/invalid. */
export function loadSettings(): GameSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    return parseSettings(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

/** Persists the settings snapshot used by menus and the audio manager. */
export function saveSettings(settings: GameSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    // Storage unavailable (private mode / quota) — keep playing with defaults.
  }
}

/** Whether a saved run exists. */
export function hasSave(): boolean {
  return loadGame() !== null
}

/** Loads the persisted run state, or null when no save exists yet. */
export function loadGame(): GameSave | null {
  try {
    const raw = window.localStorage.getItem(SAVE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!isGameSave(parsed)) return null
    return {
      version: parsed.version!,
      levelIndex: parsed.levelIndex!,
      levelValue: typeof parsed.levelValue === 'string' ? parsed.levelValue : '',
      playerX: parsed.playerX!,
      playerY: parsed.playerY!,
      checkpointX: typeof parsed.checkpointX === 'number' ? parsed.checkpointX : null,
      checkpointY: typeof parsed.checkpointY === 'number' ? parsed.checkpointY : null,
      settings: parseSettings(parsed.settings),
      updatedAt: parsed.updatedAt!,
    }
  } catch {
    return null
  }
}

/** Persists the current run position and settings. */
export function saveGame(save: GameSave): void {
  try {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(save))
  } catch {
    // Storage unavailable — the run just won't persist.
  }
}

/** Clears the persisted run state (used when starting a brand-new game). */
export function clearGame(): void {
  try {
    window.localStorage.removeItem(SAVE_KEY)
  } catch {
    // Ignore storage failures; nothing to clean up when storage is gone.
  }
}

/** Loads chapter progress (unlocked chapters / finished game). */
export function loadProgress(): GameProgress {
  try {
    const raw = window.localStorage.getItem(PROGRESS_KEY)
    if (!raw) return { ...DEFAULT_PROGRESS }
    const parsed = JSON.parse(raw) as Partial<GameProgress>
    return {
      unlockedLevel: typeof parsed.unlockedLevel === 'number' ? Math.max(0, Math.floor(parsed.unlockedLevel)) : 0,
      completed: parsed.completed === true,
    }
  } catch {
    return { ...DEFAULT_PROGRESS }
  }
}

/** Persists chapter progress. */
export function saveProgress(progress: GameProgress): void {
  try {
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress))
  } catch {
    // Storage unavailable — progress stays in memory for this session.
  }
}

/** Loads remapped keyboard/gamepad bindings, or null when the player uses defaults. */
export function loadBindings(): Record<string, Binding[]> | null {
  try {
    const raw = window.localStorage.getItem(BINDINGS_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return null

    const result: Record<string, Binding[]> = {}
    for (const [action, bindings] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(bindings)) continue
      const valid = bindings.filter((binding): binding is Binding => {
        if (typeof binding !== 'object' || binding === null) return false
        const b = binding as Partial<Binding>
        if (b.type === 'key') return typeof b.code === 'string'
        if (b.type === 'gamepadButton') return typeof b.index === 'number'
        if (b.type === 'gamepadAxis') return typeof b.axis === 'number' && (b.direction === -1 || b.direction === 1)
        return false
      })
      if (valid.length > 0) result[action] = valid
    }
    return result
  } catch {
    return null
  }
}

/** Persists the complete binding map. */
export function saveBindings(bindings: Record<string, Binding[]>): void {
  try {
    window.localStorage.setItem(BINDINGS_KEY, JSON.stringify(bindings))
  } catch {
    // Storage unavailable — remapped controls last for this session only.
  }
}

/** Drops remapped controls so the next load uses the defaults. */
export function clearBindings(): void {
  try {
    window.localStorage.removeItem(BINDINGS_KEY)
  } catch {
    // Ignore storage failures.
  }
}
