const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const DROBNE_URL = process.env.DROBNE_URL || 'http://127.0.0.1:8787';
const STATE_DIR = path.join(os.homedir(), '.local/share/drobne');
const BOUNDS_FILE = path.join(STATE_DIR, 'window-bounds.json');
const ICON_PATH = path.resolve(__dirname, '../assets/drobne.png');

app.setName('Drobne');
app.setPath('userData', path.join(STATE_DIR, 'desktop-data'));

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

let mainWindow = null;
let currentZoomFactor = 1;

function loadBounds() {
  try {
    const raw = JSON.parse(fs.readFileSync(BOUNDS_FILE, 'utf8'));
    if (raw && typeof raw.width === 'number' && typeof raw.height === 'number') {
      return raw;
    }
  } catch {
    // defaults
  }
  return { width: 1360, height: 880, zoomFactor: 1 };
}

function saveBounds(win) {
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    const bounds = win.getBounds();
    fs.writeFileSync(
      BOUNDS_FILE,
      JSON.stringify({ ...bounds, maximized: win.isMaximized(), zoomFactor: currentZoomFactor }),
      'utf8',
    );
  } catch {
    // ignore
  }
}

function isLocalUrl(url) {
  try {
    const parsed = new URL(url);
    const base = new URL(DROBNE_URL);
    return parsed.origin === base.origin;
  } catch {
    return false;
  }
}

function createWindow() {
  const saved = loadBounds();
  if (typeof saved.zoomFactor === 'number' && saved.zoomFactor >= 0.5 && saved.zoomFactor <= 2.5) {
    currentZoomFactor = saved.zoomFactor;
  }
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: saved.width,
    height: saved.height,
    x: typeof saved.x === 'number' ? saved.x : undefined,
    y: typeof saved.y === 'number' ? saved.y : undefined,
    minWidth: 420,
    minHeight: 540,
    title: 'Drobne',
    icon: ICON_PATH,
    backgroundColor: '#0b0c0e',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      spellcheck: true,
    },
  });

  if (saved.maximized) {
    mainWindow.maximize();
  }

  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow.webContents.setZoomFactor(currentZoomFactor);
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isLocalUrl(url)) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isLocalUrl(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  mainWindow.webContents.on('context-menu', (_event, params) => {
    const items = [];
    if (params.isEditable) {
      items.push(
        { label: 'Wytnij', role: 'cut', enabled: params.editFlags.canCut },
        { label: 'Kopiuj', role: 'copy', enabled: params.editFlags.canCopy },
        { label: 'Wklej', role: 'paste', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { label: 'Zaznacz wszystko', role: 'selectAll' },
      );
    } else if (params.selectionText) {
      items.push({ label: 'Kopiuj', role: 'copy' });
    }
    if (params.linkURL && !isLocalUrl(params.linkURL)) {
      if (items.length > 0) items.push({ type: 'separator' });
      items.push({
        label: 'Otwórz link w przeglądarce',
        click: () => shell.openExternal(params.linkURL),
      });
    }
    if (items.length > 0) {
      Menu.buildFromTemplate(items).popup({ window: mainWindow });
    }
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const mod = input.control || input.meta;
    if (input.key === 'F11') {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
      event.preventDefault();
    } else if (input.key === 'F5' || (mod && input.key.toLowerCase() === 'r')) {
      mainWindow.webContents.reload();
      event.preventDefault();
    } else if (input.key === 'F12' || (mod && input.shift && input.key.toLowerCase() === 'i')) {
      mainWindow.webContents.toggleDevTools();
      event.preventDefault();
    } else if (mod && (input.key === '+' || input.key === '=')) {
      currentZoomFactor = Math.min(2.5, Math.round((currentZoomFactor + 0.1) * 100) / 100);
      mainWindow.webContents.setZoomFactor(currentZoomFactor);
      saveBounds(mainWindow);
      event.preventDefault();
    } else if (mod && input.key === '-') {
      currentZoomFactor = Math.max(0.5, Math.round((currentZoomFactor - 0.1) * 100) / 100);
      mainWindow.webContents.setZoomFactor(currentZoomFactor);
      saveBounds(mainWindow);
      event.preventDefault();
    } else if (mod && input.key === '0') {
      currentZoomFactor = 1;
      mainWindow.webContents.setZoomFactor(currentZoomFactor);
      saveBounds(mainWindow);
      event.preventDefault();
    }
  });

  mainWindow.on('close', () => saveBounds(mainWindow));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(DROBNE_URL);
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  app.quit();
});
