import * as THREE from 'three'
import './styles.css'
import { GameLoop } from './core/loop'
import { Renderer } from './core/renderer'
import { AudioManager } from './core/audio'
import { Player } from './entities/player'
import { Companion } from './entities/companion'
import { Enemy, type EnemyWaypoint, type HidingSpot } from './entities/enemies'
import { DebugPanel } from './ui/debug-panel'
import { InputManager } from './core/input'
import { CameraRig, FreeFlyCamera } from './core/camera'
import { ColliderDebugView } from './core/debug-draw'
import { selectLevel, type LevelLoadResult, DEFAULT_LEVELS, getCurrentLevelIndex } from './levels/level-loader'
import { Trigger } from './systems/trigger-system'
import { CheckpointSystem } from './systems/checkpoint-system'
import { type StaticCollider } from './systems/physics'

// --- Game functions ---

// Time-of-day state (0.0 = night, 1.0 = day), animated per level
let timeOfDay = 0.0

// Flicker timer for ambient light
let flickerTimer = 0.0

// Interactable highlight (Step 7.10) — Box3Helper shown while the player is near one
let interactableHelper: THREE.Box3Helper | null = null
let highlightedCollider: StaticCollider | null = null

/** Step 7.10 — Show/hide the visual interactable cue for the collider the player is near. */
function updateInteractableHighlight(scene: THREE.Scene, colliders: readonly StaticCollider[], player: Player): void {
  const collider = player.getNearInteractableCollider({ colliders })
  if (collider === highlightedCollider) return

  if (interactableHelper) {
    scene.remove(interactableHelper)
    interactableHelper.dispose()
    interactableHelper = null
  }
  highlightedCollider = collider

  if (!collider) return

  const helper = new THREE.Box3Helper(
    new THREE.Box3(
      new THREE.Vector3(collider.minX, collider.minY, -0.6),
      new THREE.Vector3(collider.maxX, collider.maxY, 0.6),
    ),
    0x7dff8a,
  )
  helper.renderOrder = 998
  helper.frustumCulled = false
  scene.add(helper)
  interactableHelper = helper
}

function describePlayer(player: Player) {
  const speed = Math.abs(player.velocity.x).toFixed(1)
  const state = player.isGrounded ? 'ground' : player.velocity.y > 0 ? 'rise' : 'fall'
  let label = state + ' ' + speed
  if (!player.isGrounded && player.coyoteRemaining > 0) { label += ' · coyote ' + player.coyoteRemaining.toFixed(2) }
  if (player.jumpBufferRemaining > 0) { label += ' · buffer ' + player.jumpBufferRemaining.toFixed(2) }
  return label
}

function addLighting(target: THREE.Scene): void {
  const hemisphere = new THREE.HemisphereLight(0xb8d4e3, 0x1a2529, 1.05)
  target.add(hemisphere)

  // Main sun directional light
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.5)
  sun.position.set(8, 18, 14); sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.camera.left = -28; sun.shadow.camera.right = 28
  sun.shadow.camera.top = 18; sun.shadow.camera.bottom = -12; sun.shadow.camera.near = 1; sun.shadow.camera.far = 70
  sun.shadow.bias = -0.0004; sun.target.position.set(13, 1, 0)
  target.add(sun, sun.target)

  // Ambient light for night-time ambience
  const flickerLight = new THREE.AmbientLight(0x101b20, 1.0)
  target.add(flickerLight)

  // Store references for animated lighting / time-of-day updates
  const scene = target as THREE.Scene
  scene.userData.flickerLight = flickerLight
  scene.userData.sun = sun
  scene.userData.background = scene.background
  scene.userData.fog = scene.fog
}

/** Step 7.9 — Shift the sun and sky/fog colors with the current time of day. */
function applyTimeOfDay(scene: THREE.Scene, timeOfDay: number): void {
  const sun = scene.userData.sun as THREE.DirectionalLight
  const background = scene.userData.background as THREE.Color
  const fog = scene.userData.fog as THREE.Fog

  const dayness = Math.pow(timeOfDay, 2.2)

  // Sun: dim at night, warm at day
  sun.intensity = 0.25 + 2.2 * dayness
  sun.color = new THREE.Color(0x22304a).lerp(new THREE.Color(0xfff0d8), dayness)

  // Sky and fog follow the time of day
  const nightSky = new THREE.Color(0x0d1520)
  const daySky = new THREE.Color(0x9fb8c9)
  background.copy(nightSky).lerp(daySky, dayness)
  fog.color.copy(background)
}

