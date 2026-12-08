import { BrowserWindow, Menu, screen, shell } from 'electron'
import { join } from 'node:path'
import { IPC } from '@shared/ipc'
import { settingsStore } from '../services/persistence'

let mainWindow: BrowserWindow | null = null

export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}

/** 校验窗口位置是否仍在可见屏幕内，避免恢复后跑到屏幕外 */
function normalizeBounds(bounds: { x?: number; y?: number; width: number; height: number }) {
  const width = Math.max(bounds.width, 1200)
  const height = Math.max(bounds.height, 800)
  if (bounds.x === undefined || bounds.y === undefined) return { width, height }

  const visible = screen.getAllDisplays().some((display) => {
    const area = display.workArea
    return (
      bounds.x! < area.x + area.width &&
      bounds.x! + width > area.x &&
      bounds.y! < area.y + area.height &&
      bounds.y! + height > area.y
    )
  })
  return visible ? { x: bounds.x, y: bounds.y, width, height } : { width, height }
}

export function createMainWindow(): BrowserWindow {
  const settings = settingsStore.get()
  const saved = settings.windowBounds
  const bounds = saved ? normalizeBounds(saved) : { width: 1440, height: 900 }

  const win = new BrowserWindow({
    ...bounds,
    minWidth: 1200,
    minHeight: 800,
    show: false,
    frame: false,
    backgroundColor: '#141517',
    title: 'DiagramMind',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  if (saved?.maximized) win.maximize()

  // 应用界面缩放：老配置没有该字段时用 1.15，保证文字默认更大
  const zoom = Number(settings.uiScale ?? 1.15)
  if (Number.isFinite(zoom) && zoom > 0) {
    win.webContents.setZoomFactor(Math.min(1.5, Math.max(0.8, zoom)))
  }

  win.once('ready-to-show', () => win.show())

  win.on('maximize', () => win.webContents.send(IPC.windowMaximizedChanged, true))
  win.on('unmaximize', () => win.webContents.send(IPC.windowMaximizedChanged, false))

  // 开发期把渲染进程日志转发到主进程终端，便于排查白屏
  if (process.env['ELECTRON_RENDERER_URL']) {
    win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
      console.log(`[renderer:${level}] ${message} (${sourceId}:${line})`)
    })
  }
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('[renderer] 渲染进程退出', details)
  })

  // 外链统一交给系统浏览器，禁止应用内打开
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })

  win.on('close', () => {
    const isMaximized = win.isMaximized()
    const current = win.isMaximized() ? win.getNormalBounds() : win.getBounds()
    settingsStore.update({
      windowBounds: {
        x: current.x,
        y: current.y,
        width: current.width,
        height: current.height,
        maximized: isMaximized
      }
    })
  })

  win.on('closed', () => {
    mainWindow = null
  })

  // macOS 需要应用菜单才能使用复制粘贴等系统快捷键
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: 'appMenu' },
        { role: 'editMenu' },
        { role: 'viewMenu' },
        { role: 'windowMenu' }
      ])
    )
  } else {
    Menu.setApplicationMenu(null)
  }

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  mainWindow = win
  return win
}
