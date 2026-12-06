import * as THREE from 'three'
import './styles.css'
import { GameLoop } from './core/loop'
import { Renderer } from './core/renderer'
import { AudioManager } from './core/audio'
import { InputManager } from './core/input'
import { CameraRig, FreeFlyCamera } from './core/camera'
import { ColliderDebugView } from './core/debug-draw'
import { Player } from './entities/player'
import { Companion } from './entities/companion'
import { Enemy, type EnemyWaypoint, type HidingSpot } from './entities/enemies'
import { selectLevel, STORY_LEVELS, type LevelLoadResult } from './levels/level-loader'
import { Trigger } from './systems/trigger-system'
import { CheckpointSystem } from './systems/checkpoint-system'
import { type StaticCollider } from './systems/physics'
import {
  type GameSettings,
  type QualityLevel,
  loadSettings,
  saveSettings,
  loadGame,
  saveGame,
  hasSave,
  clearGame,
  loadProgress,
  saveProgress,
  loadBindings,
  saveBindings,
} from './systems/save-load'
import { DebugPanel } from './ui/debug-panel'
import { MainMenu } from './ui/main-menu'
import { PauseMenu } from './ui/pause-menu'
import { SettingsMenu } from './ui/settings-menu'
import { ChapterSelect } from './ui/chapter-select'
import { EndScreen } from './ui/end-screen'
import { Hud } from './ui/hud'
import { ScreenTransition } from './ui/screen-transition'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { FilmPass } from 'three/examples/jsm/postprocessing/FilmPass.js'
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'

// --- Shared helpers -------------------------------------------------------

/** Base time of day per chapter (0 = night, 1 = day), drifting very slowly. */
const TIME_OF_DAY_BY_LEVEL = [0.72, 0.55, 0.18, 0.4, 0.82]

const QUALITY_PIXEL_RATIO: Record<QualityLevel, number> = { low: 1, medium: 1.5, high: 2 }

const NIGHT_SKY = new THREE.Color(0x0d1520)
const DAY_SKY = new THREE.Color(0x9fb8c9)
const NIGHT_SUN = new THREE.Color(0x22304a)
const DAY_SUN = new THREE.Color(0xfff0d8)

/** Tutorial hint text per trigger event, with `{action}` prompt tokens. */
const TRIGGER_HINTS: Record<string, string> = {
  'show-movement-hint': 'Move with {moveLeft} {moveRight}',
  'show-jump-hint': 'Jump with {jump}',
  'show-ledge-hint': 'Grab a ledge by jumping toward it',
  'show-interact-hint': 'Interact with {interact}',
  'companion-call-activated': 'Call your companion with {callCompanion}',
  'companion-go-activated': 'Your companion follows close behind',
  'companion-follow-start': 'Your companion follows close behind',
  'squeeze-activated': 'Your companion can squeeze through narrow gaps',
  'player-entered-hiding': 'Hiding breaks the enemy line of sight',
  'distraction-activated': 'Distract enemies with {callCompanion}',
  'chase-sequence-start': 'Chase! Keep moving with {moveLeft} {moveRight}',
  'level-completed': 'Level complete!',
  'companion-final-follow': 'Follow your companion to the exit',
}

function hintForTrigger(onEnter: string): string {
  return TRIGGER_HINTS[onEnter] ?? onEnter
}

function describePlayer(player: Player): string {
  const speed = Math.abs(player.velocity.x).toFixed(1)
  const state = player.isGrounded ? 'ground' : player.velocity.y > 0 ? 'rise' : 'fall'
  let label = state + ' ' + speed
  if (!player.isGrounded && player.coyoteRemaining > 0) label += ' · coyote ' + player.coyoteRemaining.toFixed(2)
  if (player.jumpBufferRemaining > 0) label += ' · buffer ' + player.jumpBufferRemaining.toFixed(2)
  return label
}

function addLighting(target: THREE.Scene): { sun: THREE.DirectionalLight; flickerLight: THREE.AmbientLight } {
  const hemisphere = new THREE.HemisphereLight(0xb8d4e3, 0x1a2529, 1.05)
  target.add(hemisphere)

  const sun = new THREE.DirectionalLight(0xfff0d8, 2.5)
  sun.position.set(8, 18, 14)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.camera.left = -28
  sun.shadow.camera.right = 28
  sun.shadow.camera.top = 18
  sun.shadow.camera.bottom = -12
  sun.shadow.camera.near = 1
  sun.shadow.camera.far = 70
  sun.shadow.bias = -0.0004
  sun.target.position.set(13, 1, 0)
  target.add(sun, sun.target)

  const flickerLight = new THREE.AmbientLight(0x101b20, 1.0)
  target.add(flickerLight)

  return { sun, flickerLight }
}