/** Step 7.8 — Create a dust particle system. */
function createDustParticles(): THREE.Group {
  const group = new THREE.Group()
  group.name = 'dust-particles'
  group.position.z = 2 // FOREGROUND layer

  // Create dust motes as small planes
  const moteCount = 50
  for (let i = 0; i < moteCount; i++) {
    const geometry = new THREE.PlaneGeometry(0.1 * Math.random(), 0.1 * Math.random())
    const material = new THREE.MeshBasicMaterial({
      color: 0x9b9b9b,
      transparent: true,
      opacity: 0.6 + Math.random() * 0.3,
    })
    const mote = new THREE.Mesh(geometry, material)
    // Random position across the level width and some height range
    mote.position.set(
      Math.random() * 60 - 30,
      Math.random() * 10 - 2,
      0
    )
    // Random rotation
    mote.rotation.z = Math.random() * Math.PI * 2
    // Store velocity for animation
    mote.userData.velocity = new THREE.Vector3(
      (Math.random() - 0.5) * 0.02,
      (Math.random() - 0.5) * 0.02,
      0
    )
    group.add(mote)
  }

  return group
}

/** Step 7.8 — Create firefly particle system. */
function createFireflyParticles(): THREE.Group {
  // Fireflies are only visible in foreground/background at night
  // For now, create a small number if the level has night-time feel
  const group = new THREE.Group()
  group.name = 'firefly-particles'
  group.position.z = -10 // BACKGROUND layer

  const count = 20
  for (let i = 0; i < count; i++) {
    const geometry = new THREE.PlaneGeometry(0.05, 0.05)
    const material = new THREE.MeshBasicMaterial({
      color: 0xffd700,
      transparent: true,
      opacity: 0.8,
    })
    const firefly = new THREE.Mesh(geometry, material)
    // Start somewhere in the level area
    firefly.position.set(
      Math.random() * 60 - 30,
      Math.random() * 10 - 2,
      -10 + Math.random() * 5
    )
    // Fireflies bob up and down and move slowly
    firefly.userData = {
      baseY: firefly.position.y,
      amplitude: 0.3 + Math.random() * 0.5,
      speed: 0.5 + Math.random() * 0.5,
      rotation: Math.random() * Math.PI * 2,
    }
    group.add(firefly)
  }

  return group
}

function setupCompanionGoals(companion: Companion, levelValue: string): void {
  switch (levelValue) {
    case 'level-02-companion':
      // Companion go to platform
      companion.setDestination(new THREE.Vector2(18, 0.05))
      break
    case 'level-04-combined':
    case 'level-05-finale':
      // Companion follow to exit
      companion.setDestination(new THREE.Vector2(51, 0.05))
      break
    default:
      // No specific goal for other levels
      break
  }
}

function showHint(text: string): void {
  const hintContainer = document.getElementById('hint-container')
  if (hintContainer) {
    hintContainer.textContent = text
    hintContainer.style.display = 'block'
  }
}

function hideHint(): void {
  const hintContainer = document.getElementById('hint-container')
  if (hintContainer) {
    hintContainer.style.display = 'none'
  }
}

// Handle trigger activation
function handleTriggers(playerPos: THREE.Vector2, levelTriggers: any[], triggerMap: Map<string, Trigger>): void {
  for (const triggerData of levelTriggers) {
    const trigger = triggerMap.get(triggerData.id)
    if (!trigger) continue

    const { x: px, y: py } = playerPos
    const { x: tx, y: ty } = triggerData.position
    const { width: tw, height: th } = triggerData.size

    // Simple AABB check for trigger area
    const withinX = px >= tx - tw / 2 && px <= tx + tw / 2
    const withinY = py >= ty - th / 2 && py <= ty + th / 2

    if (withinX && withinY) {
      // Player is inside trigger area - activate
      trigger.activate()
    } else {
      // Player is outside - deactivate
      trigger.deactivate()
    }
  }
}

