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
