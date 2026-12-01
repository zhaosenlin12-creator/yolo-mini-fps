// 零号码头桌面版：Electron 外壳。
//
// 为什么不直接用 file:// 打开构建产物：游戏里所有资源地址都是按站点根拼的
// （import.meta.env.BASE_URL），file:// 下全是绝对路径，模型和贴图会全部 404。
// 所以这里起一个本机静态服务（127.0.0.1 + 随机端口），浏览器访问的是 http，
// 路径规则和线上完全一致：同一份构建产物，线上线下表现一样。
//
// 渲染后端：默认走 ANGLE Vulkan（驱动并行编译着色器，启动快五倍），
// 并强制走高性能显卡（Chromium 的 --force_high_performance_gpu）。
// 菜单里可以切回 Direct3D11（要重启），方便驱动不支持 Vulkan 的机器。
const { app, BrowserWindow, Menu, shell, dialog } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

// ---- 配置 ----
const SETTINGS_FILE = path.join(app.getPath('userData'), 'settings.json');
const DEFAULT_SETTINGS = { backend: 'vulkan', boardApi: 'https://codebn.cn/zero-api', window: null };

let settings = loadSettings();

function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(s) {
  try {
    fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(s, null, 2));
  } catch (e) {
    console.warn('[desktop] 设置没存住', e);
  }
}

// ---- 静态服务 ----
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
};

// 打包后资源在 resources/dist，开发时用仓库里的 dist
const packagedDist = path.join(process.resourcesPath || '', 'dist');
const distDir = fs.existsSync(packagedDist) ? packagedDist : path.join(__dirname, '..', 'dist');

function serve(onReady) {
  const server = http.createServer((req, res) => {
    let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    // 排行榜地址：桌面版默认指到线上（官网反代出来的那个），改配置不用重新打包
    if (urlPath === '/board.config.json') {
      res.writeHead(200, { 'content-type': MIME['.json'], 'cache-control': 'no-store' });
      res.end(JSON.stringify({ api: settings.boardApi }));
      return;
    }
    // 桌面版的文件是固定的，不用 Service Worker 缓存（换版本时旧缓存会挡住新文件）。
    // 这里回一个空的脚本而不是 404：注册失败会在控制台报一条红字，看着像坏了
    if (urlPath.endsWith('/sw.js')) {
      res.writeHead(200, { 'content-type': MIME['.js'], 'cache-control': 'no-store' });
      res.end('// 桌面版不使用 Service Worker\n');
      return;
    }
    if (urlPath.endsWith('/')) urlPath += 'index.html';
    const file = path.join(distDir, path.normalize(urlPath).replace(/^([/\\])+/, ''));
    // 别让 ../ 跑出目录
    if (!file.startsWith(distDir)) {
      res.writeHead(403).end('forbidden');
      return;
    }
    fs.readFile(file, (err, buf) => {
      if (err) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('not found');
        return;
      }
      res.writeHead(200, {
        'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'cache-control': 'no-cache',
      });
      res.end(buf);
    });
  });
  server.listen(0, '127.0.0.1', () => {
    onReady(`http://127.0.0.1:${server.address().port}/`);
  });
  return server;
}

// ---- 启动参数：显卡与渲染后端要在 GPU 进程起来之前定下来 ----
// 放在模块顶层（app ready 之前）：等到 whenReady 再追加，GPU 进程可能已经按默认参数起好了，
// 追加的开关就不生效 —— 表现是着色器回到串行编译，启动要等二十多秒。
function applyGpuFlags() {
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
  app.commandLine.appendSwitch('force_high_performance_gpu');
  app.commandLine.appendSwitch('enable-gpu-rasterization');
  if (settings.backend === 'vulkan') {
    app.commandLine.appendSwitch('use-angle', 'vulkan');
  } else {
    app.commandLine.appendSwitch('use-angle', 'd3d11');
  }
}

// ---- 窗口 ----
let win = null;
let entryUrl = '';

const gpuLabel = () => (settings.backend === 'vulkan' ? 'Vulkan（启动快）' : 'Direct3D11（兼容）');

function createWindow() {
  const saved = settings.window || { width: 1440, height: 900 };
  win = new BrowserWindow({
    width: saved.width,
    height: saved.height,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#070b12',
    title: '零号码头 DOCK ZERO',
    autoHideMenuBar: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.loadURL(entryUrl);
  win.on('close', () => {
    if (win && !win.isDestroyed()) {
      const b = win.getNormalBounds();
      settings.window = { width: b.width, height: b.height };
      saveSettings(settings);
    }
  });
  // 外部链接交给系统浏览器，游戏窗口自己不做导航
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

function switchBackend(backend) {
  if (settings.backend === backend) return;
  settings.backend = backend;
  saveSettings(settings);
  dialog.showMessageBox(win, {
    type: 'info',
    title: '换渲染后端',
    message: '换渲染后端要重启游戏',
    detail: backend === 'vulkan'
      ? 'Vulkan：驱动并行编译着色器，启动快五倍。显卡驱动不支持时会自己退回 D3D11。'
      : 'Direct3D11：兼容性最好，但驱动会一个一个串行编译着色器，启动要多等二十多秒。',
    buttons: ['现在重启', '以后再说'],
    defaultId: 0,
    cancelId: 1,
  }).then(({ response }) => {
    if (response === 0) {
      app.relaunch();
      app.exit(0);
    }
  });
}

function buildMenu() {
  const template = [
    {
      label: '游戏',
      submenu: [
        { label: '重新开始', accelerator: 'CmdOrCtrl+R', click: () => win?.reload() },
        { label: '全屏', accelerator: 'F11', click: () => win?.setFullScreen(!win.isFullScreen()) },
        { type: 'separator' },
        { label: '退出', role: 'quit' },
      ],
    },
    {
      label: '设置',
      submenu: [
        { label: `渲染后端：${gpuLabel()}`, enabled: false },
        {
          label: '用 Vulkan 启动（启动快五倍）',
          type: 'radio',
          checked: settings.backend === 'vulkan',
          click: () => switchBackend('vulkan'),
        },
        {
          label: '用 Direct3D11 启动（兼容模式）',
          type: 'radio',
          checked: settings.backend === 'd3d11',
          click: () => switchBackend('d3d11'),
        },
      ],
    },
    {
      label: '关于',
      submenu: [
        {
          label: '关于零号码头',
          click: () => {
            dialog.showMessageBox(win, {
              type: 'info',
              title: '零号码头 DOCK ZERO',
              message: '零号码头 DOCK ZERO',
              detail: [
                '浏览器里的第一人称射击学习项目：一张码头地图、三个时段、五个区块的肃清循环。',
                '',
                `渲染后端：${gpuLabel()}`,
                `排行榜：${settings.boardApi}`,
                '',
                '源码：https://github.com/zhaosenlin12-creator/yolo-mini-fps',
              ].join('\n'),
              buttons: ['好'],
            });
          },
        },
        { label: '打开项目主页', click: () => shell.openExternal('https://codebn.cn/zero/') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---- 生命周期 ----
applyGpuFlags();

app.whenReady().then(() => {
  serve((url) => {
    entryUrl = url;
    createWindow();
    buildMenu();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
});

app.on('window-all-closed', () => app.quit());
