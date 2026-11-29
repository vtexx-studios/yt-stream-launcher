const { app, BrowserWindow, Tray, Menu, nativeImage } = require('electron');
const StreamProxyEngine = require('./proxy/engine');

// Video yavaşlamasını önlemek için UDP/QUIC protokolünü kapat ve TCP'ye zorla
app.commandLine.appendSwitch('disable-quic');
app.commandLine.appendSwitch('ignore-certificate-errors');

let mainWindow;
let tray = null;
let engine;
let isQuitting = false;
let alwaysOnTop = false;

function createTrayIcon() {
  const size = 16;
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - 7.5;
      const dy = y - 7.5;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const idx = (y * size + x) * 4;
      if (dist <= 6.5) {
        rgba[idx] = 239;     // Kırmızı
        rgba[idx + 1] = 68;
        rgba[idx + 2] = 68;
        rgba[idx + 3] = 255;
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
          checked: alwaysOnTop,
          click: (menuItem) => {
            alwaysOnTop = menuItem.checked;
            mainWindow.setAlwaysOnTop(alwaysOnTop);
          }
        },
        { label: 'Arka Plana Gizle (Sistem Tepsisi)', click: () => mainWindow.hide() }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 760,
    title: 'YT Stream Launcher',
    backgroundColor: '#0f0f0f',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  // Sadece bu uygulamanın trafiğini yerel DPI motoruna yönlendir (Windows ayarlarına dokunmaz)
  await mainWindow.webContents.session.setProxy({
    proxyRules: 'http=127.0.0.1:8899;https=127.0.0.1:8899'
  });

  buildAppMenu();
  mainWindow.loadURL('https://www.youtube.com');

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

app.whenReady().then(async () => {
  engine = new StreamProxyEngine();
  await engine.start();
  await createWindow();

  tray = new Tray(createTrayIcon());
  tray.setToolTip('YT Stream Launcher (Arka Planda Aktif)');
  tray.on('double-click', () => mainWindow.show());

  const trayMenu = Menu.buildFromTemplate([
    { label: 'Pencereyi Göster', click: () => mainWindow.show() },
    { type: 'separator' },
    {
      label: 'Tamamen Çıkış Yap',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(trayMenu);
});

app.on('before-quit', async () => {
  if (engine) await engine.stop();
});