// Level completion setup
function setupLevelCompletion(
  triggers: Map<string, Trigger>,
  levelId: string,
  levelIndex: number,
  loadLevelNext: (index: number) => Promise<void>
): void {
  // Check for level completion when exit trigger is activated
  const exitTrigger = triggers.get('exit-trigger')
  if (exitTrigger) {
    exitTrigger.onActivate(() => {
      console.info('[game] Level completed!', levelId)
      // Load next level
      const nextIndex = levelIndex + 1
      loadLevelNext(nextIndex).then(() => {
        // Level progression started
      }).catch(err => {
        console.error('[game] Failed to load next level:', err)
      })
    })
  }

  // Check for chase sequence start
  const chaseTrigger = triggers.get('chase-start-trigger')
  if (chaseTrigger) {
    chaseTrigger.onActivate(() => {
      console.info('[game] Chase sequence started!')
      // Enemies already chase player based on detection meter
      // This trigger just marks the start of a scripted chase
    })
  }
}

// Handle trigger activation
// Initialize Three.js scene and lighting
function initScene(container: HTMLElement) {
  const renderer = new Renderer({ container })
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x101b20)
  scene.fog = new THREE.Fog(0x101b20, 24, 55)
  addLighting(scene)
  return { renderer, scene }
}

// Start with the first level
;(async () => {
  const container = document.getElementById('app')
  if (!container) throw new Error('Missing #app element in index.html')

  const { renderer, scene } = initScene(container)

  // Step 8.1 — Audio manager (ambient loops, music layers, one-shot SFX, volume groups)
  const audioManager = new AudioManager()
  scene.userData.audio = audioManager

  // UI overlay for trigger hints (simple DOM-based)
  const hintContainer = document.createElement('div')
  hintContainer.id = 'hint-container'
  hintContainer.style.position = 'absolute'
  hintContainer.style.top = '20px'
  hintContainer.style.left = '20px'
  hintContainer.style.right = 'auto'
  hintContainer.style.bottom = 'auto'
  hintContainer.style.padding = '8px 12px'
  hintContainer.style.background = 'rgba(0,0,0,0.7)'
  hintContainer.style.color = '#e8e0cf'
  hintContainer.style.borderRadius = '4px'
  hintContainer.style.fontFamily = 'sans-serif'
  hintContainer.style.zIndex = '100'
  hintContainer.style.display = 'none'
  document.body.appendChild(hintContainer)

  // Track current level progression
  let currentLevelIndex = getCurrentLevelIndex()

  // Level completion tracking
// @ts-ignore - declared for future use
  const COMPLETED_LEVELS: Set<string> = new Set()

  // @ts-ignore - three examples jsm postprocessing modules
const EffectComposerModule = await import('three/examples/jsm/postprocessing/EffectComposer')
// @ts-ignore
const RenderPassModule = await import('three/examples/jsm/postprocessing/RenderPass')
// @ts-ignore
const UnrealBloomPassModule = await import('three/examples/jsm/postprocessing/UnrealBloomPass')
// @ts-ignore
const FilmPassModule = await import('three/examples/jsm/postprocessing/FilmPass')
// @ts-ignore
const SMAAPassModule = await import('three/examples/jsm/postprocessing/SMAAPass')
// @ts-ignore
const ShaderPassModule = await import('three/examples/jsm/postprocessing/ShaderPass')
const EffectComposer = EffectComposerModule.EffectComposer
const RenderPass = RenderPassModule.RenderPass
const UnrealBloomPass = UnrealBloomPassModule.UnrealBloomPass
const FilmPass = FilmPassModule.FilmPass
const SMAAPass = SMAAPassModule.SMAAPass
const ShaderPass = ShaderPassModule.ShaderPass

  // Load a level and handle progression
  async function loadLevelByIndex(index: number): Promise<void> {
    // Cap index at available levels
    const cappedIndex = Math.max(0, Math.min(index, DEFAULT_LEVELS.length - 1))
    currentLevelIndex = cappedIndex

    const loadResult: LevelLoadResult = await selectLevel(DEFAULT_LEVELS[cappedIndex].value)

    if (!loadResult.success) {
      console.error('[main] Failed to load level:', loadResult.error)
      return
    }

    // Add level root to scene
    scene.add(loadResult.root)
    scene.userData.levelRoot = loadResult.root

    // Build hiding spots from level geometry (platforms named 'hiding')
    const hidingSpotData: HidingSpot[] = []
    for (const mesh of loadResult.root.children) {
      if (mesh instanceof THREE.Mesh && mesh.name && mesh.name.includes('hiding')) {
        const box = new THREE.Box3().setFromObject(mesh)
        hidingSpotData.push({
          minX: box.min.x,
          minY: box.min.y,
          maxX: box.max.x,
          maxY: box.max.y,
        })
      }
    }

    const colliders = new ColliderDebugView()
    scene.add(colliders.root)

    for (let i = 0; i < loadResult.colliders.length; i++) {
      const c = loadResult.colliders[i]
      colliders.register('level-' + i, new THREE.Box3(new THREE.Vector3(c.minX, c.minY, -0.6), new THREE.Vector3(c.maxX, c.maxY, 0.6)))
    }

    // Create player
    const player = new Player({ spawn: loadResult.spawn, deathY: loadResult.deathY, tuning: {
      crouchHalfHeightFraction: 0.5,
      crouchSpeedThreshold: 0.5,
    }, audio: audioManager })
    scene.add(player.mesh)

    // Create enemies from level data
    const enemies: Enemy[] = []
    for (const enemyData of loadResult.enemies || []) {
      const waypoints: EnemyWaypoint[] = enemyData.waypoints || [
        { x: enemyData.spawn.x, y: enemyData.spawn.y }
      ]
      const enemy = new Enemy({
        spawn: enemyData.spawn,
        tuning: {
          visionRange: enemyData.visionRange ?? 12,
          visionAngle: enemyData.visionAngle ?? 90,
        },
        waypoints,
        audio: audioManager,
      })
      scene.add(enemy.mesh)
      enemies.push(enemy)
    }

    // Create companion
    const companion = new Companion({ spawn: { x: loadResult.spawn.x - 3, y: loadResult.spawn.y }, tuning: {
      followDistance: 3.0,
      followHeightOffset: 0.5,
    }, audio: audioManager })
    scene.add(companion.mesh)
    scene.userData = scene.userData || {}
    scene.userData.companion = companion
    scene.userData.enemies = enemies

    // === Trigger system setup ===
    // Create triggers from level data
    const triggers: Map<string, Trigger> = new Map()

    for (const triggerData of loadResult.triggers || []) {
      const trigger = new Trigger(triggerData.id)
      trigger.toggle() // start inactive, activate on player enter

      // Store reference and set up event handling
      triggers.set(triggerData.id, trigger)

      // Set up hint system for area triggers
      if (triggerData.onEnter) {
        trigger.onActivate(() => {
          const eventMap: Record<string, string> = {
            'tutorial-movement': 'Movement: Use A/D or arrow keys to move',
            'tutorial-jump': 'Jump: Use Space bar',
            'tutorial-ledge': 'Ledge Grab: Jump near a falling edge',
            'tutorial-interact': 'Interact: Press E near objects',
            'companion-call': 'Companion: Press C to call your companion',
            'companion-go': 'Companion Go: Move near companion to follow',
            'squeeze-activated': 'Squeeze: Companion can squeeze through narrow gaps',
            'player-entered-hiding': 'Hiding: Move behind cover to break line of sight',
            'distraction-activated': 'Distraction: Press C to distract enemies',
            'chase-sequence-start': 'Chase: Enemy spotted! Run to safety!',
            'level-completed': 'Level Complete: Reach the exit!',
            'companion-final-follow': 'Companion: Follow your companion to the exit',
          }
          const hint = eventMap[triggerData.onEnter ?? ''] || triggerData.onEnter || 'Trigger activated'
          showHint(hint)
        })

        trigger.onDeactivate(() => {
          hideHint()
        })
      }
    }

    // Set up companion goals from level data
    setupCompanionGoals(companion, DEFAULT_LEVELS[cappedIndex].value)

    // Player death/respawn with fade
    const checkpointSystem = new CheckpointSystem(
      { deathY: -3, fadeDuration: 0.5, fadeColor: 0x000000 },
      new THREE.Vector2(-5, 0.05)
    )

    checkpointSystem.onRespawn(() => {
      // Reset player state
      player.respawn()
      // Reset enemies
      enemies.forEach(e => e.resetState())
      // Reset companion
      companion.respawn()
      // Reset triggers
      triggers.forEach(t => t.deactivate())
      hideHint()
    })

    // Add fade overlay to scene
    const fadeOverlay = checkpointSystem.getOverlay()
    if (fadeOverlay) {
      scene.add(fadeOverlay)
    }

    // Create camera rig
    const cameraRig = new CameraRig()
    cameraRig.setBounds(loadResult.cameraBounds)
    cameraRig.snapTo(player.position.x, player.position.y, player.velocity.x)
    renderer.onResize((size) => cameraRig.resize(size))

    // Step 7.8 — Add atmospheric particle systems
    const dustParticleSystem = createDustParticles()
    if (dustParticleSystem) {
      scene.add(dustParticleSystem)
      scene.userData.dustParticleSystem = dustParticleSystem
    }

    const fireflyParticles = createFireflyParticles()
    if (fireflyParticles) {
      scene.add(fireflyParticles)
      scene.userData.fireflyParticles = fireflyParticles
    }

    const input = new InputManager()
    const freeFly = new FreeFlyCamera(cameraRig.camera, renderer.canvas, input)

    const debugPanel = new DebugPanel({
      onToggleColliders: (visible) => colliders.setVisible(visible),
      onToggleFreeFly: (enabled) => { freeFly.setEnabled(enabled) }
    })

    freeFly.onChange = (enabled) => {
      debugPanel.setFreeFlyChecked(enabled)
    }

    input.onAction((event) => {
      debugPanel.setLastInput(event.phase + ' · ' + event.action + ' · ' + event.source)
      if (import.meta.env.DEV) console.info('[input] ' + event.action + ' (' + event.source + ')')
      if (event.action === 'toggleDebug') {
        debugPanel.toggle()
      } else if (event.action === 'toggleFreeFly') {
        freeFly.setEnabled(!freeFly.enabled)
      } else if (event.action === 'crouch') {
        // Crouch toggle is handled in the player update loop;
        // we just record the input here for potential future use.
      } else if (event.action === 'distractEnemies') {
        // Distract all enemies via companion noise or thrown object
        enemies.forEach(enemy => enemy.distract())
      }
    })

    // Handle level completion / progression
    setupLevelCompletion(triggers, loadResult.root.name || `level-${cappedIndex}`, cappedIndex, (nextIndex: number) => loadLevelByIndex(nextIndex))

    // === Set up post-processing with the correct camera ===
    const composer = new EffectComposer(renderer)

    // Add render pass with the gameplay camera
    const renderPass = new RenderPass(scene, cameraRig.camera)
    composer.addPass(renderPass)

    // Bloom pass - for glowing effects
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.6,   // strength (reduced for painterly look)
      0.6,   // radius
      0.7    // threshold
    )
    composer.addPass(bloomPass)

    // SMAA anti-aliasing
    const smaaPass = new SMAAPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      new THREE.Vector2(window.innerWidth / 2, window.innerHeight / 2)
    )
    composer.addPass(smaaPass)

    // Film pass - for subtle film grain and color grading
    const filmPass = new FilmPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.0,   // exposure
      0.1,   // knee
      256,   // width
      512,   // height
      0.5,   // chromatic abberation (reduced)
      0.0    // moisture
    )
    composer.addPass(filmPass)

    // Color grading pass - painterly color adjustments via ShaderPass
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
          color = mix(gray, color, uSaturation);
          color = (color - gray) * uContrast + gray;
          color = color + vec3(uBrightness, uBrightness, uBrightness);
          gl_FragColor = vec4(color, texel.a);
        }
      `,
    })
    composer.addPass(colorCorrectionPass)

    // Vignette pass - subtle vignette for cinematic feel
    const vignettePass = new ShaderPass({
      uniforms: {
        uOpacity: { value: 0.85 },
      },
      vertexShader: `
        varying vec3 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        varying vec3 vUv;
        void main() {
          vec2 uv = vUv;
          float dist = length(uv - 0.5) * 2.0;
          float intensity = pow(max(1.0 - dist, 0.0), 2.0);
          vec3 darken = vec3(0.0, 0.0, 0.0);
          vec3 color = mix(vec3(1.0), darken, intensity * uOpacity);
          gl_FragColor = vec4(1.0 - color, 1.0);
        }
      `,
    })
    composer.addPass(vignettePass)

    // Start the game loop
    const loop = new GameLoop({
      onFrame: () => { input.update() },
      onFixedUpdate: (delta) => {
        // Update checkpoint system (death detection + fade)
        const playerPos = player.position
        const checkpointResult = checkpointSystem.update(delta, playerPos)

        // Animate flicker and time-of-day
        flickerTimer += delta
        timeOfDay = (timeOfDay + delta / 10.0) % 1.0 // cycle over level duration
        applyTimeOfDay(scene, timeOfDay)

        // Flicker ambient light intensity (stored in scene.userData)
        const flickerLight = scene.userData.flickerLight as THREE.AmbientLight
        if (flickerLight) {
          flickerLight.intensity = 0.85 + Math.sin(flickerTimer * 3.0) * 0.3
        }

        // Animate dust particles
        const dustParticleSystem = scene.userData.dustParticleSystem
        if (dustParticleSystem) {
          const motes = dustParticleSystem.children
          for (const mote of motes) {
            if (mote.userData && mote.userData.velocity) {
              mote.position.x += mote.userData.velocity.x
              mote.position.y += mote.userData.velocity.y
              // Slowly drift
              mote.userData.velocity.x += (Math.random() - 0.5) * 0.0001
              mote.userData.velocity.y += (Math.random() - 0.5) * 0.0001
            }
          }
        }

        // Animate fireflies
        const fireflyParticles = scene.userData.fireflyParticles
        if (fireflyParticles) {
          const fireflies = fireflyParticles.children
          for (const firefly of fireflies) {
            if (firefly.userData) {
              const fd = firefly.userData as {
                baseY: number
                amplitude: number
                speed: number
                rotation: number
              }
              // Bob up and down
              firefly.position.y = fd.baseY + Math.sin(flickerTimer * fd.speed) * fd.amplitude
              // Slow rotation
              firefly.rotation.z += 0.005
            }
          }
        }

        if (checkpointResult.respawn) {
          // Player already respawned inside checkpointSystem.onRespawn
        }

        // Update player physics
        if (!freeFly.enabled) player.update(delta, { colliders: loadResult.colliders }, input)

        // Step 7.10 — Visual interactable cue: highlight the collider the player is near
        updateInteractableHighlight(scene, loadResult.colliders, player)

        // Update playerColliderBox for debug view
        const playerColliderBox = colliders.register('player', new THREE.Box3(), 0xffcf7a)
        playerColliderBox.min.set(player.position.x - player.halfWidth, player.position.y - player.halfHeight, -0.4)
        playerColliderBox.max.set(player.position.x + player.halfWidth, player.position.y + player.halfHeight, 0.4)

        // Update companion with player position
        if (companion) {
          companion.update(delta, input, player.position)
        }

        // Update enemies
        for (const enemy of enemies) {
          enemy.update(delta, { colliders: loadResult.colliders }, playerPos, hidingSpotData)
        }

        // Check if any enemy has detected the player (caught)
        const caught = enemies.some(enemy => enemy.getDetectionMeter() >= enemy.tuning.detectionThreshold)
        if (caught) {
          // Player was caught – respawn at last checkpoint (spawn point)
          checkpointSystem.respawnPlayer()
          // Reset all enemies' detection and state
          enemies.forEach(e => e.resetState())
          console.info('[game] Player caught! Respawned at checkpoint.')
          audioManager.playPlayerCaught()
        }

        // Handle trigger activation - check if player is near trigger areas
        handleTriggers(playerPos, loadResult.triggers || [], triggers)

        freeFly.update(delta)
      },
      onRender: (_alpha, frameDelta) => {
        if (!freeFly.enabled) { cameraRig.follow(player.position.x, player.position.y, player.velocity.x, frameDelta) }

        // Step 7.1 — Subtle camera parallax on the layered background elements
        const levelRoot = scene.userData.levelRoot as THREE.Group | undefined
        if (levelRoot) {
          const camX = cameraRig.camera.position.x
          const layerFactors: Array<[string, number]> = [
            ['backdrop', 0.15],
            ['midground-decor', 0.35],
            ['foreground-decor', 0.6],
          ]
          for (const [name, factor] of layerFactors) {
            const layerObject = levelRoot.getObjectByName(name)
            if (layerObject) {
              layerObject.position.x -= (player.position.x - camX) * factor
            }
          }
        }

        composer.render()
        const { calls, triangles } = renderer.webgl.info.render
        const crouchState = player.isCrouching ? 'crouching' : 'standing'
        const companionState = companion ? 'active' : 'none'
        const enemyStates = enemies.map(e => e.animationStateValue).join(', ')
        debugPanel.setStats({ fps: loop.stats.fps, updatesPerSecond: loop.stats.updatesPerSecond, frameTimeMs: frameDelta * 1000, drawCalls: calls, triangles, playerState: describePlayer(player), crouchState, companionState, enemyStates })
      },
    })
    loop.start()
  }

  // Start with the first level
  await loadLevelByIndex(currentLevelIndex)
})()