/** Step 7.9 — Shift the sun and sky/fog colors with the current time of day. */
function applyTimeOfDay(scene: THREE.Scene, sun: THREE.DirectionalLight, timeOfDay: number): void {
  const background = scene.background instanceof THREE.Color ? scene.background : null
  const fog = scene.fog instanceof THREE.Fog ? scene.fog : null
  const dayness = Math.pow(timeOfDay, 2.2)

  sun.intensity = 0.25 + 2.2 * dayness
  sun.color.copy(NIGHT_SUN).lerp(DAY_SUN, dayness)

  if (background) {
    background.copy(NIGHT_SKY).lerp(DAY_SKY, dayness)
    if (fog) fog.color.copy(background)
  }
}

/** Step 7.8 — Dust motes drifting in the foreground. */
function createDustParticles(): THREE.Group {
  const group = new THREE.Group()
  group.name = 'dust-particles'
  group.position.z = 2

  for (let i = 0; i < 50; i++) {
    const geometry = new THREE.PlaneGeometry(0.1 * Math.random(), 0.1 * Math.random())
    const material = new THREE.MeshBasicMaterial({
      color: 0x9b9b9b,
      transparent: true,
      opacity: 0.6 + Math.random() * 0.3,
    })
    const mote = new THREE.Mesh(geometry, material)
    mote.position.set(Math.random() * 60 - 30, Math.random() * 10 - 2, 0)
    mote.rotation.z = Math.random() * Math.PI * 2
    mote.userData.velocity = new THREE.Vector3(
      (Math.random() - 0.5) * 0.02,
      (Math.random() - 0.5) * 0.02,
      0,
    )
    group.add(mote)
  }

  return group
}

/** Step 7.8 — Fireflies bobbing in the background. */
function createFireflyParticles(): THREE.Group {
  const group = new THREE.Group()
  group.name = 'firefly-particles'
  group.position.z = -10

  for (let i = 0; i < 20; i++) {
    const geometry = new THREE.PlaneGeometry(0.05, 0.05)
    const material = new THREE.MeshBasicMaterial({
      color: 0xffd700,
      transparent: true,
      opacity: 0.8,
    })
    const firefly = new THREE.Mesh(geometry, material)
    firefly.position.set(
      Math.random() * 60 - 30,
      Math.random() * 10 - 2,
      -10 + Math.random() * 5,
    )
    firefly.userData = {
      baseY: firefly.position.y,
      amplitude: 0.3 + Math.random() * 0.5,
      speed: 0.5 + Math.random() * 0.5,
    }
    group.add(firefly)
  }

  return group
}

function setupCompanionGoals(companion: Companion, levelValue: string): void {
  switch (levelValue) {
    case 'level-02-companion':
      companion.setDestination(new THREE.Vector2(18, 0.05))
      break
    case 'level-04-combined':
    case 'level-05-finale':
      companion.setDestination(new THREE.Vector2(51, 0.05))
      break
    default:
      break
  }
}

function handleTriggers(playerPos: THREE.Vector2, levelTriggers: NonNullable<LevelLoadResult['triggers']>, triggerMap: Map<string, Trigger>): void {
  for (const triggerData of levelTriggers) {
    const trigger = triggerMap.get(triggerData.id)
    if (!trigger) continue

    const withinX = playerPos.x >= triggerData.position.x - triggerData.size.width / 2 && playerPos.x <= triggerData.position.x + triggerData.size.width / 2
    const withinY = playerPos.y >= triggerData.position.y - triggerData.size.height / 2 && playerPos.y <= triggerData.position.y + triggerData.size.height / 2

    if (withinX && withinY) trigger.activate()
    else trigger.deactivate()
  }
}

function disposeMaterial(material: THREE.Material | THREE.Material[]): void {
  if (Array.isArray(material)) {
    for (const entry of material) disposeMaterial(entry)
    return
  }
  for (const value of Object.values(material)) {
    if (value instanceof THREE.Texture) value.dispose()
  }
  if (material instanceof THREE.ShaderMaterial) {
    for (const uniform of Object.values(material.uniforms)) {
      const value = uniform?.value
      if (value instanceof THREE.Texture) {
        value.dispose()
      } else if (Array.isArray(value)) {
        for (const item of value) {
          if (item instanceof THREE.Texture) item.dispose()
        }
      }
    }
  }
  material.dispose()
}

function disposeObjectResources(root: THREE.Object3D): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (mesh.geometry) mesh.geometry.dispose()
    if (mesh.material) disposeMaterial(mesh.material)
    if (
      (object instanceof THREE.DirectionalLight ||
        object instanceof THREE.SpotLight ||
        object instanceof THREE.PointLight) &&
      object.shadow.map
    ) {
      object.shadow.map.dispose()
      object.shadow.map = null
    }
  })
}

