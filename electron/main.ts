import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fetchFundQuotes, fetchExchangeQuotes } from './quotes';

const DATA_FILE_NAME = 'lazy-investment-data.json';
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

/* --------------------------------- 窗口 --------------------------------- */

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'Lazy Investment',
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
  ipcMain.handle('data:load', async () => {
    try {
      return await fs.readFile(await dataFilePath(), 'utf-8');
    } catch {
      return null;
    }
  });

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
    const newFile = path.join(newDir, DATA_FILE_NAME);
    await writeSettings({ dataDir: newDir });
    // 迁移已有数据文件到新目录
    try {
      if (oldFile !== newFile) {
        const content = await fs.readFile(oldFile, 'utf-8');
        await fs.writeFile(newFile, content, 'utf-8');
      }
    } catch {
      /* 旧文件不存在时忽略 */
    }
    return newFile;
  });

  ipcMain.handle('data:exportJson', async (e, json: string, suggestedName?: string) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return false;
    const result = await dialog.showSaveDialog(win, {
      title: '导出 JSON 备份',
      defaultPath: suggestedName ?? `lazy-investment-backup-${new Date().toISOString().slice(0, 10)}.json`,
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

  ipcMain.handle('quotes:fetchFunds', async (_e, codes: string[]) =>
    fetchFundQuotes(Array.isArray(codes) ? codes : []),
  );

  ipcMain.handle('quotes:fetchExchange', async (_e, codes: string[]) =>
    fetchExchangeQuotes(Array.isArray(codes) ? codes : []),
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
