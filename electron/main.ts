import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  fetchFundQuotes,
  fetchExchangeQuotes,
  fetchFundHistoryMetrics,
  fetchExchangeHistoryMetrics,
} from './quotes';

const DATA_FILE_NAME = 'dca-compass-data.json';
const LEGACY_DATA_FILE_NAME = 'lazy-investment-data.json';
const LEGACY_USER_DATA_DIRS = ['lazy-investment', 'Lazy Investment'];
const SETTINGS_FILE_NAME = 'settings.json';

interface Settings {
  dataDir?: string;
}

function settingsPath(): string {
  return path.join(app.getPath('userData'), SETTINGS_FILE_NAME);
}

async function readSettings(): Promise<Settings> {
  try {
    const raw = await fs.readFile(settingsPath(), 'utf-8');
    return JSON.parse(raw) as Settings;
  } catch {
    // 兼容从旧应用名（Lazy Investment）升级：自动继承旧 settings.json
    const appData = app.getPath('appData');
    for (const legacyDir of LEGACY_USER_DATA_DIRS) {
      const legacyPath = path.join(appData, legacyDir, SETTINGS_FILE_NAME);
      if (legacyPath === settingsPath()) continue;
      try {
        const raw = await fs.readFile(legacyPath, 'utf-8');
        const parsed = JSON.parse(raw) as Settings;
        await writeSettings(parsed).catch(() => {});
        return parsed;
      } catch {
        /* 尝试下一个候选目录 */
      }
    }
    return {};
  }
}

async function writeSettings(s: Settings): Promise<void> {
  await fs.mkdir(app.getPath('userData'), { recursive: true });
  await fs.writeFile(settingsPath(), JSON.stringify(s, null, 2), 'utf-8');
}

async function dataDir(): Promise<string> {
  const s = await readSettings();
  return s.dataDir && s.dataDir.length > 0 ? s.dataDir : app.getPath('userData');
}

async function dataFilePath(): Promise<string> {
  return path.join(await dataDir(), DATA_FILE_NAME);
}

async function readDataWithLegacyFallback(): Promise<string | null> {
  const s = await readSettings();
  const dir = s.dataDir && s.dataDir.length > 0 ? s.dataDir : app.getPath('userData');
  const candidates = [
    path.join(dir, DATA_FILE_NAME),
    path.join(dir, LEGACY_DATA_FILE_NAME),
  ];
  if (!s.dataDir) {
    const appData = app.getPath('appData');
    for (const legacyDir of LEGACY_USER_DATA_DIRS) {
      candidates.push(
        path.join(appData, legacyDir, DATA_FILE_NAME),
        path.join(appData, legacyDir, LEGACY_DATA_FILE_NAME),
      );
    }
  }
  const seen = new Set<string>();
  for (const file of candidates) {
    if (seen.has(file)) continue;
    seen.add(file);
    try {
      return await fs.readFile(file, 'utf-8');
    } catch {
      /* 继续检查下一个兼容路径 */
    }
  }
  return null;
}

/* --------------------------------- 窗口 --------------------------------- */

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'DCA Compass',
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const devUrl = process.env.ELECTRON_START_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

/* --------------------------------- IPC ---------------------------------- */

function registerIpc(): void {
  ipcMain.handle('data:load', async () => readDataWithLegacyFallback());

  ipcMain.handle('data:save', async (_e, json: string) => {
    const file = await dataFilePath();
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, json, 'utf-8');
    return true;
  });

  ipcMain.handle('data:getPath', async () => dataFilePath());

  ipcMain.handle('data:chooseDataDir', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return null;
    const result = await dialog.showOpenDialog(win, {
      title: '选择数据存储文件夹（可指向坚果云等同步目录）',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: await dataDir(),
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const newDir = result.filePaths[0];
    const oldFile = await dataFilePath();
    const existingContent = await readDataWithLegacyFallback();
    const newFile = path.join(newDir, DATA_FILE_NAME);
    await writeSettings({ dataDir: newDir });
    // 迁移已有数据文件到新目录（保留旧文件不动）
    try {
      if (oldFile !== newFile && existingContent !== null) {
        await fs.writeFile(newFile, existingContent, 'utf-8');
      }
    } catch {
      /* 写入失败时忽略 */
    }
    return newFile;
  });

  ipcMain.handle('data:exportJson', async (e, json: string, suggestedName?: string) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return false;
    const result = await dialog.showSaveDialog(win, {
      title: '导出 JSON 备份',
      defaultPath: suggestedName ?? `dca-compass-backup-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON 备份', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return false;
    await fs.writeFile(result.filePath, json, 'utf-8');
    return true;
  });

  ipcMain.handle('data:importJson', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return null;
    const result = await dialog.showOpenDialog(win, {
      title: '导入 JSON 备份',
      properties: ['openFile'],
      filters: [{ name: 'JSON 备份', extensions: ['json'] }],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const file = result.filePaths[0];
    const content = await fs.readFile(file, 'utf-8');
    return { fileName: path.basename(file), content };
  });

  ipcMain.handle('dialog:openEAccountFile', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return null;
    const result = await dialog.showOpenDialog(win, {
      title: '选择 E 账户导出文件',
      properties: ['openFile'],
      filters: [{ name: 'E 账户导出', extensions: ['xlsx', 'zip'] }],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const file = result.filePaths[0];
    const buf = await fs.readFile(file);
    return { fileName: path.basename(file), data: buf };
  });

  ipcMain.handle('quotes:fetchFunds', async (e, codes: string[]) =>
    fetchFundQuotes(Array.isArray(codes) ? codes : [], (ev) => {
      if (!e.sender.isDestroyed()) e.sender.send('quotes:progress', ev);
    }),
  );

  ipcMain.handle('quotes:fetchExchange', async (e, codes: string[]) =>
    fetchExchangeQuotes(Array.isArray(codes) ? codes : [], (ev) => {
      if (!e.sender.isDestroyed()) e.sender.send('quotes:progress', ev);
    }),
  );

  ipcMain.handle('quotes:fetchFundHistory', async (e, codes: string[]) =>
    fetchFundHistoryMetrics(Array.isArray(codes) ? codes : [], (ev) => {
      if (!e.sender.isDestroyed()) e.sender.send('quotes:progress', ev);
    }),
  );

  ipcMain.handle('quotes:fetchExchangeHistory', async (e, codes: string[]) =>
    fetchExchangeHistoryMetrics(Array.isArray(codes) ? codes : [], (ev) => {
      if (!e.sender.isDestroyed()) e.sender.send('quotes:progress', ev);
    }),
  );
}

/* --------------------------------- 启动 ---------------------------------- */

app.whenReady().then(() => {
  registerIpc();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
