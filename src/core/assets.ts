import { SRGBColorSpace, TextureLoader, type Texture } from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'

export interface AssetManifest {
  /** Logical name -> URL. Kept separate from gameplay data so assets can move. */
  models?: Readonly<Record<string, string>>
  textures?: Readonly<Record<string, string>>
  audio?: Readonly<Record<string, string>>
}

export interface LoadedAssets {
  models: Map<string, GLTF>
  textures: Map<string, Texture>
  audio: Map<string, AudioBuffer>
}

export interface AssetProgress {
  /** Assets fully loaded. */
  completed: number
  total: number
  /** 0..1, includes partial progress reported by the network loaders. */
  ratio: number
  label: string
}

export interface LoadAssetsOptions {
  onProgress?: (progress: AssetProgress) => void
}

/**
 * Loads a manifest of models, textures, and audio in parallel and reports
 * weighted progress. A failed asset rejects the whole batch so broken content
 * is noticed early; the caller decides whether to use a fallback.
 */
export async function loadAssets(
  manifest: AssetManifest,
  options: LoadAssetsOptions = {},
): Promise<LoadedAssets> {
  const modelEntries = Object.entries(manifest.models ?? {})
  const textureEntries = Object.entries(manifest.textures ?? {})
  const audioEntries = Object.entries(manifest.audio ?? {})
  const total = modelEntries.length + textureEntries.length + audioEntries.length

  const tracker = new ProgressTracker(total, options.onProgress)

  const models = new Map<string, GLTF>()
  const textures = new Map<string, Texture>()
  const audio = new Map<string, AudioBuffer>()

  await Promise.all([
    ...modelEntries.map(async ([key, url]) => {
      const model = await loadModel(url, (fraction) => tracker.report(key, url, fraction))
      models.set(key, model)
      tracker.complete(key, url)
    }),

    ...textureEntries.map(async ([key, url]) => {
      const texture = await loadTexture(url, (fraction) => tracker.report(key, url, fraction))
      textures.set(key, texture)
      tracker.complete(key, url)
    }),

    ...audioEntries.map(async ([key, url]) => {
      const buffer = await loadAudio(url)
      audio.set(key, buffer)
      tracker.complete(key, url)
    }),
  ])

  return { models, textures, audio }
}

function loadModel(url: string, onProgress: (fraction: number) => void): Promise<GLTF> {
  return new GLTFLoader()
    .loadAsync(url, (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(event.loaded / event.total)
      }
    })
    .catch((error: unknown) => {
      throw new Error(`Failed to load model "${url}".`, { cause: error })
    })
}

function loadTexture(url: string, onProgress: (fraction: number) => void): Promise<Texture> {
  return new TextureLoader()
    .loadAsync(url, (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(event.loaded / event.total)
      }
    })
    .then((texture) => {
      // Color maps are authored in sRGB; renderer output is linearized.
      texture.colorSpace = SRGBColorSpace
      return texture
    })
    .catch((error: unknown) => {
      throw new Error(`Failed to load texture "${url}".`, { cause: error })
    })
}

async function loadAudio(url: string): Promise<AudioBuffer> {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Failed to load audio "${url}" (HTTP ${response.status}).`)
  }

  const data = await response.arrayBuffer()
  return getDecodeContext().decodeAudioData(data)
}

let decodeContext: OfflineAudioContext | null = null

/**
 * Audio is decoded with an OfflineAudioContext so the asset loader does not
 * trip the autoplay policy before the player interacts with the page. The
 * playback AudioContext belongs to the audio system added in a later step.
 */
function getDecodeContext(): OfflineAudioContext {
  decodeContext ??= new OfflineAudioContext(1, 1, 44100)
  return decodeContext
}

class ProgressTracker {
  private completed = 0
  private readonly partial = new Map<string, number>()

  constructor(
    private readonly total: number,
    private readonly onProgress?: (progress: AssetProgress) => void,
  ) {
    this.emit('Preparing assets…')
  }

  report(key: string, url: string, fraction: number): void {
    this.partial.set(key, clamp01(fraction))
    this.emit(url)
  }

  complete(key: string, url: string): void {
    this.partial.delete(key)
    this.completed += 1
    this.emit(url)
  }

  private emit(label: string): void {
    if (!this.onProgress) return

    let partialTotal = 0
    for (const value of this.partial.values()) partialTotal += value

    const ratio = this.total === 0 ? 1 : clamp01((this.completed + partialTotal) / this.total)
    const name = label.split('/').pop() ?? label
    this.onProgress({
      completed: this.completed,
      total: this.total,
      ratio,
      label: this.total === 0 ? 'No assets to load' : `Loading ${name} (${this.completed}/${this.total})`,
    })
  }
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}
