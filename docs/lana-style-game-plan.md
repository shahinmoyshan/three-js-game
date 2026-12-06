# Little 2.5D Puzzle-Platformer (Planet of Lana style) — three.js Development Plan

A small, cinematic side-scrolling puzzle-platformer built with three.js. The player explores a painterly world with a companion character, solves environmental puzzles, and sneaks past patrolling enemies.

---

## 1. Game Overview ✅

### Design Pillars

1. **Cinematic atmosphere:** layered depth, soft lighting, fog, and a strong sense of place.
2. **Gentle puzzles:** simple, readable puzzles that rely on the player and the companion working together.
3. **Stealth over combat:** no fighting; hide, wait, distract, and run.
4. **Responsive movement:** tight, forgiving controls so the player never fights the game.

### Scope Target

| Item | Target |
| --- | --- |
| Levels | 3–5 short levels |
| Playtime | 20–30 minutes |
| Playable characters | 1 player + 1 AI companion |
| Enemy types | 1–2 |
| Puzzle types | 4–5 (lever/door, pressure plate, push crate, companion assist, stealth route) |
| Platforms | Desktop browser first; mobile later if time allows |

---

## 2. Tech Stack ✅

| Area | Tool |
| --- | --- |
| Rendering | three.js |
| Build and language | Vite + TypeScript |
| Physics | Custom AABB collision (simple) or Rapier (more robust) |
| Audio | Howler.js |
| Models and animation | Blender, exported as GLTF/GLB |
| 2D art and textures | Figma / Krita / Photoshop |
| Version control | Git |
| Hosting | itch.io or Netlify |

---

## 3. Suggested Project Structure ✅

```
/src
  /core        # game loop, renderer, camera, input, asset loader, audio
  /entities    # player, companion, enemies, interactables
  /systems     # physics, triggers/puzzles, AI, checkpoints, save/load
  /levels      # level data (JSON) and level loader
  /ui          # menus, HUD, dialogue
  /shaders     # custom GLSL (toon, grass sway, fog, post-processing)
  main.ts
/public
  /models      # .glb files
  /textures
  /audio
```

---

## Step 0: Project Foundation ✅

**Goal:** a running three.js app with a stable game loop and the tools needed to debug everything that follows.

- [ ] **0.1** Create the Vite + TypeScript project, install three.js, set up the folder structure and Git repo
- [ ] **0.2** Create the renderer, scene, and a slightly angled perspective camera (this gives the 2.5D look)
- [ ] **0.3** Handle window resize and device pixel ratio
- [ ] **0.4** Build a fixed-timestep game loop (update at a fixed rate, render as fast as possible)
- [ ] **0.5** Build the input manager (keyboard and gamepad, with an action-mapping layer so controls can be remapped later)
- [ ] **0.6** Build the asset loader with a loading progress callback (GLTF, textures, audio)
- [ ] **0.7** Add a debug panel (FPS, draw calls, collider visualization, free-fly camera toggle)

**Done when:** a test cube renders, input is logged, the loop is stable at 60 FPS, and the debug panel works.

---

## Step 1: Grey-box Player ✅

**Goal:** a capsule that feels great to control. Do not move on until it does.

- [ ] **1.1** Add a placeholder capsule player locked to a 2D plane (move on X/Y only)
- [ ] **1.2** Add horizontal movement with acceleration and deceleration
- [ ] **1.3** Add gravity and variable-height jump (hold to jump higher)
- [ ] **1.4** Add coyote time and jump buffering
- [ ] **1.5** Add box colliders for ground, walls, and ceilings, with slope handling if needed
- [ ] **1.6** Add a follow camera with smoothing, look-ahead, and level bounds
- [ ] **1.7** Add a simple grey-box test room with platforms of different heights and gaps

**Done when:** running and jumping through the test room feels smooth and forgiving.

---

## Step 2: Level Pipeline ✅

**Goal:** a repeatable way to build and load levels so content creation is fast.

- [ ] **2.1** Decide the level format (JSON describing platforms, triggers, spawn points, and checkpoints)
- [ ] **2.2** Build the level loader that reads the file and creates meshes and colliders
- [ ] **2.3** Add a Blender → GLB workflow: visual meshes exported separately from simple collision shapes
- [ ] **2.4** Define depth layers (foreground, gameplay plane, midground, background) and their Z positions
- [ ] **2.5** Add a debug level selector so any level can be loaded instantly
- [ ] **2.6** Add a hot-reload workflow for level files

