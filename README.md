# Hermes Cat

A small black cat that lounges on the top edge of the Hermes Desktop composer. It naps by default, wakes and opens its wardrobe on left click, purrs when you pet it with right click, and can be picked up and dropped back along the composer's top edge.

Hermes Desktop only (`desktop/plugin.js`), plain ESM, no build step. No Python/agent half, no tools, hooks, middleware or environment variables. UI labels are Simplified Chinese.

![Synthetic preview of Hermes Cat and its wardrobe](docs/preview.png)

*Synthetic fixture preview (`docs/preview.html`: fictional conversation, demonstration theme variables) — not a live screenshot. Real colours follow the active Hermes theme.*

![Nap, awake, happy and held poses for six sample outfits](docs/poses.png)

![All six matte coats in the same pose](docs/coats.png)

![Matte ink coats in light and dark themes](docs/ink.png)

![Resting, side nap, curled nap and stretch](docs/naps.png)

## Features

- **Placement**: a `chat.overlay` contribution positioned from the SDK's `useChatOverlay(56)` composer geometry; the plugin requests 56 px of clearance for the last message. When Hermes reports that the thread is scrolled up, only the ears peek over the edge. Hover or focus the ears to reveal the cat. No host markup is queried or restyled.
- **Naps by default**: eyes closed, no hover wake. At rest the cat moves from a loaf to a side nap, curls up and stretches. Reduced motion keeps the resting pose. While a reply is running (`busy`) it shows small `z` marks; typing in the composer twitches one ear through `chat.onActivity`.
- **Left click**: hops with happy eyes and a heart, wakes up, and opens the wardrobe. It naps again ~4.5 s after the wardrobe closes.
- **Right click**: pets the cat (nuzzle, two hearts, a short purr bubble) without opening the wardrobe; the wardrobe also has a pet button. Pet twice within 1.1 seconds to see the cat hide behind its paws.
- **Wardrobe**: 6 coat colours, 5 eye colours, 5 coat patterns, 5 collars, a nickname (24 chars), random outfit; Esc or outside click closes. A larger portrait previews changes instantly while the small cat reacts. In narrow windows the portrait hides and the options wrap.
- **Pick up and drop**: drag the cat — it is picked up (dangled, squinting, paws and tail swinging) and can only be dropped back on the composer's top edge, horizontally within the composer's width. The drop position (`pos.x`) persists.
- **Awake gaze**: while awake the pupils track the pointer and widen up close, and the head tilts gently via CSS variables; no React re-renders.
- **Accessibility & housekeeping**: `aria-label` / `aria-expanded` button, `role="dialog"` wardrobe, reduced-motion support (`prefers-reduced-motion`), one owned `<style>` tag with a reload-safe owner token, storage validated field by field.

## Install

From the Hermes plugin catalog (once listed):

```bash
hermes plugins install hermes-cat --enable
```

Manual install: copy `desktop/plugin.js` and `plugin.yaml` into `$HERMES_HOME/desktop-plugins/hermes-cat/` (folder name must equal the plugin id `hermes-cat`), then enable it in Hermes Desktop **Capabilities → Plugins** or run ⌘K → **Reload desktop plugins**.

## Storage & privacy

- Preferences are stored only through `ctx.storage` (`hermes.plugin.hermes-cat.pet` in the renderer's localStorage): nickname, coat/eye/pattern/collar, and the horizontal position `pos.x`.
- **Legacy migration**: when the new key has no value yet, the plugin reads the old key `hermes.plugin.cindy-pet.pet` (from earlier builds whose plugin id was `cindy-pet`) once, validates it and copies it to the new key. Nothing else is read from localStorage.
- No network requests, no telemetry, no credentials, no filesystem or shell access, no background processes, no self-updater. No host-DOM queries, `MutationObserver` or host events; the plugin never touches the app's own markup or styles. Its own stylesheet uses only `--ui-*` / `--dt-*` theme variables.
- Pointer/keyboard listeners and timers go through `ctx.addEventListener` / `ctx.setTimeout` and are cleaned up on dispose.

## Tests

Tests use jsdom, React and Testing Library from Hermes Desktop's `node_modules` (override the directory with `HERMES_DESKTOP`):

```bash
node --test tests/ui.test.cjs   # placement, wardrobe, petting, gaze/ear twitch, drag & drop clamp, nickname flip, storage migration, reload-safe styles
node tests/logic.test.mjs       # preference validation, luminance/mix, random outfit
node --check desktop/plugin.js
hermes plugins validate .
```

## Version history

- **1.3.0** — all six coats share the ink cat’s slim silhouette, pointed ears, folded paws, curled tail and matte finish.
- **1.2.0** — matte ink coat, crossed paws, softer lighting, four resting poses, independent leg motion, responsive eyes, nuzzling and shy expressions.
- **1.1.0** — redrawn cat, breathing anchored to the back, separate held paws, new coat patterns and accessories, live wardrobe portrait, compact narrow layout and a peek pose while reading older messages.

- **1.0.0** — first public release: plugin id renamed to `hermes-cat` (display name Hermes Cat) with one-time migration of the old `cindy-pet` storage key; catalog metadata in `plugin.yaml`.
- **0.5.0** — refined SVG and light/dark visibility, extra coat/eye/pattern/collar options, pointer gaze and typing ear twitch via `chat.onActivity`, right-click petting, drag inertia and snap-back, nickname flip near the right edge, wardrobe status capsule + reset.
- **0.4.1** — drop only on the composer's top edge (horizontally clamped to the composer width).
- **0.4.0** — display name Hermes Cat; picked-up drag pose; bigger click reaction.
- **0.3.0** — smaller (72×62), naps by default, click wakes, draggable with persisted position.
- **0.2.0** — moved to `chat.overlay` + `useChatOverlay`; nap pose rebuilt from the reference; wardrobe uses theme tokens, colour dots and chips, random outfit, Esc/outside close, reduced motion, storage validation.
- **0.1.0** — initial internal version.
