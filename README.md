<img src="assets/icon.svg" width="64" height="64" alt="">

# bonsai-demos

A small garden of abstract WebGL2 demos — grown from recursion, noise, and a little patience.

Built with [three.js r165](https://three.js.org) (WebGL2 only) and a custom HDR bloom
pipeline (linear scene pass → separable blur mip chain → ACES tone mapping).
No build step: open `index.html` and go.

## Demos

| scene | what it is |
|-------|------------|
| **bonsai** | a procedurally grown fractal tree — instanced branches with vertex-shader wind sway, leaf particles, seasons, and a regrowable seed |
| **waves** | a shader ocean: five traveling wave fields, pointer-driven ripples, sun specular, fog and a gradient dome |
| **nebula** | a three-armed spiral galaxy of 9,000 additive particles, a twinkling starfield and a glowing core |

## Controls

- drag to orbit · scroll to zoom
- `1` / `2` / `3` — switch demo
- `b` — toggle bloom · `f` — fullscreen
- panel sliders: wind, season, energy, hue, spin, palette
- **regrow** — reseed the generation

## GitHub Pages

Hosted at <https://gazhenko.github.io/bonsai-demos> from the `master` branch.