**Done when:** a new grey-box level can be built and loaded in minutes.

---

## Step 3: Core Mechanics ✅

**Goal:** the verbs the player will use throughout the game.

- [ ] **3.1** Add ledge grab and climb-up
- [ ] **3.2** Add ladders/vines and climbing movement
- [ ] **3.3** Add crouch and crawl (used for stealth and tight spaces)
- [ ] **3.4** Add push/pull crates with friction and weight rules
- [ ] **3.5** Add an interaction system (prompt when near an interactable, press a button to use it)
- [ ] **3.6** Add interactables: levers, doors, pressure plates, moving platforms
- [ ] **3.7** Add the animation state machine hooks (idle, run, jump, fall, climb, push) so animations plug in later

**Done when:** every verb works reliably in a test level and has no soft-locks.

---

## Step 4: Companion ✅

**Goal:** a helpful partner that makes puzzles feel collaborative.

- [ ] **4.1** Add follow AI with pathfinding on simple waypoints, keeping a natural distance behind the player
- [ ] **4.2** Add a "call" command so the companion comes to the player
- [ ] **4.3** Add a "go there" command (point at a marked spot and the companion goes to it)
- [ ] **4.4** Add special abilities (e.g. reach small gaps, squeeze through vents, climb to high levers, distract enemies)
- [ ] **4.5** Add companion idle behaviors (look around, react to danger) to make it feel alive
- [ ] **4.6** Prevent companion getting stuck (teleport or re-path when blocked for too long)

**Done when:** the companion can solve a two-person puzzle without getting lost.

---

## Step 5: Enemies and Stealth ✅

**Goal:** simple, readable threats that create tension.

