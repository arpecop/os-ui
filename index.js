// Mac OS-styled window manager.
// Reads ./windows.json: menus + windows. Each window spawns a
// node-pty hosted in a blessed.terminal widget under classic Mac chrome.

const blessed = require('blessed');
const fs = require('fs');
const path = require('path');
const pty = require('node-pty');
const sr = require('./sprite-runtime');

try { sr.loadAll(); }
catch (e) {
  console.error('  Sprite assets missing. Run: npm run build-sprites');
  console.error('  (' + e.message + ')');
  process.exit(1);
}

// ---------- Config ----------
const CONFIG_PATH = path.join(__dirname, 'windows.json');
let config;
try { config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); }
catch (e) { console.error('  windows.json: ' + e.message); process.exit(1); }

const menus = config.menus || [
  { label: 'File',    items: [{ label: 'Quit', action: 'quit' }] },
  { label: 'Special', items: [{ label: 'About this Mac', action: 'about' }] },
];

// ---------- Screen ----------
const screen = blessed.screen({
  smartCSR: true,
  terminal: 'xterm-256color',
  fullUnicode: true,
  dockBorders: true,
});
screen.title = 'Mac OS WM';
screen.enableMouse();

// Coalesce rapid pty bursts (nvim, htop) into a single render per tick.
let renderPending = false;
function scheduleRender() {
  if (renderPending) return;
  renderPending = true;
  setImmediate(() => { renderPending = false; screen.render(); });
}

function inside(data, widget) {
  if (!widget || widget.hidden) return false;
  const l = widget.aleft, t = widget.atop;
  return data.x >= l && data.x < l + widget.width
      && data.y >= t && data.y < t + widget.height;
}

// ---------- Menu bar ----------
const menuLayout = []; // [{label, x, w, kind: 'apple'|'menu', idx}]
function buildMenuBarContent() {
  menuLayout.length = 0;
  let content = '  ';
  let x = 2;
  menuLayout.push({ label: '⌘', x, w: 1, kind: 'apple' });
  content += '⌘  ';
  x += 3;
  menus.forEach((m, idx) => {
    menuLayout.push({ label: m.label, x, w: m.label.length, kind: 'menu', idx });
    content += m.label + '  ';
    x += m.label.length + 2;
  });
  return content;
}

const menuBar = blessed.box({
  parent: screen, top: 0, left: 0, width: '100%', height: 1,
  tags: true,
  style: { bg: 'black', fg: 'white' },
  content: buildMenuBarContent(),
  clickable: true, mouse: true,
});
menuBar.on('click', (data) => {
  for (const e of menuLayout) {
    if (data.x >= e.x && data.x < e.x + e.w) {
      if (e.kind === 'apple') showAbout();
      else openDropdown(e.idx, e.x);
      return;
    }
  }
});

// ---------- Dropdown ----------
let activeDropdown = null;
function openDropdown(idx, x) {
  closeDropdown();
  const menu = menus[idx];
  if (!menu) return;
  const items = menu.items.map(i => i.label);
  const maxW = Math.max(...items.map(s => s.length));
  const dd = blessed.list({
    parent: screen, top: 1, left: x, width: maxW + 4, height: items.length + 2,
    border: { type: 'line' },
    style: {
      bg: 'white', fg: 'black',
      selected: { bg: 'black', fg: 'white' },
      border: { fg: 'black' },
    },
    keys: true, mouse: true, items,
  });
  dd.on('select', (_item, sel) => {
    closeDropdown();
    runAction(menu.items[sel]);
  });
  dd.key(['escape'], closeDropdown);
  dd.focus();
  activeDropdown = dd;
  screen.render();
}
function closeDropdown() {
  if (activeDropdown) {
    activeDropdown.destroy();
    activeDropdown = null;
    screen.render();
  }
}

// ---------- Actions ----------
function runAction(act) {
  switch (act.action) {
    case 'quit':         process.exit(0); break;
    case 'about':        showAbout(); break;
    case 'minimize-all': for (const w of [...openWindows]) minimizeWindow(w); break;
    case 'spawn':
      makeWindow({
        title: act.title || act.cmd,
        cmd: act.cmd,
        x: act.x || 10, y: act.y || 5,
        width: act.width || 80, height: act.height || 24,
        _spawned: true,
      });
      break;
  }
}

// ---------- Windows ----------
const STRIPE = '≡';
const CLOSE  = '□';
const MIN    = '□';
const openWindows = new Set();
const iconList = [];