function disposeScene(scene: THREE.Scene): void {
  disposeObjectResources(scene)
  scene.clear()
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

/** One loaded chapter's runtime: world, entities, camera, post-processing. */
interface LevelSession {
  index: number
  scene: THREE.Scene
  player: Player
  cameraRig: CameraRig
  composer: EffectComposer
  bloomPass: UnrealBloomPass
  smaaPass: SMAAPass
  pixelRatio: number
  freeFly: FreeFlyCamera
  checkpointSystem: CheckpointSystem
  colliders: ColliderDebugView
  enemies: Enemy[]
  update(delta: number): void
  render(delta: number): void
  dispose(): void
}

interface SessionOptions {
  playerPosition?: { x: number; y: number }
  checkpoint?: { x: number; y: number } | null
}

// --- Game ----------------------------------------------------------------

;(async () => {
  const loadingOverlay = document.getElementById('loading')
  const loadingStatus = document.getElementById('loading-status')
  const loadingFill = document.getElementById('loading-fill')

  try {
  const container = document.getElementById('app')
  if (!container) throw new Error('Missing #app element in index.html')

  const renderer = new Renderer({ container })
  const audioManager = new AudioManager()

  let settings: GameSettings = loadSettings()
  let progress = loadProgress()
  // A save implies the player reached that chapter, even if progress was lost.
  const bootSave = loadGame()
  if (bootSave) {
    progress.unlockedLevel = Math.max(progress.unlockedLevel, Math.min(bootSave.levelIndex, STORY_LEVELS.length - 1))
  }

  const input = new InputManager()
  const savedBindings = loadBindings()
  if (savedBindings) {
    for (const [action, bindings] of Object.entries(savedBindings)) input.setBindings(action, bindings)
  }

  const hud = new Hud({ input, subtitlesEnabled: () => settings.subtitles })
  const transition = new ScreenTransition()

  type Screen = 'boot' | 'menu' | 'playing' | 'paused' | 'chapters' | 'end'
  let screen: Screen = 'boot'
  let settingsOpen = false
  let settingsOrigin: 'main' | 'pause' = 'main'
  let session: LevelSession | null = null
  let currentLevelIndex = 0
  let transitioning = false

  function applyAudioSettings(next: GameSettings): void {
    audioManager.setMasterVolume(next.masterVolume)
    audioManager.setMusicVolume(next.musicVolume)
    audioManager.setSfxVolume(next.sfxVolume)
    audioManager.setMuted(next.muted)
  }

  /** Step 9.3 — Quality controls pixel ratio, shadows and the expensive passes. */
  function applyQuality(quality: QualityLevel): void {
    renderer.setMaxPixelRatio(QUALITY_PIXEL_RATIO[quality])
    const shadowsEnabled = quality !== 'low'
    renderer.webgl.shadowMap.enabled = shadowsEnabled
    if (shadowsEnabled) renderer.webgl.shadowMap.needsUpdate = true
    if (!session) return
    session.bloomPass.enabled = shadowsEnabled
    session.smaaPass.enabled = shadowsEnabled
    session.scene.traverse((object) => {
      if (object instanceof THREE.DirectionalLight) object.castShadow = shadowsEnabled
    })
  }

  applyAudioSettings(settings)
  applyQuality(settings.quality)
  renderer.setResolutionScale(settings.resolutionScale)

  function syncInput(): void {
    const active = screen === 'playing' && !settingsOpen && !transitioning
    input.setGameplayActive(active)
    hud.setVisible(active)
    // Menus keep focus on their buttons; gameplay wants the keyboard back.
    if (active) (document.activeElement as HTMLElement | null)?.blur()
  }

  function persistCurrentRun(): void {
    if (!session) return
    const checkpoint = session.checkpointSystem.getCheckpoint()
    saveGame({
      version: 1,
      levelIndex: currentLevelIndex,
      levelValue: STORY_LEVELS[currentLevelIndex].value,
      playerX: session.player.position.x,
      playerY: session.player.position.y,
      checkpointX: checkpoint.x,
      checkpointY: checkpoint.y,
      settings,
      updatedAt: Date.now(),
    })
    mainMenu.refresh()
  }

  // --- Loading overlay ----------------------------------------------------

  let loadingHideTimer: number | null = null

  function setLoadingProgress(value: number, status?: string): void {
    if (status && loadingStatus) loadingStatus.textContent = status
    if (loadingFill) loadingFill.style.width = `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`
  }

  function showLoading(status: string, value = 0): void {
    if (!loadingOverlay) return
    if (loadingHideTimer !== null) {
      window.clearTimeout(loadingHideTimer)
      loadingHideTimer = null
    }
    loadingOverlay.classList.remove('is-done')
    loadingOverlay.style.display = 'grid'
    setLoadingProgress(value, status)
  }

  function hideLoading(): void {
    if (!loadingOverlay) return
    loadingOverlay.classList.add('is-done')
    if (loadingHideTimer !== null) window.clearTimeout(loadingHideTimer)
    loadingHideTimer = window.setTimeout(() => {
      loadingOverlay.style.display = 'none'
      loadingHideTimer = null
    }, 400)
  }

  // --- Level lifecycle ----------------------------------------------------

  async function loadLevel(
    index: number,
    options: SessionOptions & { onProgress?: (value: number, status?: string) => void } = {},
  ): Promise<boolean> {
    const capped = Math.max(0, Math.min(index, STORY_LEVELS.length - 1))
    let loadResult: LevelLoadResult | null = null
    try {
      options.onProgress?.(0.08, `Loading ${STORY_LEVELS[capped].label}…`)
      loadResult = await selectLevel(STORY_LEVELS[capped].value)
      options.onProgress?.(0.62, 'Building world…')

      if (!loadResult.success) {
        console.error('[game] Failed to load level:', loadResult.error)
        return false
      }

      session?.dispose()
      session = null
      session = createSession(capped, loadResult, options)
      currentLevelIndex = capped
      applyQuality(settings.quality)
      options.onProgress?.(1, 'Ready')
      return true
    } catch (error) {
      if (loadResult && !session) {
        disposeObjectResources(loadResult.root)
        loadResult.root.clear()
      }
      console.error('[game] Error while loading level:', error)
      return false
    }
  }

  function createSession(index: number, loadResult: LevelLoadResult, options: SessionOptions): LevelSession {
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x101b20)
    scene.fog = new THREE.Fog(0x101b20, 24, 55)
    const { sun, flickerLight } = addLighting(scene)
    scene.add(loadResult.root)

    // Hiding spots come from level geometry named 'hiding…'.
    const hidingSpotData: HidingSpot[] = []
    loadResult.root.traverse((object) => {
      if (object instanceof THREE.Mesh && object.name.includes('hiding')) {
        const box = new THREE.Box3().setFromObject(object)
        hidingSpotData.push({ minX: box.min.x, minY: box.min.y, maxX: box.max.x, maxY: box.max.y })
      }
    })

    const colliderView = new ColliderDebugView()
    colliderView.setVisible(debugPanel.isCollidersChecked())
    scene.add(colliderView.root)
    loadResult.colliders.forEach((collider, i) => {
      colliderView.register('level-' + i, new THREE.Box3(
        new THREE.Vector3(collider.minX, collider.minY, -0.6),
        new THREE.Vector3(collider.maxX, collider.maxY, 0.6),
      ))
    })

    const player = new Player({
      spawn: loadResult.spawn,
      // Lethal falls are owned by the checkpoint system below so the fade and
      // checkpoint respawn are the single source of truth.
      deathY: -Infinity,
      tuning: { crouchHalfHeightFraction: 0.5, crouchSpeedThreshold: 0.5 },
      audio: audioManager,
    })
    scene.add(player.mesh)
    if (options.playerPosition) player.teleport(options.playerPosition.x, options.playerPosition.y)

    const enemies: Enemy[] = []
    for (const enemyData of loadResult.enemies || []) {
      const waypoints: EnemyWaypoint[] = enemyData.waypoints || [{ x: enemyData.spawn.x, y: enemyData.spawn.y }]
      const enemy = new Enemy({
        spawn: enemyData.spawn,
        tuning: { visionRange: enemyData.visionRange ?? 12, visionAngle: enemyData.visionAngle ?? 90 },
        waypoints,
        audio: audioManager,
      })
      scene.add(enemy.mesh)
      enemies.push(enemy)
    }

    const companion = new Companion({
      spawn: { x: loadResult.spawn.x - 3, y: loadResult.spawn.y },
      tuning: { followDistance: 3.0, followHeightOffset: 0.5 },
      audio: audioManager,
    })
    scene.add(companion.mesh)
    setupCompanionGoals(companion, STORY_LEVELS[index].value)

    // Triggers: area entry drives hints and the level exit.
    const triggers = new Map<string, Trigger>()
    for (const triggerData of loadResult.triggers || []) {
      const trigger = new Trigger(triggerData.id)
      triggers.set(triggerData.id, trigger)
      if (triggerData.onEnter) {
        trigger.onActivate(() => hud.setHint(hintForTrigger(triggerData.onEnter!)))
        trigger.onDeactivate(() => hud.setHint(null))
      }
    }
    triggers.get('exit-trigger')?.onActivate(() => onLevelComplete(index))
    triggers.get('chase-start-trigger')?.onActivate(() => console.info('[game] Chase sequence started!'))

    // Checkpoints / death respawn with a fade.
    const initialCheckpoint = options.checkpoint ?? {
      x: loadResult.spawn.x,
      y: loadResult.spawn.y + player.tuning.halfHeight,
    }
    const checkpointSystem = new CheckpointSystem(
      { deathY: loadResult.deathY, fadeDuration: 0.5, fadeColor: 0x000000 },
      new THREE.Vector2(initialCheckpoint.x, initialCheckpoint.y),
    )
    checkpointSystem.onRespawn(() => {
      const checkpoint = checkpointSystem.getCheckpoint()
      player.teleport(checkpoint.x, checkpoint.y)
      enemies.forEach((enemy) => enemy.resetState())
      companion.respawn()
      triggers.forEach((trigger) => trigger.deactivate())
      hud.setHint(null)
    })
    const fadeOverlay = checkpointSystem.getOverlay()
    if (fadeOverlay) scene.add(fadeOverlay)

    const cameraRig = new CameraRig()
    cameraRig.setBounds(loadResult.cameraBounds)
    cameraRig.snapTo(player.position.x, player.position.y, player.velocity.x)

    const initialSize = {
      width: Math.max(1, container!.clientWidth || window.innerWidth),
      height: Math.max(1, container!.clientHeight || window.innerHeight),
    }
    cameraRig.resize(initialSize)

    const dustParticles = createDustParticles()
    scene.add(dustParticles)
    const fireflyParticles = createFireflyParticles()
    scene.add(fireflyParticles)

    const freeFly = new FreeFlyCamera(cameraRig.camera, renderer.canvas, input)
    freeFly.onChange = (enabled) => debugPanel.setFreeFlyChecked(enabled)

    // --- Post-processing ---
    const composer = new EffectComposer(renderer.webgl)
    composer.addPass(new RenderPass(scene, cameraRig.camera))

    const bloomPass = new UnrealBloomPass(new THREE.Vector2(initialSize.width, initialSize.height), 0.6, 0.6, 0.7)
    composer.addPass(bloomPass)

    const smaaPass = new SMAAPass()
    composer.addPass(smaaPass)

    composer.addPass(new FilmPass(0.12, false))

    const colorCorrectionPass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uBrightness: { value: 0.0 },
        uContrast: { value: 1.2 },
        uSaturation: { value: 1.3 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float uBrightness;
        uniform float uContrast;
        uniform float uSaturation;
        varying vec2 vUv;
        void main() {
          vec4 texel = texture2D(tDiffuse, vUv);
          vec3 color = texel.rgb;
          float gray = dot(color, vec3(0.299, 0.587, 0.114));
          color = mix(vec3(gray), color, uSaturation);
          color = (color - gray) * uContrast + gray;
          color = color + vec3(uBrightness, uBrightness, uBrightness);
          gl_FragColor = vec4(color, texel.a);
        }
      `,
    })
    composer.addPass(colorCorrectionPass)

    const vignettePass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uOpacity: { value: 0.85 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          vec4 texel = texture2D(tDiffuse, vUv);
          float dist = length(vUv - 0.5) * 2.0;
          float intensity = pow(max(1.0 - dist, 0.0), 2.0);
          float vignette = mix(1.0 - uOpacity, 1.0, intensity);
          gl_FragColor = vec4(texel.rgb * vignette, texel.a);
        }
      `,
    })
    composer.addPass(vignettePass)

    composer.addPass(new OutputPass())

    // Size every pass (SMAA allocates its render targets in setSize).
    const initialPixelRatio = renderer.webgl.getPixelRatio()
    composer.setSize(initialSize.width, initialSize.height)

    // --- Interactable cue / prompt ---
    let interactableHelper: THREE.Box3Helper | null = null
    let highlightedCollider: StaticCollider | null = null
    let promptedCollider: StaticCollider | null = null

    function updateInteractablePrompt(): void {
      const collider = player.getNearInteractableCollider({ colliders: loadResult.colliders })

      if (collider !== highlightedCollider) {
        if (interactableHelper) {
          scene.remove(interactableHelper)
          interactableHelper.geometry.dispose()
          ;(interactableHelper.material as THREE.Material).dispose()
          interactableHelper = null
        }
        highlightedCollider = collider
        if (collider) {
          interactableHelper = new THREE.Box3Helper(
            new THREE.Box3(
              new THREE.Vector3(collider.minX, collider.minY, -0.6),
              new THREE.Vector3(collider.maxX, collider.maxY, 0.6),
            ),
            0x7dff8a,
          )
          interactableHelper.renderOrder = 998
          interactableHelper.frustumCulled = false
          scene.add(interactableHelper)
        }
      }

      if (collider !== promptedCollider) {
        promptedCollider = collider
        hud.setPrompt(collider ? '{interact} Interact' : null)
      }
    }

    // --- Per-frame simulation ---
    let flickerTimer = 0
    let timeOfDay = TIME_OF_DAY_BY_LEVEL[index] ?? 0.5
    applyTimeOfDay(scene, sun, timeOfDay)

    function update(delta: number): void {
      checkpointSystem.update(delta, player.position)

      flickerTimer += delta
      timeOfDay = (timeOfDay + delta / 600) % 1
      applyTimeOfDay(scene, sun, timeOfDay)
      flickerLight.intensity = 0.85 + Math.sin(flickerTimer * 3) * 0.3

      for (const mote of dustParticles.children) {
        const velocity = mote.userData.velocity as THREE.Vector3 | undefined
        if (!velocity) continue
        mote.position.x += velocity.x
        mote.position.y += velocity.y
        velocity.x += (Math.random() - 0.5) * 0.0001
        velocity.y += (Math.random() - 0.5) * 0.0001
      }
      for (const firefly of fireflyParticles.children) {
        const data = firefly.userData as { baseY: number; amplitude: number; speed: number }
        firefly.position.y = data.baseY + Math.sin(flickerTimer * data.speed) * data.amplitude
        firefly.rotation.z += 0.005
      }

      if (!freeFly.enabled) player.update(delta, { colliders: loadResult.colliders }, input)

      updateInteractablePrompt()

      const playerBox = colliderView.register('player', new THREE.Box3(), 0xffcf7a)
      playerBox.min.set(player.position.x - player.halfWidth, player.position.y - player.halfHeight, -0.4)
      playerBox.max.set(player.position.x + player.halfWidth, player.position.y + player.halfHeight, 0.4)

      companion.update(delta, input, player.position)
      for (const enemy of enemies) {
        enemy.update(delta, { colliders: loadResult.colliders }, player.position, hidingSpotData)
      }

      const caught = enemies.some((enemy) => enemy.getDetectionMeter() >= enemy.tuning.detectionThreshold)
      if (caught) {
        checkpointSystem.respawnPlayer()
        enemies.forEach((enemy) => enemy.resetState())
        hud.showCaption('[Caught! Returning to checkpoint]')
        audioManager.playPlayerCaught()
      }

      handleTriggers(player.position, loadResult.triggers || [], triggers)
      freeFly.update(delta)
    }

    function render(delta: number): void {
      if (screen === 'playing' && !freeFly.enabled) {
        cameraRig.follow(player.position.x, player.position.y, player.velocity.x, delta)
      }

      // Parallax: far layers track the camera less than near ones.
      const camX = cameraRig.camera.position.x
      const layerFactors: Array<[string, number]> = [
        ['backdrop', 0.15],
        ['midground-decor', 0.35],
        ['foreground-decor', 0.6],
      ]
      for (const [name, factor] of layerFactors) {
        const layerObject = loadResult.root.getObjectByName(name)
        if (layerObject) layerObject.position.x = camX * (1 - factor)
      }

      checkpointSystem.setOverlayPosition(cameraRig.camera.position.x, cameraRig.camera.position.y)
      composer.render(delta)

      const { calls, triangles } = renderer.webgl.info.render
      debugPanel.setStats({
        fps: loop.stats.fps,
        updatesPerSecond: loop.stats.updatesPerSecond,
        frameTimeMs: delta * 1000,
        drawCalls: calls,
        triangles,
        playerState: describePlayer(player),
        crouchState: player.isCrouching ? 'crouching' : 'standing',
        companionState: 'active',
        enemyStates: enemies.map((enemy) => enemy.animationStateValue).join(', '),
      })
    }

    function dispose(): void {
      freeFly.setEnabled(false)
      freeFly.dispose()
      colliderView.dispose()
      checkpointSystem.dispose()
      triggers.clear()
      interactableHelper = null
      highlightedCollider = null
      promptedCollider = null
      hud.setPrompt(null)
      hud.setHint(null)
      for (const pass of composer.passes) {
        const disposable = pass as { dispose?: () => void }
        disposable.dispose?.()
      }
      composer.passes.length = 0
      composer.dispose()
      disposeScene(scene)
    }

    return {
      index,
      scene,
      player,
      cameraRig,
      composer,
      bloomPass,
      smaaPass,
      pixelRatio: initialPixelRatio,
      freeFly,
      checkpointSystem,
      colliders: colliderView,
      enemies,
      update,
      render,
      dispose,
    }
  }

  // --- Game flow ----------------------------------------------------------

  function togglePause(): void {
    if (transitioning || settingsOpen) return
    if (screen === 'playing') {
      screen = 'paused'
      pauseMenu.show()
      syncInput()
    } else if (screen === 'paused') {
      screen = 'playing'
      pauseMenu.hide()
      syncInput()
    }
  }

  function openSettings(origin: 'main' | 'pause'): void {
    settingsOrigin = origin
    settingsOpen = true
    if (origin === 'main') mainMenu.hide()
    else pauseMenu.hide()
    settingsMenu.show(settings)
    syncInput()
  }

  function closeSettings(): void {
    if (!settingsOpen) return
    settingsOpen = false
    settingsMenu.hide()
    if (settingsOrigin === 'pause') {
      if (screen === 'paused') pauseMenu.show()
    } else if (screen === 'menu') {
      mainMenu.show()
    }
    hud.refresh()
    syncInput()
  }

  function quitToMenu(): void {
    persistCurrentRun()
    settingsOpen = false
    settingsMenu.hide()
    pauseMenu.hide()
    screen = 'menu'
    mainMenu.show()
    syncInput()
  }

  async function beginLevel(index: number, options: SessionOptions & { showCard?: boolean } = {}): Promise<void> {
    if (transitioning) return
    transitioning = true
    settingsOpen = false
    settingsMenu.hide()
    mainMenu.hide()
    pauseMenu.hide()
    chapterSelect.hide()
    endScreen.hide()
    hud.setHint(null)
    hud.setPrompt(null)
    syncInput()

    await transition.fadeOut()
    const loaded = await loadLevel(index, options)
    if (loaded) {
      if (options.showCard !== false) transition.showChapter(index, STORY_LEVELS[index].label)
      screen = 'playing'
    } else {
      screen = 'menu'
      mainMenu.show()
      mainMenu.setNotice(`Could not load ${STORY_LEVELS[index]?.label ?? 'chapter'}. Check console for details.`)
    }
    transitioning = false
    syncInput()
    await transition.fadeIn()
  }

  function onLevelComplete(index: number): void {
    if (transitioning) return

    progress = {
      unlockedLevel: Math.max(progress.unlockedLevel, Math.min(index + 1, STORY_LEVELS.length - 1)),
      completed: progress.completed || index >= STORY_LEVELS.length - 1,
    }
    saveProgress(progress)

    if (index >= STORY_LEVELS.length - 1) {
      void showEnding()
    } else {
      void beginLevel(index + 1, { showCard: true })
    }
  }

  async function showEnding(): Promise<void> {
    transitioning = true
    syncInput()
    await transition.fadeOut()
    clearGame()
    mainMenu.refresh()
    screen = 'end'
    endScreen.show()
    transitioning = false
    syncInput()
    await transition.fadeIn()
  }

  function startNewGame(): void {
    clearGame()
    mainMenu.refresh()
    void beginLevel(0, { showCard: true })
  }

  async function resumeGame(): Promise<void> {
    const saved = loadGame()
    if (!saved) {
      await beginLevel(0, { showCard: true })
      return
    }
    progress.unlockedLevel = Math.max(progress.unlockedLevel, Math.min(saved.levelIndex, STORY_LEVELS.length - 1))
    saveProgress(progress)
    await beginLevel(saved.levelIndex, {
      playerPosition: { x: saved.playerX, y: saved.playerY },
      checkpoint: saved.checkpointX !== null && saved.checkpointY !== null
        ? { x: saved.checkpointX, y: saved.checkpointY }
        : null,
      showCard: true,
    })
  }

  function openChapters(): void {
    if (screen !== 'menu') return
    mainMenu.hide()
    screen = 'chapters'
    chapterSelect.show()
    syncInput()
  }

  function closeChapters(): void {
    chapterSelect.hide()
    screen = 'menu'
    mainMenu.show()
    syncInput()
  }

  // --- UI instances -------------------------------------------------------

  const settingsMenu = new SettingsMenu({
    audio: audioManager,
    input,
    onChange: (next) => {
      settings = next
      saveSettings(next)
      applyAudioSettings(next)
      applyQuality(next.quality)
      renderer.setResolutionScale(next.resolutionScale)
    },
    onBindingsChange: (bindings) => {
      saveBindings(bindings)
      hud.refresh()
    },
    onClose: () => closeSettings(),
  })

  const mainMenu = new MainMenu({
    canContinue: () => hasSave(),
    onPlay: () => startNewGame(),
    onContinue: () => { void resumeGame() },
    onChapterSelect: () => openChapters(),
    onOpenSettings: () => openSettings('main'),
    onQuit: () => {
      window.close()
      window.setTimeout(() => {
        mainMenu.setNotice('This tab could not close itself — you can close it now. Thanks for playing!')
      }, 150)
    },
  })

  const pauseMenu = new PauseMenu({
    onResume: () => togglePause(),
    onOpenSettings: () => openSettings('pause'),
    onBackToMenu: () => quitToMenu(),
  })

  const chapterSelect = new ChapterSelect({
    levels: STORY_LEVELS,
    isUnlocked: (index) => index <= progress.unlockedLevel,
    isCompleted: (index) => progress.completed || index < progress.unlockedLevel,
    onSelect: (index) => {
      chapterSelect.hide()
      void beginLevel(index, { showCard: true })
    },
    onClose: () => closeChapters(),
  })

  const endScreen = new EndScreen({
    onPlayAgain: () => {
      endScreen.hide()
      void beginLevel(0, { showCard: true })
    },
    onBackToMenu: () => {
      endScreen.hide()
      screen = 'menu'
      mainMenu.show()
      syncInput()
    },
  })

  const debugPanel = new DebugPanel({
    onToggleColliders: (visible) => session?.colliders.setVisible(visible),
    onToggleFreeFly: (enabled) => session?.freeFly.setEnabled(enabled),
  })
  debugPanel.hide()

  // Collider visibility is simpler through the session's debug view; keep the
  // panel toggle wired to the live session.
  debugPanel.setFreeFlyChecked(false)

  // --- Loop and global listeners -----------------------------------------

  let pauseHeld = false

  const loop = new GameLoop({
    onFrame: () => {
      // Poll Start/Back before updating: the same press that pauses must not
      // immediately resume in the same frame.
      const wasPaused = screen === 'paused'
      const pausePressed = input.pollMenuAction('pauseToggle')
      input.update()
      if (pausePressed && !pauseHeld && !settingsOpen && wasPaused) togglePause()
      pauseHeld = pausePressed
    },
    onFixedUpdate: (delta) => {
      if (screen === 'playing' && !settingsOpen) session?.update(delta)
    },
    onRender: (_alpha, frameDelta) => {
      hud.setDevice(input.lastInputSource === 'gamepad' ? 'gamepad' : 'keyboard')
      session?.render(frameDelta)
    },
  })

  renderer.onResize((size) => {
    if (!session) return
    session.cameraRig.resize(size)
    const pixelRatio = renderer.webgl.getPixelRatio()
    if (pixelRatio !== session.pixelRatio) {
      session.pixelRatio = pixelRatio
      session.composer.setPixelRatio(pixelRatio)
    }
    session.composer.setSize(size.width, size.height)
  })

  input.onAction((event) => {
    debugPanel.setLastInput(event.phase + ' · ' + event.action + ' · ' + event.source)
    if (event.phase !== 'pressed') return
    if (import.meta.env.DEV) console.info('[input] ' + event.action + ' (' + event.source + ')')

    if (event.action === 'toggleDebug') {
      debugPanel.toggle()
    } else if (event.action === 'toggleFreeFly') {
      session?.freeFly.setEnabled(!session.freeFly.enabled)
    } else if (event.action === 'pauseToggle') {
      togglePause()
    } else if (event.action === 'distractEnemies') {
      session?.enemies.forEach((enemy) => enemy.distract())
    } else if (event.action === 'callCompanion') {
      hud.showCaption('[Companion responds]')
    }
  })

  // Pause-menu Escape / chapter-select Escape (gameplay Escape is handled by input).
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    if (settingsOpen) {
      closeSettings()
      event.preventDefault()
      return
    }
    if (screen === 'paused') {
      togglePause()
      event.preventDefault()
    } else if (screen === 'chapters') {
      closeChapters()
      event.preventDefault()
    }
  })

  // Keep the run safe when the player closes the tab or switches away.
  const autosave = (): void => {
    if (!transitioning && (screen === 'playing' || screen === 'paused')) persistCurrentRun()
  }
  window.addEventListener('beforeunload', autosave)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) autosave()
  })
  window.setInterval(autosave, 10000)

  // --- Boot ---------------------------------------------------------------

  syncInput()
  showLoading('Preparing the world…', 0.05)
  await nextFrame()
  setLoadingProgress(0.35, 'Loading the first chapter…')
  await nextFrame()

  let initialLoaded = false
  try {
    initialLoaded = await loadLevel(0)
  } catch (error) {
    console.error('[game] Failed to load initial chapter:', error)
    initialLoaded = false
  }

  if (initialLoaded) {
    setLoadingProgress(1, 'Ready')
    await nextFrame()
  }

  hideLoading()
  screen = 'menu'
  mainMenu.show()
  if (!initialLoaded) {
    mainMenu.setNotice('Could not load the first chapter. Check console for details.')
  }
  syncInput()
  loop.start()
  } catch (error) {
    console.error('[game] Boot failed:', error)
    if (loadingOverlay) {
      loadingOverlay.classList.remove('is-done')
      loadingOverlay.style.display = 'grid'
    }
    if (loadingStatus) {
      const detail = error instanceof Error ? error.message : String(error)
      loadingStatus.textContent = `Unable to start game: ${detail}`
    }
  }
})()
