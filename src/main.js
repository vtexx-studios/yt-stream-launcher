const { app, BrowserWindow, session, Tray, Menu, nativeImage } = require('electron');
const StreamProxyEngine = require('./proxy/engine');

let mainWindow;
let tray = null;
let engine;
let isQuitting = false;
let isAlwaysOnTop = false;

// UDP/QUIC protokolünü kapatarak videoların TCP üzerinden kesintisiz akmasını sağla
app.commandLine.appendSwitch('disable-quic');

function createRedPlayIcon() {
  const size = 16;
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      if (x >= 1 && x <= 14 && y >= 2 && y <= 13) {
        rgba[idx] = 239;     // R
        rgba[idx + 1] = 68;  // G
        rgba[idx + 2] = 68;  // B
        rgba[idx + 3] = 255; // A
      } else {
        rgba[idx + 3] = 0;
      }
    }
  }
  return nativeImage.createFromBuffer(rgba, { width: size, height: size });
}

function buildAppMenu() {
  const template = [
    {
      label: 'Gezinme',
      submenu: [
        { label: 'Ana Sayfa', click: () => mainWindow.loadURL('https://www.youtube.com') },
        { label: 'Geri', accelerator: 'Alt+Left', click: () => mainWindow.webContents.goBack() },
        { label: 'İleri', accelerator: 'Alt+Right', click: () => mainWindow.webContents.goForward() },
        { label: 'Yenile', accelerator: 'F5', click: () => mainWindow.webContents.reload() }
      ]
    },
    {
      label: 'Pencere',
      submenu: [
        {
          label: 'Her Zaman Üstte (Mini Mod)',
          type: 'checkbox',
          checked: isAlwaysOnTop,
          click: (menuItem) => {
            isAlwaysOnTop = menuItem.checked;
            mainWindow.setAlwaysOnTop(isAlwaysOnTop);
          }
        },
        {
          label: 'Arka Plana Gizle (Sistem Tepsisi)',
          click: () => mainWindow.hide()
        }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function setupTray() {
  tray = new Tray(createRedPlayIcon());
  tray.setToolTip('YT-Stream Launcher');
  tray.on('double-click', () => mainWindow.show());

  const contextMenu = Menu.buildFromTemplate([
    { label: 'Oynatıcıyı Göster', click: () => mainWindow.show() },
    { label: 'Ana Sayfaya Dön', click: () => { mainWindow.show(); mainWindow.loadURL('https://www.youtube.com'); } },
    { type: 'separator' },
    {
      label: 'Tamamen Çıkış Yap',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(contextMenu);
}

app.whenReady().then(async () => {
  engine = new StreamProxyEngine();
  const proxyPort = await engine.start();

  // Sadece bu uygulamanın session'ını yerel motora bağla (Windows ayarları değişmez)
  await session.defaultSession.setProxy({
    proxyRules: `http://127.0.0.1:${proxyPort};https://127.0.0.1:${proxyPort}`
  });

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 760,
    title: 'YT-Stream Launcher',
    backgroundColor: '#0f0f0f',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false // Pencere gizlendiğinde müziğin/videonun durmasını önler
    }
  });

  buildAppMenu();
  setupTray();

  mainWindow.loadURL('https://www.youtube.com');

  // Dış bağlantıları da uygulama içinde veya güvenli şekilde aç
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    mainWindow.loadURL(url);
    return { action: 'deny' };
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
});

app.on('before-quit', async () => {
  if (engine) await engine.stop();
});
