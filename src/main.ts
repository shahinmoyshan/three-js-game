import * as THREE from 'three'
import './styles.css'
import { loadAssets, type AssetManifest } from './core/assets'
import { CameraRig, FreeFlyCamera } from './core/camera'
import { ColliderDebugView } from './core/debug-draw'
import { InputManager } from './core/input'
import { GameLoop } from './core/loop'
import { Renderer } from './core/renderer'
import { Player } from './entities/player'
import { createTestRoom } from './levels/test-room'
import { DebugPanel } from './ui/debug-panel'

const ASSET_MANIFEST: AssetManifest = {
  models: {
    testCube: `${import.meta.env.BASE_URL}models/test-cube.glb`,
  },
  textures: {
    checker: `${import.meta.env.BASE_URL}textures/test-checker.png`,
  },
  audio: {
    blip: `${import.meta.env.BASE_URL}audio/test-blip.wav`,
  },
}

const container = document.getElementById('app')
if (!container) throw new Error('Missing #app element in index.html')

// Runtime plumbing ---------------------------------------------------------

const renderer = new Renderer({ container })

const scene = new THREE.Scene()
scene.background = new THREE.Color(0x101b20)
scene.fog = new THREE.Fog(0x101b20, 24, 55)
addLighting(scene)

const room = createTestRoom()
scene.add(room.root)

const player = new Player({ spawn: room.spawn, deathY: room.deathY })
scene.add(player.mesh)

const cameraRig = new CameraRig()
cameraRig.setBounds(room.cameraBounds)
cameraRig.snapTo(player.position.x, player.position.y, player.velocity.x)
renderer.onResize((size) => cameraRig.resize(size))

const input = new InputManager()
const freeFly = new FreeFlyCamera(cameraRig.camera, renderer.canvas, input)

// Debug tooling ------------------------------------------------------------

const colliders = new ColliderDebugView()
scene.add(colliders.root)

const playerCollider = colliders.register('player', new THREE.Box3(), 0xffcf7a)
for (const [index, collider] of room.colliders.entries()) {
  colliders.register(
    `room-${index}`,
    new THREE.Box3(
      new THREE.Vector3(collider.minX, collider.minY, -0.6),
      new THREE.Vector3(collider.maxX, collider.maxY, 0.6),
    ),
  )
}

const syncPlayerCollider = (): void => {
  playerCollider.min.set(
    player.position.x - player.halfWidth,
    player.position.y - player.halfHeight,
    -0.4,
  )
  playerCollider.max.set(
    player.position.x + player.halfWidth,
    player.position.y + player.halfHeight,
    0.4,
  )
}
syncPlayerCollider()

let lastRespawnCount = player.respawnCount

const setFreeFly = (enabled: boolean): void => {
  freeFly.setEnabled(enabled)
}

const debugPanel = new DebugPanel({
  onToggleColliders: (visible) => colliders.setVisible(visible),
  onToggleFreeFly: setFreeFly,
})

freeFly.onChange = (enabled) => {
  debugPanel.setFreeFlyChecked(enabled)
  if (!enabled) {
    // Free-fly restored its saved transform; snap straight to the player
    // instead of letting the follow rig sweep across the room.
    cameraRig.snapTo(player.position.x, player.position.y, player.velocity.x)
  }
}

input.onAction((event) => {
  debugPanel.setLastInput(`${event.phase} · ${event.action} · ${event.source}`)

  if (event.phase !== 'pressed') return
  if (import.meta.env.DEV) console.info(`[input] ${event.action} (${event.source})`)

  if (event.action === 'toggleDebug') {
    debugPanel.toggle()
  } else if (event.action === 'toggleFreeFly') {
    setFreeFly(!freeFly.enabled)
  }
})

// Game loop ----------------------------------------------------------------

const loop = new GameLoop({
  onFrame: () => {
    input.update()
  },

  onFixedUpdate: (delta) => {
    if (!freeFly.enabled) player.update(delta, room, input)
    syncPlayerCollider()
    freeFly.update(delta)

    if (player.respawnCount !== lastRespawnCount) {
      lastRespawnCount = player.respawnCount
      cameraRig.snapTo(player.position.x, player.position.y, player.velocity.x)
    }
  },

  onRender: (_alpha, frameDelta) => {
    if (!freeFly.enabled) {
      cameraRig.follow(
        player.position.x,
        player.position.y,
        player.velocity.x,
        frameDelta,
      )
    }

    renderer.render(scene, cameraRig.camera)

    const { calls, triangles } = renderer.webgl.info.render
    debugPanel.setStats({
      fps: loop.stats.fps,
      updatesPerSecond: loop.stats.updatesPerSecond,
      frameTimeMs: frameDelta * 1000,
      drawCalls: calls,
      triangles,
      playerState: describePlayer(),
    })
  },
})

loop.start()

function describePlayer(): string {
  const speed = Math.abs(player.velocity.x).toFixed(1)
  const state = player.isGrounded ? 'ground' : player.velocity.y > 0 ? 'rise' : 'fall'
  let label = `${state} ${speed}`

  if (!player.isGrounded && player.coyoteRemaining > 0) {
    label += ` · coyote ${player.coyoteRemaining.toFixed(2)}`
  }
  if (player.jumpBufferRemaining > 0) {
    label += ` · buffer ${player.jumpBufferRemaining.toFixed(2)}`
  }

  return label
}

// Placeholder assets -------------------------------------------------------

const loadingElement = document.getElementById('loading')
const loadingStatus = document.getElementById('loading-status')
const loadingFill = document.getElementById('loading-fill')

function hideLoading(): void {
  if (!loadingElement) return
  loadingElement.classList.add('is-done')
  window.setTimeout(() => loadingElement.remove(), 400)
}

loadAssets(ASSET_MANIFEST, {
  onProgress: (progress) => {
    if (loadingStatus) loadingStatus.textContent = progress.label
    if (loadingFill) loadingFill.style.width = `${Math.round(progress.ratio * 100)}%`
  },
})
  .then((assets) => {
    console.info(
      `[assets] Loaded ${assets.models.size} model(s), ${assets.textures.size} texture(s), ${assets.audio.size} audio clip(s).`,
    )
    hideLoading()
  })
  .catch((error: unknown) => {
    console.error('[assets] Asset loading failed; the grey-box room is procedural.', error)
    if (loadingStatus) loadingStatus.textContent = 'Assets unavailable — using the procedural room.'
    hideLoading()
  })

// Scene helpers ------------------------------------------------------------

function addLighting(target: THREE.Scene): void {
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
}

// Development cleanup ------------------------------------------------------

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    loop.stop()
    input.dispose()
    freeFly.dispose()
    colliders.dispose()
    debugPanel.dispose()
    renderer.dispose()
  })
}
