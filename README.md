# Little 2.5D Puzzle-Platformer

A small, cinematic side-scrolling puzzle-platformer built with three.js, inspired by the
atmosphere and companion-driven puzzles of *Planet of Lana*.

> **Status:** pre-production. The full development plan lives in
> [`docs/lana-style-game-plan.md`](docs/lana-style-game-plan.md).

---

## Concept

The player guides a young explorer and their animal companion through a painterly,
hand-crafted world. Progress comes from reading the environment, working with the
companion, and slipping past threats — never from fighting them. The camera sits in a
slightly angled perspective so the world reads as a 2.5D stage: flat enough for precise
platforming, deep enough for layered scenery and atmosphere.

## Design Pillars

1. **Cinematic atmosphere** — layered depth, soft lighting, fog, and a strong sense of place.
2. **Gentle puzzles** — simple, readable puzzles that rely on the player and the companion
   working together.
3. **Stealth over combat** — no fighting; hide, wait, distract, and run.
4. **Responsive movement** — tight, forgiving controls so the player never fights the game.

## Player Experience

- **Explore:** move through short, hand-built levels that teach one idea at a time.
- **Collaborate:** call, direct, and rely on the companion to reach places the player cannot.
- **Solve:** levers, doors, pressure plates, pushable crates, and companion-assisted routes.
- **Evade:** read patrol patterns, use cover and distractions, and recover from mistakes at
  the last checkpoint.

A session should feel calm and curious, with short spikes of tension during stealth
sections and a satisfying sense of momentum while traversing.

## Scope Target

| Item | Target |
| --- | --- |
| Levels | 3–5 short levels |
| Playtime | 20–30 minutes |
| Playable characters | 1 player + 1 AI companion |
| Enemy types | 1–2 |
| Puzzle types | 4–5 (lever/door, pressure plate, push crate, companion assist, stealth route) |
| Platforms | Desktop browser first; mobile later if time allows |

## Non-Goals

- Combat, weapons, or health systems.
- Online multiplayer, leaderboards, or procedural level generation.
- Large open worlds; levels stay small, authored, and linear-with-alternatives.
- Photo-realistic rendering; the target look is painterly and stylized.

## Success Criteria

The project succeeds when a new player can pick up the game, understand the controls
without a tutorial wall of text, and finish a short, atmospheric adventure where the
companion feels genuinely useful — with placeholder art replaced by a cohesive painterly
look and the whole experience running smoothly in a desktop browser.

---

## Tech Stack

The game targets the desktop browser (WebGL 2) and is built as a static site so it can be
deployed anywhere that serves files.

