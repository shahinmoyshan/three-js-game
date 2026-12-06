import * as THREE from 'three'
import './styles.css'
import { GameLoop } from './core/loop'
import { Renderer } from './core/renderer'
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

// Initialize Three.js scene and lighting
const container = document.getElementById('app')
if (!container) throw new Error('Missing #app element in index.html')

const renderer = new Renderer({ container })
const scene = new THREE.Scene()
scene.background = new THREE.Color(0x101b20)
scene.fog = new THREE.Fog(0x101b20, 24, 55)
addLighting(scene)

// Track current level progression
let currentLevelIndex = getCurrentLevelIndex()

// UI overlay for trigger hints (simple DOM-based)
const hintContainer = document.createElement('div')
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

function showHint(text: string): void {
  hintContainer.textContent = text
  hintContainer.style.display = 'block'
}

function hideHint(): void {
  hintContainer.style.display = 'none'
}

// Level completion tracking
const COMPLETED_LEVELS: Set<string> = new Set()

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
  } })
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
    })
    scene.add(enemy.mesh)
    enemies.push(enemy)
  }

  // Create companion
  const companion = new Companion({ spawn: { x: loadResult.spawn.x - 3, y: loadResult.spawn.y }, tuning: {
    followDistance: 3.0,
    followHeightOffset: 0.5,
  } })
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
  setupLevelCompletion(triggers, loadResult.root.name || `level-${cappedIndex}`, cappedIndex)

  // Start the game loop
  const loop = new GameLoop({
    onFrame: () => { input.update() },
    onFixedUpdate: (delta) => {
      // Update checkpoint system (death detection + fade)
      const playerPos = player.position
      const checkpointResult = checkpointSystem.update(delta, playerPos)

      if (checkpointResult.respawn) {
        // Player already respawned inside checkpointSystem.onRespawn
      }

      // Update player physics
      if (!freeFly.enabled) player.update(delta, { colliders: loadResult.colliders }, input)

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
      }

      // Handle trigger activation - check if player is near trigger areas
      handleTriggers(playerPos, loadResult.triggers || [], triggers)

      freeFly.update(delta)
    },
    onRender: (_alpha, frameDelta) => {
      if (!freeFly.enabled) { cameraRig.follow(player.position.x, player.position.y, player.velocity.x, frameDelta) }
      renderer.render(scene, cameraRig.camera)
      const { calls, triangles } = renderer.webgl.info.render
      const crouchState = player.isCrouching ? 'crouching' : 'standing'
      const companionState = companion ? 'active' : 'none'
      const enemyStates = enemies.map(e => e.animationStateValue).join(', ')
      debugPanel.setStats({ fps: loop.stats.fps, updatesPerSecond: loop.stats.updatesPerSecond, frameTimeMs: frameDelta * 1000, drawCalls: calls, triangles, playerState: describePlayer(player), crouchState, companionState, enemyStates })
    },
  })
  loop.start()
}

function setupCompanionGoals(companion: Companion, levelValue: string): void {
  // Set up companion destinations based on level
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

function setupLevelCompletion(
  triggers: Map<string, Trigger>,
  levelId: string,
  levelIndex: number
): void {
  // Check for level completion when exit trigger is activated
  const exitTrigger = triggers.get('exit-trigger')
  if (exitTrigger) {
    exitTrigger.onActivate(() => {
      console.info('[game] Level completed!', levelId)
      COMPLETED_LEVELS.add(levelId)
      // Load next level
      const nextIndex = levelIndex + 1
      loadLevelByIndex(nextIndex).then(() => {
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

function addLighting(target: THREE.Scene): void {
  const hemisphere = new THREE.HemisphereLight(0xb8d4e3, 0x1a2529, 1.05)
  target.add(hemisphere)
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.5)
  sun.position.set(8, 18, 14); sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.camera.left = -28; sun.shadow.camera.right = 28
  sun.shadow.camera.top = 18; sun.shadow.camera.bottom = -12; sun.shadow.camera.near = 1; sun.shadow.camera.far = 70
  sun.shadow.bias = -0.0004; sun.target.position.set(13, 1, 0)
  target.add(sun, sun.target)
}

function describePlayer(player: Player): string {
  const speed = Math.abs(player.velocity.x).toFixed(1)
  const state = player.isGrounded ? 'ground' : player.velocity.y > 0 ? 'rise' : 'fall'
  let label = state + ' ' + speed
  if (!player.isGrounded && player.coyoteRemaining > 0) { label += ' · coyote ' + player.coyoteRemaining.toFixed(2) }
  if (player.jumpBufferRemaining > 0) { label += ' · buffer ' + player.jumpBufferRemaining.toFixed(2) }
  return label
}

// Start with the first level
;(async () => {
  await loadLevelByIndex(currentLevelIndex)
})()