# Tune It Up — Assets and Licenses

## Guitar headstock artwork

- File: `assets/guitar-headstock-source.png`
- Provided by the project owner. Used as the visual base for the guitar headstock; the cutout and separated string/knob layers are derived from it.
- No third-party trademark is reproduced. The "Tune it Up" script mark is a generic fictional mark.

## Acoustic guitar samples

- Library: **Meta Open Sound — Meta Steel Guitar v1.0.0**
- Source: https://github.com/facebookincubator/Meta-open-sound
- License: **CC0 1.0 Universal** (public domain dedication)
- Files used: `public/samples/acoustic/E2.ogg`, `A2.ogg`, `D3.ogg`, `G3.ogg`, `B3.ogg`, `E4.ogg`
- Modifications: extracted the six open-string notes from the released OGG pack; a single velocity layer per string; no other audio processing. Pitch shifting is applied at playback time.

## Audio synthesis

- The extreme-pitch fallback, snap, tick, creak, and reset strum are synthesized at runtime with the Web Audio API. No external samples are used for those effects.

## UI element

- 3D push-button style adapted from **Uiverse.io by mahiatlinux** — https://uiverse.io/mahiatlinux/tricky-quail-34
- MIT License, Copyright (c) elijahgummer (Elijah W Gummer), mahiatlinux (Maheswar Kumar)
- Adapted to vanilla HTML/CSS as `.ctl3d` for the five top-right control buttons; the original credit comment is kept in `index.html` and `src/style.css`.

## Icons

- Refresh CCW icon adapted from **Lucide Animated** — https://lucide-animated.com
- Author: dmytro (@pqoqubbw). MIT License. Source: https://github.com/pqoqubbw/icons
- Adapted to vanilla SVG + CSS (hover rotation) for the reset control; the original credit comment is kept in `index.html` and `src/style.css`.
- Settings icon: FilterVerticalIcon SVG provided by the project owner; adapted to a vanilla inline SVG for the settings control.
- Mute-state icon and pin-off-state icon: SVGs provided by the project owner; used inline for the mute / always-on-top toggles.

## Code

- Project code in `src/`, `src-tauri/src/`, and `tools/` was written for this project.