| Area | Choice | Notes |
| --- | --- | --- |
| Rendering | [three.js](https://threejs.org/) | Scene graph, perspective camera, materials, post-processing |
| Build and language | [Vite](https://vitejs.dev/) + TypeScript | Fast dev server with HMR; strict typing for game state |
| Physics | Custom AABB collision | 2D-plane movement with box colliders; no rigid-body engine |
| Audio | [Howler.js](https://howlerjs.com/) | Reliable cross-browser playback, volume groups, sprite support |
| Models and animation | Blender → glTF/GLB | Authored assets exported separately from simple collision shapes |
| 2D art and textures | Figma / Krita / Photoshop | Painterly textures, UI art, and reference boards |
| Version control | Git | Feature branches; `main` stays deployable |
| Hosting | itch.io (primary), Netlify (preview/CI) | Static build; itch.io for distribution, Netlify for shareable previews |

### Key Decisions

- **Custom AABB physics instead of a full engine.** The player is locked to a 2D plane
  (movement on X/Y only), so swept AABB collision against boxes is enough for platforms,
  walls, ceilings, and pushable crates. It keeps the simulation deterministic, easy to
  debug, and free of a large dependency. A physics engine such as Rapier remains a fallback
  if slopes, stacking, or ragdolls become necessary.
- **TypeScript everywhere.** Shared types for level data, entity state, and the event/signal
  system prevent whole classes of bugs as the codebase grows.
- **Assets are data, not code.** Visual meshes come from Blender as `.glb`; levels are
  authored as JSON (Step 2). Nothing gameplay-critical is baked into a model file.
- **Desktop-first.** Keyboard and gamepad input, mouse optional. Mobile/touch support is
  deferred and only attempted if the schedule allows.

### Conventions

- ES modules, `npm` for dependency management, one lockfile committed.
- TypeScript `strict` mode; avoid `any` in gameplay code.
- Evergreen desktop browsers (current Chrome, Firefox, Safari, Edge).
- Placeholder art is always grey-boxed first; final art swaps in without changing gameplay.

---

## Project Structure

The codebase is organized by responsibility rather than by scene, so gameplay logic stays
testable and the renderer stays swappable. The project is bootstrapped with this layout;
folders reserved for later steps carry a `.gitkeep` until their first module lands.

```
lana-3js/
├── index.html               # Vite entry document
├── vite.config.ts           # relative base path for itch.io/Netlify hosting
├── public/                  # static files served as-is by Vite
│   ├── models/              # Blender-exported .glb characters, props, kit pieces
│   ├── textures/            # painterly textures, foliage cards, UI art
│   └── audio/               # music, ambience, and sound effects
├── scripts/
│   └── generate-placeholder-assets.mjs  # regenerates the Step 0 grey-box fixtures
├── src/
│   ├── core/                # runtime plumbing, no game rules
│   │   ├── loop.ts          # fixed-timestep game loop
│   │   ├── renderer.ts      # WebGL renderer, resize, pixel ratio
│   │   ├── camera.ts        # angled 2.5D camera rig and free-fly debug camera
│   │   ├── input.ts         # keyboard/gamepad action mapping
│   │   ├── assets.ts        # GLTF/texture/audio loader with progress
│   │   └── debug-draw.ts    # collider visualization
│   ├── entities/            # player, companion, enemies, interactables
│   ├── systems/             # physics, triggers/puzzles, AI, checkpoints, save/load
│   ├── levels/              # level JSON files and the level loader
│   ├── ui/                  # HUD, menus, dialogue
│   │   └── debug-panel.ts   # FPS/draw-call stats and debug toggles
│   ├── shaders/             # custom GLSL (toon, grass sway, fog, post-processing)
│   ├── styles.css           # page, loading overlay, and debug panel styles
│   └── main.ts              # entry point: boots core, registers systems, loads a level
├── docs/                    # design and planning documents
└── README.md
```

### Module boundaries

- **`core/`** depends on three.js (and Howler) only. It never imports gameplay modules, so the
  loop, camera, input, and audio stay reusable and easy to debug in isolation.
- **`systems/`** own cross-entity logic — collision and movement resolution, trigger graphs,
  AI, checkpoints, persistence. They define the interfaces that entities implement.
- **`entities/`** describe gameplay objects and their state (player, companion, enemies,
  levers, crates). They are updated by systems and do not own the game loop.
- **`levels/`** hold authored content only: spawn points, platforms, triggers, checkpoints, and
  collision data as JSON. Gameplay content is configured here, never hardcoded in entities.
- **`ui/`** reads game state through a narrow interface and sends commands back; it never
  mutates gameplay objects directly.
- **`shaders/`** are standalone GLSL modules consumed by materials in `core/` or `entities/`.
- **`main.ts`** is the single composition root. It constructs the runtime, registers systems,
  and loads the starting level; nothing else wires top-level dependencies.

### Naming

- Files and directories use `kebab-case` (e.g. `player-controller.ts`,
  `pressure-plate.ts`).
- Classes, types, and interfaces use `PascalCase`; functions and variables use `camelCase`.
- Constants use `SCREAMING_SNAKE_CASE`.
- Each module has one clear responsibility and one primary export; shared types live beside
  the system that owns them.

---

## Getting Started

### Requirements

- [Node.js](https://nodejs.org/) 20.19 or newer (Vite 8 requires it) and npm.

### Commands

```bash
npm install                   # install dependencies
npm run dev                   # dev server with HMR
npm run build                 # typecheck, then build the static site into dist/
npm run preview               # serve the production build locally
npm run typecheck             # TypeScript only, no build
npm run assets:placeholders   # regenerate the Step 0 grey-box fixtures
```

The build uses relative asset paths, so the contents of `dist/` can be uploaded to
itch.io or Netlify as-is.

### Current build

Step 0 renders a bobbing, rotating grey cube on a checkerboard floor to prove the
renderer, fixed-timestep loop, asset pipeline, input manager, and debug panel are wired
up. The level pipeline in Step 2 will replace this scaffold with authored content.

### Controls

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Move | `A` / `D` or `←` / `→` | Left stick or D-pad |
| Move up / down | `W` / `S` or `↑` / `↓` | Left stick or D-pad |
| Jump | `Space` | A |
| Crouch | `Shift` | LB |
| Interact | `E` | X |
| Call companion / distract | `C` | Y |
| Sprint | `Shift` | RT |
| Respawn | `R` | Back |
| Pause | `Esc` | Start |
| Toggle debug panel | `F3` | — |
| Toggle free-fly camera | `F4` | — |

Free-fly uses the same movement actions plus `Q`/`E` to descend/ascend, `Shift` to boost,
and click-drag to look (pointer lock is requested on drag where the browser allows it).
`Esc` releases pointer lock and restores the gameplay camera; `F4` or the debug-panel
checkbox toggles free-fly. This is a debugging tool only.

Bindings are semantic actions defined in `src/core/input.ts`; `InputManager.setBindings()`
can remap them later without touching gameplay code.

### Placeholder assets

`public/models/test-cube.glb`, `public/textures/test-checker.png`, and
`public/audio/test-blip.wav` are generated fixtures, not final art. They exist to exercise
the GLTF, texture, and audio paths of the asset loader, and should be removed once real
assets arrive.
