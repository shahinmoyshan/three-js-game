/**
 * Step 8.1 — Audio manager: ambient loops, music layers, one-shot SFX, volume groups.
 *
 * Owns the WebAudio AudioContext lifecycle (created lazily on the first user
 * gesture so browsers do not block autoplay), routes all playback through
 * master / music / sfx gain groups, and plays one-shot SFX plus looping
 * ambience and music layers from buffers registered by the asset loader.
 *
 * Playback is intentionally forgiving: while no buffers are registered (the
 * grey-box phase has placeholder audio only) every method degrades to a no-op
 * instead of throwing, so gameplay code can call them freely.
 */

export interface AudioManagerOptions {
  /** Loaded audio buffers keyed by logical asset id (asset loader manifest keys). */
  buffers?: ReadonlyMap<string, AudioBuffer>
  /** Master volume multiplier, 0..1. Defaults to 0.8. */
  masterVolume?: number
  /** Music volume multiplier, 0..1. Defaults to 0.6. */
  musicVolume?: number
  /** SFX volume multiplier, 0..1. Defaults to 0.9. */
  sfxVolume?: number
}

export interface SfxOptions {
  /** Playback volume multiplier, 0..1. Defaults to 1. */
  volume?: number
  /** Delay the start in seconds (retimed cues, delayed stingers). */
  delay?: number
  /** Fade out over this many seconds near the end of the clip. */
  fadeOut?: number
}

export interface AmbientOptions {
  loop?: boolean
  /** Playback volume multiplier, 0..1. Defaults to 1. */
  volume?: number
}

export interface MusicLayerOptions {
  /** Layer volume multiplier, 0..1. Defaults to 1. */
  gain?: number
}

interface MusicLayer {
  source: AudioBufferSourceNode
  gain: GainNode
}

const DEFAULT_MASTER_VOLUME = 0.8
const DEFAULT_MUSIC_VOLUME = 0.6
const DEFAULT_SFX_VOLUME = 0.9

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

/** Logical one-shot SFX ids used by gameplay code. */
export const SFX_IDS = {
  jump: 'sfx-jump',
  land: 'sfx-land',
  footstep: 'sfx-footstep',
  interact: 'sfx-interact',
  companionCall: 'sfx-companion-call',
  enemyAlert: 'sfx-enemy-alert',
  enemyChase: 'sfx-enemy-chase',
  playerCaught: 'sfx-player-caught',
} as const

export type SfxId = (typeof SFX_IDS)[keyof typeof SFX_IDS]

/**
 * Step 8.1 — Owns audio playback for the game: one-shot SFX, ambient loops, and
 * layered music, all mixed through master / music / sfx gain groups.
 */
export class AudioManager {
  private context: AudioContext | null = null
  private masterGain: GainNode | null = null
  private musicGain: GainNode | null = null
  private sfxGain: GainNode | null = null
  private readonly buffers: ReadonlyMap<string, AudioBuffer>

  private readonly musicLayers = new Map<string, MusicLayer>()
  private readonly ambients = new Map<string, AudioBufferSourceNode>()

  private masterVolume: number = DEFAULT_MASTER_VOLUME
  private musicVolume: number = DEFAULT_MUSIC_VOLUME
  private sfxVolume: number = DEFAULT_SFX_VOLUME
  private muted = false

  private readonly handleUnlock = (): void => {
    this.unlock()
  }

  private readonly handleContextStateChange = (): void => {
    const context = this.context
    if (context && context.state === 'suspended') {
      void context.resume().catch(() => {})
    }
  }

  constructor({
    buffers,
    masterVolume = DEFAULT_MASTER_VOLUME,
    musicVolume = DEFAULT_MUSIC_VOLUME,
    sfxVolume = DEFAULT_SFX_VOLUME,
  }: AudioManagerOptions = {}) {
    this.buffers = buffers ?? new Map<string, AudioBuffer>()
    this.masterVolume = masterVolume
    this.musicVolume = musicVolume
    this.sfxVolume = sfxVolume

    // Browsers require a user gesture before an AudioContext can start.
    window.addEventListener('pointerdown', this.handleUnlock)
    window.addEventListener('keydown', this.handleUnlock)
  }