function makeWindow(cfg) {
  const win = blessed.box({
    parent: screen,
    top: cfg.y, left: cfg.x,
    width: cfg.width, height: cfg.height,
    border: { type: 'line' },
    style: { bg: 'white', fg: 'black', border: { fg: 'black' } },
  });
  win._cfg = cfg;
  win._title = cfg.title;
  openWindows.add(win);

  const titleBar = blessed.box({
    parent: win, top: 0,
    left: cfg._spawned ? 3 : 1,
    right: 3, height: 1,
    style: { bg: 'white', fg: 'black' },
  });
  function paintTitle() {
    const innerW = titleBar.width | 0;
    if (innerW <= 0) return;
    const label = ' ' + cfg.title + ' ';
    const remaining = Math.max(0, innerW - label.length);
    const left = Math.floor(remaining / 2);
    const right = remaining - left;
    titleBar.setContent(STRIPE.repeat(left) + label + STRIPE.repeat(right));
  }
  paintTitle();

  // Minimize button only on spawned windows (those go to the Dock).
  if (cfg._spawned) {
    const minBtn = blessed.box({
      parent: win, top: 0, left: 1, width: 1, height: 1,
      style: { bg: 'white', fg: 'black' },
      content: MIN, clickable: true, mouse: true,
    });
    minBtn.on('click', () => minimizeWindow(win));
  }

  const closeBtn = blessed.box({
    parent: win, top: 0, right: 1, width: 1, height: 1,
    style: { bg: 'white', fg: 'black' },
    content: CLOSE, clickable: true, mouse: true,
  });
  closeBtn.on('click', () => closeWindow(win));

  const term = blessed.terminal({
    parent: win, top: 1, left: 1, right: 1, bottom: 1,
    border: 0,
    style: { fg: 'default', bg: 'default' },
    handler: (data) => { try { p && p.write(data); } catch (e) {} },
    cursorBlink: true,
  });

  const parts = cfg.cmd.match(/\S+/g) || ['true'];
  let p = null;
  try {
    p = pty.spawn(parts[0], parts.slice(1), {
      name: 'xterm-256color',
      cols: Math.max(20, cfg.width - 4),
      rows: Math.max(5, cfg.height - 3),
      cwd: process.env.HOME,
      env: process.env,
    });
    p.on('data', (data) => {
      try { term.term.write(data); screen.render(); } catch (e) {}
    });
    p.on('exit', (code) => {
      try {
        term.term.write('\r\n\r\n[ process exited (' + code + ') ]');
        screen.render();
      } catch (e) {}
    });
    win._pty = p;
  } catch (e) {
    try { term.term.write('\r\n  ✗ spawn failed: ' + e.message + '\r\n'); } catch (_) {}
    screen.render();
  }

  function raise() {
    try { win.setFront(); } catch (e) {}
    try { term.focus(); } catch (e) {}
    screen.render();
  }
  win.on('click', raise);
  term.on('click', raise);
  titleBar.on('click', raise);

  if (cfg.hidden) {
    win.hide();
  } else {
    setTimeout(raise, 50);
  }
  return win;
}

function closeWindow(win) {
  try { win._pty && win._pty.kill(); } catch (e) {}
  openWindows.delete(win);
  win.destroy();
  reflowDock();
  if (openWindows.size === 0 && iconList.length === 0) process.exit(0);
}

// ---------- Dock (horizontal row of minimized-window icons) ----------
const DOCK_ICON_W = 14;
const DOCK_ICON_H = 3;
const DOCK_GAP = 1;

function reflowDock() {
  iconList.forEach((entry, idx) => {
    entry.icon.position.bottom = 0;
    entry.icon.position.left = 2 + idx * (DOCK_ICON_W + DOCK_GAP);
    entry.icon.position.top = null;
    entry.icon.position.right = null;
  });
  screen.render();
}

function minimizeWindow(win) {
  if (win._cfg && win._cfg.destroy) { closeWindow(win); return; }
  if (win._minimized) return;
  win.hide();
  win._minimized = true;
  const slot = iconList.length;
  const title = (win._title || '').slice(0, DOCK_ICON_W - 4);
  const icon = blessed.box({
    parent: screen,
    bottom: 0,
    left: 2 + slot * (DOCK_ICON_W + DOCK_GAP),
    width: DOCK_ICON_W, height: DOCK_ICON_H,
    border: { type: 'line' },
    style: { bg: 'black', fg: 'white', border: { fg: 'white' } },
    content: ' ⎕ ' + title,
    clickable: true, mouse: true,
  });
  icon.on('click', () => restoreWindow(win, icon));
  iconList.push({ win, icon });
  icon.setFront();
  screen.render();
}

function restoreWindow(win, icon) {
  win.show();
  win._minimized = false;
  try { icon.destroy(); } catch (e) {}
  const idx = iconList.findIndex(i => i.icon === icon);
  if (idx >= 0) iconList.splice(idx, 1);
  reflowDock();
  try { win.setFront(); } catch (e) {}
}

// ---------- About panel ----------
let aboutPanel = null;
function makeAboutPanel() {
  aboutPanel = blessed.box({
    parent: screen, hidden: true,
    top: 'center', left: 'center',
    width: 50, height: 14,
    border: { type: 'line' },
    style: { bg: 'white', fg: 'black', border: { fg: 'black' } },
    tags: true, label: ' About this Mac ',
    clickable: true, mouse: true,
  });
  aboutPanel.on('click', closeAbout);
}
function showAbout() {
  if (!aboutPanel) makeAboutPanel();
  const innerW = 48;
  const c = sr.makeCanvas(innerW, 20);
  sr.fillRect(c, 0, 0, innerW, 20, 1);
  const apple = sr.sprites['apple'];
  sr.blit(c, apple, Math.floor((innerW - apple.w) / 2), 0);
  const draw = (text, y) => {
    const tw = sr.textWidth(text);
    sr.blitText(c, text, Math.max(0, Math.floor((innerW - tw) / 2)), y, { fg: 0 });
  };
  draw('MAC OS WM', 12);
  aboutPanel.setContent(sr.canvasToBlessed(c).join('\n'));
  aboutPanel.hidden = false;
  aboutPanel.setFront();
  screen.render();
}
function closeAbout() {
  if (aboutPanel && !aboutPanel.hidden) {
    aboutPanel.hidden = true;
    screen.render();
  }
}

// ---------- Spawn windows from config ----------
for (const cfg of config.windows || []) makeWindow(cfg);

// ---------- Global keys ----------
screen.key(['escape'], () => {
  if (activeDropdown) { closeDropdown(); return; }
  closeAbout();
});
screen.key(['C-q'], () => process.exit(0));

screen.render();
