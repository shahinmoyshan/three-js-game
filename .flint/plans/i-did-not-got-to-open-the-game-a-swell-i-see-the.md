# i did not got to open the game a swell, i see there is errors on console: THREE.WebGLProgram: Shader Error 0 - VALIDATE_

Project: `/home/shahin/projects/lana-3js`
Goal: Audit the game end-to-end, fix the `THREE.WebGLProgram: Shader Error 0 - VALIDATE_STATUS false` and `Uncaught TypeError: Cannot read properties of undefined (reading 'value') at Object.render (main.ts:671:16)` errors plus any other rendering, shader, level, or lifecycle defects, and verify the game boots and runs error-free.

## Phase 1 — Fix Shader Compilation and Render-Loop Crashes

### Step 1.1 — Fix `ToonMaterial` fog uniforms, GLSL fog chunks, depth write, and view vector
- Update `ToonMaterial` in `src/shaders/shader-material.ts` to merge `THREE.UniformsLib.fog` into `uniforms` (`THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { ... }])`) so Three.js `refreshFogUniforms` never reads `undefined.value` when `fog: true`.
- Replace the undeclared `fogNear`/`fogFar`/`fogColor` references and double-negated `vDepth`/`viewDepth` logic in `ToonMaterial` with Three.js fog shader chunks (`#include <fog_pars_vertex>`, `#include <fog_vertex>`, `#include <fog_pars_fragment>`, `#include <fog_fragment>`).
- Fix the view-space view direction calculation (`vViewDir = -mvPosition.xyz` in vertex shader and `dot(normalize(vNormal), normalize(vViewDir))` in fragment shader) so rim lighting computes correctly without mixing world and view space.
- Set `depthWrite: !(options.transparent ?? false)` instead of hardcoded `depthWrite: false` so opaque platforms, player, companion, and enemies write to the depth buffer.
- Align or clean up the unused `src/shaders/toon-vertex.glsl` and `src/shaders/toon-fragment.glsl` files so no broken GLSL remains in the repository.
Verify: `npm run typecheck`
Checkpoint: yes

### Step 1.2 — Fix `colorCorrectionPass`, `vignettePass`, and `EffectComposer` output chain in `src/main.ts` ✅
- Fix the GLSL type mismatch in `colorCorrectionPass` (`src/main.ts`) by changing `mix(gray, color, uSaturation)` to `mix(vec3(gray), color, uSaturation)` so the fragment shader compiles cleanly in WebGL.
- Fix `vignettePass` (`src/main.ts`) by adding `tDiffuse: { value: null }` to `uniforms`, declaring `uniform sampler2D tDiffuse`, sampling `texture2D(tDiffuse, vUv)`, and applying the vignette darkening factor to `texel.rgb` instead of overwriting the screen with a solid gradient.
- Import and append `OutputPass` from `three/examples/jsm/postprocessing/OutputPass.js` at the end of the `EffectComposer` pass chain so `ACESFilmicToneMapping` and `SRGBColorSpace` conversion are applied properly to the `HalfFloatType` composer buffer.
- Audit `composer.render()`, `applyQuality()`, and `composer.setSize()` in `src/main.ts` against Three.js `0.187.0` pass APIs (`RenderPass`, `UnrealBloomPass`, `SMAAPass`, `FilmPass`, `ShaderPass`, `OutputPass`).
Verify: `npm run typecheck && npm run build`
Checkpoint: yes

## Phase 2 — End-to-End Codebase and Asset Audit

### Step 2.1 — Audit boot flow, level loading, and scene disposal ✅
- Inspect and verify `src/main.ts` boot lifecycle (`showLoading`, `loadLevel(0)`, `hideLoading`, `loop.start()`), adding error handling around initial `loadLevel(0)` so failures surface cleanly instead of leaving the loading overlay stuck.
- Verify all level JSON files (`src/levels/test-room.json` and `level-01-tutorial.json` through `level-05-finale.json`) parse cleanly through `normalizeLevelSource`, `createLevelDataFromJSON`, and `loadLevelFromJSON` without invalid geometries or missing fields.
- Audit `disposeScene` and `session.dispose()` in `src/main.ts`, plus `Renderer.dispose()`, `ColliderDebugView`, and `CheckpointSystem` (including fade overlay positioning across wide levels where `x > 50`) for leaks or stale state on level transitions.
Verify: `npm run typecheck`

### Step 2.2 — Audit entities, input, audio, and UI overlays ✅
- Audit `Player`, `Companion`, and `Enemy` (`src/entities/*.ts`) for mesh creation, `ToonMaterial` usage, physics edge cases, and `resetState()`/`respawn()` behavior during gameplay and chapter restarts.
- Audit `InputManager`, `AudioManager`, and all UI modules (`MainMenu`, `PauseMenu`, `SettingsMenu`, `ChapterSelect`, `EndScreen`, `Hud`, `DebugPanel`, `ScreenTransition`) to ensure menus, focus management, key remapping, quality switching, and HUD prompts work without uncaught exceptions.
- Fix any defects uncovered during the audit across `src/core/`, `src/entities/`, `src/systems/`, and `src/ui/`.
Verify: `npm run typecheck && npm run build`

## Phase 3 — Live Runtime Verification

### Step 3.1 — Verify zero console/WebGL errors in live browser execution
- Start the built app with `npm run preview` (or `npm run dev`) and exercise the full flow in a headless browser (or browser console check): boot to Main Menu, open Settings and toggle quality/resolution, open Chapter Select, start Play, move/jump/crouch/interact/toggle debug (`F3`) and free-fly (`F4`), pause (`Escape`), and transition between chapters.
- Capture and assert zero `console.error`, zero `pageerror`, zero `THREE.WebGLProgram: Shader Error`, and zero WebGL warnings across the entire run.
- Re-run `npm run typecheck && npm run build` after any final adjustments to confirm a clean build.
Verify: npm run typecheck && npm run build

## PHASE 4

### Step 6 — final check
do a final check of tthe phase 1 and phase 2 .. i skipped the test .. so make sure all the tests of all steps/phases pass and no bugs..
Checkpoint: yes
