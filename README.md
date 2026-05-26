# os-ui

A classic Mac OS-styled window manager that runs entirely in a terminal. Each window hosts a real PTY (via `node-pty`) under `blessed.terminal`, wrapped in Mac-OS chrome — title-bar stripes, close/minimize boxes, an apple menu, and a dock for minimized windows.

![os-ui screenshot](screenshot.png)

## Requirements

- Node.js 18+
- A terminal with truecolor and Unicode support (most modern terminals are fine)
- Build toolchain for `node-pty` native bindings (`make`, a C++ compiler, Python)

## Install

```sh
npm install
npm run build-sprites   # generates the PNG sprites in ./sprites
```

## Run

```sh
npm start
```

## Configure

All windows, menus, and spawn commands live in `windows.json`.

```json
{
  "menus": [
    {
      "label": "File",
      "items": [
        { "label": "New Shell", "action": "spawn", "cmd": "bash", "title": "Shell",
          "x": 30, "y": 8, "width": 80, "height": 22 },
        { "label": "Quit",      "action": "quit" }
      ]
    }
  ],
  "windows": [
    { "title": "Processes", "cmd": "htop", "x": 2,  "y": 2, "width": 100, "height": 28 },
    { "title": "Shell",     "cmd": "bash", "x": 30, "y": 32, "width": 100, "height": 12 }
  ]
}
```

### Menu actions

| action         | effect                                                       |
| -------------- | ------------------------------------------------------------ |
| `quit`         | exits the WM                                                 |
| `about`        | opens the About panel                                        |
| `minimize-all` | minimizes every open window into the dock                    |
| `spawn`        | opens a new window running `cmd` (gets a minimize button)    |

### Window fields

| field      | meaning                                                            |
| ---------- | ------------------------------------------------------------------ |
| `title`    | shown in the title bar; also the lookup key for input targeting    |
| `cmd`      | command to run inside the PTY                                      |
| `x`, `y`   | top-left position (in cells)                                       |
| `width`/`height` | window size in cells                                         |
| `destroy`  | if `true`, the "minimize" button closes the window instead         |
| `hidden`   | start hidden                                                       |

## Controls

- **Click a window** — raises it to the front and focuses its PTY
- **Click □ (top-right)** — closes the window
- **Click □ (top-left, spawned windows only)** — minimizes to the dock
- **Click a dock icon** — restores that window
- **Apple menu (⌘)** — About panel
- **Esc** — close active dropdown / About panel
- **Ctrl-Q** — quit

## Project layout

```
index.js            window manager + event loop
sprite-runtime.js   sprite/canvas helpers used by the About panel
generate-sprites.js builds ./sprites PNGs from hand-authored bitmaps
windows.json        runtime config (menus + initial windows)
sprites/            generated PNG assets
```

## License

ISC
