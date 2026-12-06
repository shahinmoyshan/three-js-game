import * as THREE from 'three'
import './styles.css'
import { GameLoop } from './core/loop'
import { Renderer } from './core/renderer'
import { Player } from './entities/player'
import { Companion } from './entities/companion'
import { DebugPanel } from './ui/debug-panel'
import { InputManager } from './core/input'
import { CameraRig, FreeFlyCamera } from './core/camera'
import { ColliderDebugView } from './core/debug-draw'
import { selectLevel, type LevelLoadResult } from './levels/level-loader'

const container = document.getElementById('app')
if (!container) throw new Error('Missing #app element in index.html')

const renderer = new Renderer({ container })
const scene = new THREE.Scene()
scene.background = new THREE.Color(0x101b20)
scene.fog = new THREE.Fog(0x101b20, 24, 55)
addLighting(scene)

// Load the default level (test-room) using the level-loader
;(async () => {
  const loadResult: LevelLoadResult = await selectLevel('test-room')

  if (loadResult.success) {
    scene.add(loadResult.root)

    const colliders = new ColliderDebugView()
    scene.add(colliders.root)

    const playerColliderBox = colliders.register('player', new THREE.Box3(), 0xffcf7a)

    for (let i = 0; i < loadResult.colliders.length; i++) {
      const c = loadResult.colliders[i]
      colliders.register('level-' + i, new THREE.Box3(new THREE.Vector3(c.minX, c.minY, -0.6), new THREE.Vector3(c.maxX, c.maxY, 0.6)))
    }

    const player = new Player({ spawn: loadResult.spawn, deathY: loadResult.deathY, tuning: {
      crouchHalfHeightFraction: 0.5,
      crouchSpeedThreshold: 0.5,
    } })
    scene.add(player.mesh)

    const companion = new Companion({ spawn: { x: loadResult.spawn.x - 3, y: loadResult.spawn.y }, tuning: {
      followDistance: 3.0,
      followHeightOffset: 0.5,
    } })
    scene.add(companion.mesh)
    scene.userData = scene.userData || {}
    scene.userData.companion = companion

    const cameraRig = new CameraRig()
    cameraRig.setBounds(loadResult.cameraBounds)
    cameraRig.snapTo(player.position.x, player.position.y, player.velocity.x)
    renderer.onResize((size) => cameraRig.resize(size))

    const input = new InputManager()
    const freeFly = new FreeFlyCamera(cameraRig.camera, renderer.canvas, input)

    const debugPanel = new DebugPanel({
      onToggleColliders: (visible) => colliders.setVisible(visible),
      onToggleFreeFly: (enabled) => { freeFly.setEnabled(enabled) },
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
      }
    })

    // Companion reference available via scene.userData.companion

    const loop = new GameLoop({
      onFrame: () => { input.update() },
      onFixedUpdate: (delta) => {
        if (!freeFly.enabled) player.update(delta, { colliders: loadResult.colliders }, input)
        playerColliderBox.min.set(player.position.x - player.halfWidth, player.position.y - player.halfHeight, -0.4)
        playerColliderBox.max.set(player.position.x + player.halfWidth, player.position.y + player.halfHeight, 0.4)

        // Update companion with player position
        if (companion) {
          companion.update(delta, input, player.position)
        }

        freeFly.update(delta)
      },
      onRender: (_alpha, frameDelta) => {
        if (!freeFly.enabled) { cameraRig.follow(player.position.x, player.position.y, player.velocity.x, frameDelta) }
        renderer.render(scene, cameraRig.camera)
        const { calls, triangles } = renderer.webgl.info.render
        const crouchState = player.isCrouching ? 'crouching' : 'standing'
        const companionState = companion ? 'active' : 'none'
        debugPanel.setStats({ fps: loop.stats.fps, updatesPerSecond: loop.stats.updatesPerSecond, frameTimeMs: frameDelta * 1000, drawCalls: calls, triangles, playerState: describePlayer(player), crouchState, companionState })
      },
    })
    loop.start()
  } else {
    fallbackSetup()
  }
})()

function fallbackSetup() {
  const fallbackRoom = new THREE.Group(); fallbackRoom.name = 'fallback-room'
  const fallbackMaterial = new THREE.MeshStandardMaterial({ color: 0x55757d, roughness: 0.9, metalness: 0.02 })
  const floor = new THREE.Mesh(new THREE.BoxGeometry(40, 3, 1.8), fallbackMaterial)
  floor.position.set(0, -1.6, 0); floor.castShadow = true; floor.receiveShadow = true
  fallbackRoom.add(floor); scene.add(fallbackRoom)
  const player = new Player({ spawn: { x: -5, y: 0.05 }, deathY: -3 })
  scene.add(player.mesh)
  const cameraRig = new CameraRig()
  cameraRig.setBounds({ minX: -3, maxX: 31, minY: 1.2, maxY: 5.2 })
  cameraRig.snapTo(player.position.x, player.position.y, player.velocity.x)
  renderer.onResize((size) => cameraRig.resize(size))
  const input = new InputManager()
  const freeFly = new FreeFlyCamera(cameraRig.camera, renderer.canvas, input)
  const colliders = new ColliderDebugView()
  scene.add(colliders.root)
  colliders.register('player', new THREE.Box3(), 0xffcf7a)
  colliders.register('floor', new THREE.Box3(new THREE.Vector3(-20, -1.6, -0.6), new THREE.Vector3(20, 0.2, 0.6)))
  const setFreeFly = (enabled: boolean) => { freeFly.setEnabled(enabled) }
  const debugPanel = new DebugPanel({
    onToggleColliders: (visible) => colliders.setVisible(visible),
    onToggleFreeFly: setFreeFly,
  })
  freeFly.onChange = (enabled) => { debugPanel.setFreeFlyChecked(enabled) }
  input.onAction((event) => {
    debugPanel.setLastInput(event.phase + ' · ' + event.action + ' · ' + event.source)
    if (import.meta.env.DEV) console.info('[input] ' + event.action + ' (' + event.source + ')')
    if (event.action === 'toggleDebug') { debugPanel.toggle() }
    else if (event.action === 'toggleFreeFly') { freeFly.setEnabled(!freeFly.enabled) }
  })
  const loop = new GameLoop({
    onFrame: () => { input.update() },
    onFixedUpdate: (delta) => { if (!freeFly.enabled) player.update(delta, { colliders: [] }, input); freeFly.update(delta) },
    onRender: (_alpha, frameDelta) => {
      if (!freeFly.enabled) { cameraRig.follow(player.position.x, player.position.y, player.velocity.x, frameDelta) }
      renderer.render(scene, cameraRig.camera)
      const { calls, triangles } = renderer.webgl.info.render
      const crouchState = player.isCrouching ? 'crouching' : 'standing'
      const companionState = scene.userData?.companion ? 'active' : 'none'
      debugPanel.setStats({ fps: loop.stats.fps, updatesPerSecond: loop.stats.updatesPerSecond, frameTimeMs: frameDelta * 1000, drawCalls: calls, triangles, playerState: describePlayer(player), crouchState, companionState })
    },
  })
  loop.start()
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
