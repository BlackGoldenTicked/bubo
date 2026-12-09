# bubo App Icons

Two icon sets live here:

- `bubo.icns` / `bubo.iconset/` — the **bundle** icon that macOS and Windows read at
  install time. Tauri references them from `src-tauri/tauri.conf.json`.
- `../app-icons/` — the **runtime gallery** the appearance settings switch between.
- `logos/` — the untouched design exports. Not bundled; kept so the derived icons can be
  rebuilt.

## Bundle icon

`bubo.icns` is the packaged macOS app icon. `bubo.iconset/` keeps the source PNG sizes, and
`../../src-tauri/icons/icon.ico` is the generated Windows resource icon, which comes from
`bubo.iconset/icon_512x512@2x.png`.

The artwork is a dark rounded-square tile holding a glowing plush creature resting on a
dark cushion, inset to 824px of the 1024px canvas (about 80%), matching the transparent
padding used by bundled macOS app icons so it does not look oversized in the Dock.

The keyed artwork arrives as an opaque JPEG, so the tile is cut out with a matching
anti-aliased rounded-rect mask; regenerating it must keep the alpha channel, otherwise the
canvas corners turn into black squares in the Dock.

Keep documentation files outside `bubo.iconset/`; macOS icon tools expect the iconset
directory to contain only icon PNG assets.

| File                | Pixels |
| ------------------- | ------ |
| icon_16x16.png      | 16     |
| icon_16x16@2x.png   | 32     |
| icon_32x32.png      | 32     |
| icon_32x32@2x.png   | 64     |
| icon_128x128.png    | 128    |
| icon_128x128@2x.png | 256    |
| icon_256x256.png    | 256    |
| icon_256x256@2x.png | 512    |
| icon_512x512.png    | 512    |
| icon_512x512@2x.png | 1024   |

Background: dark tile with warm rim light; the canvas outside the tile is transparent.

To regenerate the Windows icon, run Tauri's icon generator against the 1024px PNG in a
temporary output directory, then retain its `icon.ico` at
`apps/desktop/src-tauri/icons/icon.ico`.

## Runtime gallery (`../app-icons/`)

The bundle icon is fixed at build time, but the app re-skins its own Dock icon at runtime
(设置 → 外观 → 应用图标). Those choices are plain PNGs plus thumbnails:

```
app-icons/<id>.png          applied through NSApplication.applicationIconImage
app-icons/thumbs/<id>.png   data URLs for the settings grid
```

`appearance.rs` reads the directory at runtime, so there is no manifest to update: dropping
a new PNG pair in is enough for a new option to appear, and the file name doubles as both
list order and label.

Every file is generated from `logos/` with the same treatment as the bundle icon: crop to
the tile, resize to 412px inside a 512px canvas, cut out with a 22% rounded-rect mask. The
exports have inconsistent corner radii, so the mask stays slightly tighter than the
artwork; a wider mask would leave background wedges behind the corners.

Persistence needs two writes, because macOS keeps the Dock icon and the bundle icon apart:

- `NSApplication.setApplicationIconImage` re-skins the running process only (Dock, ⌘-Tab). It is
  re-applied on every launch from `appearance.json` in the app config directory.
- `NSWorkspace.setIcon(_:forFile:)` pastes the same PNG onto the `.app` itself — the "Icon\r"
  custom icon Finder's Get Info writes — so the icon survives a quit and shows in Finder and
  Launchpad. That write leaves an extra file and Finder info inside the bundle, so
  `codesign -v` reports detritus afterwards; the app still launches, and an update replaces the
  bundle and drops the icon until the next launch re-bakes it.
