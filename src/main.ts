import * as THREE from 'three'
import './styles.css'
import { loadAssets, type AssetManifest } from './core/assets'
import { CameraRig, FreeFlyCamera } from './core/camera'
import { ColliderDebugView } from './core/debug-draw'
import { InputManager } from './core/input'
import { GameLoop } from './core/loop'
import { Renderer } from './core/renderer'
import { DebugPanel } from './ui/debug-panel'

/**
 * Step 0 grey-box stage. Everything here is temporary scaffolding that the
 * level pipeline (Step 2) will replace with authored level data.
 */
interface Stage {
  cube: THREE.Group
  cubePlaceholder: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>
  groundMaterial: THREE.MeshStandardMaterial
}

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
const cameraRig = new CameraRig()
renderer.onResize((size) => cameraRig.resize(size))

const scene = new THREE.Scene()
scene.background = new THREE.Color(0x0b1114)
scene.fog = new THREE.Fog(0x0b1114, 20, 48)

const stage = createStage(scene)

const input = new InputManager()
const freeFly = new FreeFlyCamera(cameraRig.camera, renderer.canvas, input)

const colliders = new ColliderDebugView()
scene.add(colliders.root)
const cubeCollider = colliders.register('test-cube')
cubeCollider.setFromObject(stage.cube)

const setFreeFly = (enabled: boolean): void => {
  freeFly.setEnabled(enabled)
  debugPanel.setFreeFlyChecked(freeFly.enabled)
}

const debugPanel = new DebugPanel({
  onToggleColliders: (visible) => colliders.setVisible(visible),
  onToggleFreeFly: setFreeFly,
})
freeFly.onChange = (enabled) => debugPanel.setFreeFlyChecked(enabled)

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

let elapsed = 0

const loop = new GameLoop({
  onFrame: () => {
    input.update()
  },

  onFixedUpdate: (delta) => {
    elapsed += delta

    // Placeholder motion proves the fixed timestep is running.
    stage.cube.rotation.y += delta * 0.5
    stage.cube.position.y = 1.25 + Math.sin(elapsed * 1.7) * 0.15
    colliders.updateFromObject('test-cube', stage.cube)

    freeFly.update(delta)
  },

  onRender: (_alpha, frameDelta) => {
    renderer.render(scene, cameraRig.camera)

    const { calls, triangles } = renderer.webgl.info.render
    debugPanel.setStats({
      fps: loop.stats.fps,
      updatesPerSecond: loop.stats.updatesPerSecond,
      frameTimeMs: frameDelta * 1000,
      drawCalls: calls,
      triangles,
    })
  },
})

loop.start()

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
    const gltf = assets.models.get('testCube')
    if (gltf) {
      stage.cube.remove(stage.cubePlaceholder)
      stage.cubePlaceholder.geometry.dispose()
      stage.cubePlaceholder.material.dispose()

      gltf.scene.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = true
          child.receiveShadow = true
        }
      })
      stage.cube.add(gltf.scene)
    }

    const checker = assets.textures.get('checker')
    if (checker) {
      checker.wrapS = THREE.RepeatWrapping
      checker.wrapT = THREE.RepeatWrapping
      checker.repeat.set(10, 6)
      checker.anisotropy = renderer.webgl.capabilities.getMaxAnisotropy()
      stage.groundMaterial.map = checker
      stage.groundMaterial.needsUpdate = true
    }

    console.info(
      `[assets] Loaded ${assets.models.size} model(s), ${assets.textures.size} texture(s), ${assets.audio.size} audio clip(s).`,
    )
    hideLoading()
  })
  .catch((error: unknown) => {
    console.error('[assets] Asset loading failed; keeping the procedural fallback.', error)
    if (loadingStatus) loadingStatus.textContent = 'Assets unavailable — using grey-box fallback.'
    hideLoading()
  })

// Scene scaffolding --------------------------------------------------------

function createStage(target: THREE.Scene): Stage {
  const hemisphere = new THREE.HemisphereLight(0x9fc7e8, 0x1b262b, 1.2)
  target.add(hemisphere)

  const sun = new THREE.DirectionalLight(0xfff2dd, 2.6)
  sun.position.set(4, 9, 7)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.camera.left = -8
  sun.shadow.camera.right = 8
  sun.shadow.camera.top = 6
  sun.shadow.camera.bottom = -6
  sun.shadow.camera.near = 1
  sun.shadow.camera.far = 30
  sun.shadow.bias = -0.0005
  target.add(sun)

  const groundMaterial = new THREE.MeshStandardMaterial({
    color: 0x3d5661,
    roughness: 0.95,
    metalness: 0.02,
  })
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(48, 28), groundMaterial)
  ground.name = 'ground'
  ground.rotation.x = -Math.PI / 2
  ground.position.set(0, 0, -3)
  ground.receiveShadow = true
  target.add(ground)

  const grid = new THREE.GridHelper(48, 48, 0x5d7c86, 0x2c414a)
  grid.position.set(0, 0.002, -3)
  grid.material.transparent = true
  grid.material.opacity = 0.35
  target.add(grid)

  const cube = new THREE.Group()
  cube.name = 'test-cube'
  cube.position.set(0, 1.25, 0)
  target.add(cube)

  const placeholder = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0x9fb9c3, roughness: 0.45, metalness: 0.08 }),
  )
  placeholder.name = 'test-cube-placeholder'
  placeholder.castShadow = true
  placeholder.receiveShadow = true
  cube.add(placeholder)

  return { cube, cubePlaceholder: placeholder, groundMaterial }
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