  get isReady(): boolean {
    return this.context !== null && this.context.state === 'running'
  }

  getMasterVolume(): number {
    return this.muted ? 0 : this.masterVolume
  }

  /** Stored master volume, ignoring mute (used by the settings sliders). */
  getMasterVolumeSetting(): number {
    return this.masterVolume
  }

  getMusicVolume(): number {
    return this.musicVolume
  }

  getSfxVolume(): number {
    return this.sfxVolume
  }

  get isMuted(): boolean {
    return this.muted
  }

  /** Master volume, 0..1. Muting is tracked separately so volume survives unmuting. */
  setMasterVolume(volume: number): void {
    this.masterVolume = clamp01(volume)
    if (this.masterGain && this.context) {
      this.masterGain.gain.setTargetAtTime(this.getMasterVolume(), this.context.currentTime, 0.02)
    }
  }

  setMusicVolume(volume: number): void {
    this.musicVolume = clamp01(volume)
    if (this.musicGain && this.context) {
      this.musicGain.gain.setTargetAtTime(this.musicVolume, this.context.currentTime, 0.02)
    }
  }

  setSfxVolume(volume: number): void {
    this.sfxVolume = clamp01(volume)
    if (this.sfxGain && this.context) {
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, this.context.currentTime, 0.02)
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    if (this.masterGain && this.context) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.masterVolume, this.context.currentTime, 0.02)
    }
  }

  /** Starts a one-shot SFX from a registered buffer. Returns the source node (or null when not ready). */
  playSfx(id: string, options: SfxOptions = {}): AudioBufferSourceNode | null {
    const context = this.context
    const buffer = this.buffers.get(id)
    if (!context || context.state !== 'running' || !buffer) return null

    const startTime = context.currentTime + Math.max(0, options.delay ?? 0)
    const source = context.createBufferSource()
    source.buffer = buffer
    const sourceGain = context.createGain()
    sourceGain.gain.value = Math.min(Math.max(options.volume ?? 1, 0), 1)
    source.connect(sourceGain)
    sourceGain.connect(this.sfxGain as GainNode)
    source.start(startTime)

    if (options.fadeOut && options.fadeOut > 0) {
      const stopTime = startTime + Math.max(buffer.duration, 0.05)
      const fadeStart = Math.max(startTime, stopTime - options.fadeOut)
      source.stop(stopTime)
      sourceGain.gain.setValueAtTime(sourceGain.gain.value, fadeStart)
      sourceGain.gain.linearRampToValueAtTime(0, stopTime)
    }

    return source
  }

  // ---- Step 8.2 — Typed one-shot SFX helpers --------------------------------

  /** Jump thump, with optional retime / fade. */
  playJump(options: SfxOptions = {}): AudioBufferSourceNode | null {
    return this.playSfx(SFX_IDS.jump, options)
  }

  /** Landing thud. */
  playLand(options: SfxOptions = {}): AudioBufferSourceNode | null {
    return this.playSfx(SFX_IDS.land, options)
  }

  /**
   * Footstep on a named surface. Buffer ids are namespaced by surface
   * (e.g. "footstep-stone"), falling back to the bare footstep id.
   */
  playFootstep(surface: string, options: SfxOptions = {}): AudioBufferSourceNode | null {
    const surfaceId = `footstep-${surface}`
    const id = this.buffers.has(surfaceId) ? surfaceId : SFX_IDS.footstep
    return this.playSfx(id, options)
  }

  /** Interaction confirm / pickup / switch. */
  playInteract(options: SfxOptions = {}): AudioBufferSourceNode | null {
    return this.playSfx(SFX_IDS.interact, options)
  }

  /** Companion call / response. */
  playCompanionCall(options: SfxOptions = {}): AudioBufferSourceNode | null {
    return this.playSfx(SFX_IDS.companionCall, options)
  }

  /** Enemy lost-interest / suspicious alert. */
  playEnemyAlert(options: SfxOptions = {}): AudioBufferSourceNode | null {
    return this.playSfx(SFX_IDS.enemyAlert, options)
  }

  /** Enemy chase sting. */
  playEnemyChase(options: SfxOptions = {}): AudioBufferSourceNode | null {
    return this.playSfx(SFX_IDS.enemyChase, options)
  }

  /** Player caught sting. */
  playPlayerCaught(options: SfxOptions = {}): AudioBufferSourceNode | null {
    return this.playSfx(SFX_IDS.playerCaught, options)
  }

  /** Starts a looping ambience bed for the given logical id (e.g. "ambient-cave"). */
  startAmbient(id: string, options: AmbientOptions = {}): AudioBufferSourceNode | null {
    const context = this.context
    const buffer = this.buffers.get(id)
    if (!context || context.state !== 'running' || !buffer) return null

    this.stopAmbient(id)

    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = options.loop ?? true
    const gain = context.createGain()
    gain.gain.value = options.volume ?? 1
    source.connect(gain)
    gain.connect(this.musicGain as GainNode)
    source.start()
    this.ambients.set(id, source)
    return source
  }

  /** Stops a looping ambience bed started with the same id. */
  stopAmbient(id: string): void {
    const source = this.ambients.get(id)
    if (!source) return
    this.ambients.delete(id)
    try {
      source.stop()
    } catch {
      // Source already ended; nothing to clean up.
    }
  }

  /** Starts a music layer from a buffer, layered on top of the current music bed. */
  startMusicLayer(id: string, buffer: AudioBuffer, options: MusicLayerOptions = {}): void {
    const context = this.context
    if (!context || context.state !== 'running') return

    this.stopMusicLayer(id)

    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = true
    const gain = context.createGain()
    gain.gain.value = options.gain ?? 1
    source.connect(gain)
    gain.connect(this.musicGain as GainNode)
    source.start()
    this.musicLayers.set(id, { source, gain })
  }

  /** Stops a single music layer. */
  stopMusicLayer(id: string): void {
    const layer = this.musicLayers.get(id)
    if (!layer) return
    this.musicLayers.delete(id)
    try {
      layer.source.stop()
    } catch {
      // Source already ended; nothing to clean up.
    }
  }

  /** Sets the volume of a running (or stopped) music layer. */
  setMusicLayerGain(id: string, gain: number): void {
    const layer = this.musicLayers.get(id)
    if (!layer) return
    layer.gain.gain.value = Math.min(Math.max(gain, 0), 1)
  }

  /** Stops every music layer. */
  stopAllMusic(): void {
    for (const id of [...this.musicLayers.keys()]) {
      this.stopMusicLayer(id)
    }
  }

  /** Stops every music layer and ambience bed. */
  stopAll(): void {
    this.stopAllMusic()
    for (const id of [...this.ambients.keys()]) {
      this.stopAmbient(id)
    }
  }

  /** Releases listeners and the AudioContext. Call on shutdown / scene teardown. */
  dispose(): void {
    this.stopAll()
    window.removeEventListener('pointerdown', this.handleUnlock)
    window.removeEventListener('keydown', this.handleUnlock)
    const context = this.context
    if (context) {
      context.removeEventListener('statechange', this.handleContextStateChange)
      void context.close().catch(() => {})
    }
    this.context = null
    this.masterGain = null
    this.musicGain = null
    this.sfxGain = null
  }

  /** Creates the AudioContext on first use and resumes it after a user gesture. */
  private getContext(): AudioContext | null {
    if (this.context) return this.context

    const AudioContextCtor: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioContextCtor) return null

    const context = new AudioContextCtor()
    const master = context.createGain()
    master.gain.value = this.getMasterVolume()
    const music = context.createGain()
    music.gain.value = this.musicVolume
    const sfx = context.createGain()
    sfx.gain.value = this.sfxVolume

    master.connect(context.destination)
    music.connect(master)
    sfx.connect(master)

    this.context = context
    this.masterGain = master
    this.musicGain = music
    this.sfxGain = sfx
    context.addEventListener('statechange', this.handleContextStateChange)
    return context
  }

  /** Must be called from a user gesture (pointer / key) before playback can start. */
  private unlock(): void {
    const context = this.context ?? this.getContext()
    if (!context) return
    if (context.state === 'running') return
    void context.resume().catch(() => {})
  }
}