- [ ] **5.1** Add the patrol system (waypoints, wait times, turn-around)
- [ ] **5.2** Add vision cones with line-of-sight checks and a detection meter
- [ ] **5.3** Add hiding spots (tall grass, shadows, crates) that break line of sight
- [ ] **5.4** Add enemy states: patrol, suspicious, chase, return
- [ ] **5.5** Add distractions (thrown object or companion noise that pulls an enemy's attention)
- [ ] **5.6** Add the "caught" outcome (respawn at last checkpoint)
- [ ] **5.7** Add a second enemy type (e.g. faster or stationary watcher) if scope allows

**Done when:** a stealth room can be solved in at least two different ways.

---

## Step 6: Puzzles and Levels (First Playable Milestone) ✅

**Goal:** a complete, grey-boxed game from start to finish.

- [ ] **6.1** Build the trigger/state system (objects emit signals; other objects react: AND/OR logic, timers)
- [ ] **6.2** Add checkpoints and death/respawn with a short fade
- [ ] **6.3** Grey-box Level 1: tutorial (teach movement, climbing, interacting)
- [ ] **6.4** Grey-box Level 2: companion puzzles (teach the companion mechanics)
- [ ] **6.5** Grey-box Level 3: stealth section (patrols, hiding, distractions)
- [ ] **6.6** Grey-box Level 4–5 (optional): combine all mechanics, plus a chase sequence and finale
- [ ] **6.7** Playtest with 2–3 people, watch where they get stuck, and tune the puzzles and movement

> **Milestone:** the game is fully playable from start to end with placeholder graphics. Do not start Step 7 until the gameplay feels good.

**Done when:** a new player can finish the game without help.

---

## Step 7: Art and Atmosphere ✅

**Goal:** replace grey boxes with the final look.

- [ ] **7.1** Build the layered world: foreground, midground, and background planes at different depths for parallax
- [ ] **7.2** Create the painterly look: toon or gradient shaders, hand-painted textures, soft rim lighting
- [ ] **7.3** Add fog and depth haze to separate layers
- [ ] **7.4** Add post-processing: color grading, bloom, vignette, subtle film grain
- [ ] **7.5** Model, rig, and animate the player and companion (idle, walk, run, jump, climb, push, crouch)
- [ ] **7.6** Model or kitbash environment pieces (rocks, ruins, plants, props) and re-skin each level
- [ ] **7.7** Add vegetation: grass sway shader, hanging vines, foliage cards
- [ ] **7.8** Add particles: dust, fireflies, pollen, light shafts
- [ ] **7.9** Add dynamic lighting touches (flickering lights, time-of-day shift between levels)
- [ ] **7.10** Make the environment readable: interactable objects need clear visual cues

**Done when:** a screenshot of any level looks good enough to share.

---

## Step 8: Audio and Story ✅

**Goal:** make the world feel alive and give it emotional weight.

- [ ] **8.1** Build the audio manager (ambient loops, music layers, one-shot SFX, volume groups)
- [ ] **8.2** Add SFX: footsteps by surface, jumps, landings, interactions, companion sounds, enemy alerts
- [ ] **8.3** Add adaptive music (calm exploration layer, tension layer for stealth/chase)
- [ ] **8.4** Add a camera-timeline tool for simple cutscenes (camera moves, character animations, fades)
- [ ] **8.5** Write and add the story beats (intro, mid-game twist, ending)
- [ ] **8.6** Add dialogue or an icon-based communication system, with optional subtitles
- [ ] **8.7** Add cinematic camera moments during gameplay (pull back to show scale, focus on key objects)

**Done when:** playing with the sound off feels noticeably worse than playing with it on.

---

## Step 9: Game Flow and UI ✅

**Goal:** everything around the gameplay that makes it feel like a real game.

- [ ] **9.1** Build the main menu (Play, Continue, Settings, Quit)
- [ ] **9.2** Build the pause menu (Resume, Settings, Back to menu)
- [ ] **9.3** Build the settings menu (volume sliders, quality level, controls remapping, subtitles)
- [ ] **9.4** Add save/load with localStorage (current level, checkpoint, settings)
- [ ] **9.5** Add chapter select and level transitions
- [ ] **9.6** Add a loading screen with progress bar
- [ ] **9.7** Add input prompts that switch between keyboard and gamepad icons
- [ ] **9.8** Add an end screen with credits

**Done when:** a player can open the game, quit mid-level, return, and continue where they left off.

---

## Step 10: Polish, Testing, and Release ✅

**Goal:** a smooth, stable, shippable game.

- [ ] **10.1** Optimize rendering: instancing, merged geometry, texture compression (KTX2/Basis), fewer draw calls
- [ ] **10.2** Add quality presets (low/medium/high) and a resolution scale option
- [ ] **10.3** Test on different browsers and a low-end device, and fix issues
- [ ] **10.4** Fix soft-locks, collision glitches, and stuck-companion cases
- [ ] **10.5** Run a final playtest round and tune difficulty and pacing
- [ ] **10.6** Add basic analytics or a feedback link (optional)
- [ ] **10.7** Create the production build with Vite, check bundle size, and compress assets
- [ ] **10.8** Prepare release assets (title, description, screenshots, short trailer or GIF)
- [ ] **10.9** Deploy to itch.io or Netlify and share it

**Done when:** a stranger can open the link, play to the end, and nothing breaks.

---

## Risks and How to Handle Them

| Risk | Mitigation |
| --- | --- |
| Scope creep | Stick to 3–5 levels; add a "nice to have" list and ignore it until Step 10 |
| Art takes too long | Use a limited palette, kitbash environments, and reuse pieces |
| Character animation is hard | Start with Mixamo-style base animations and adapt them in Blender |
| Physics bugs | Keep collisions simple (boxes and capsules); log and visualize colliders |
| Performance on weak devices | Profile early, use instancing, and keep a low-quality preset |
| Companion AI gets stuck | Use simple waypoints plus a teleport fallback |

---

## Suggested Timeline (Solo, Part-time)

| Steps | Focus | Estimate |
| --- | --- | --- |
| 0–1 | Foundation and player feel | 1–2 weeks |
| 2–3 | Level pipeline and core mechanics | 2 weeks |
| 4–5 | Companion and enemies | 2–3 weeks |
| 6 | Puzzles and first playable | 2–3 weeks |
| 7 | Art and atmosphere | 4–6 weeks |
| 8–9 | Audio, story, and UI | 2–3 weeks |
| 10 | Polish and release | 2 weeks |

---

## Progress Overview

| Step | Focus | Status |
| --- | --- | --- |
| 0 | Project foundation | ⬜ |
| 1 | Grey-box player | ⬜ |
| 2 | Level pipeline | ⬜ |
| 3 | Core mechanics | ⬜ |
| 4 | Companion | ⬜ |
| 5 | Enemies and stealth | ⬜ |
| 6 | Puzzles and levels (first playable) | ⬜ |
| 7 | Art and atmosphere | ⬜ |
| 8 | Audio and story | ⬜ |
| 9 | Game flow and UI | ⬜ |
| 10 | Polish, testing, and release | ⬜ |