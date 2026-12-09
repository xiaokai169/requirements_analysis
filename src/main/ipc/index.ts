import { BrowserWindow, app, clipboard, dialog, ipcMain, shell, type SaveDialogOptions } from 'electron'
import { stat, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { IPC } from '@shared/ipc'
import { MAX_REFERENCE_FILES, REFERENCE_FILE_EXTENSIONS } from '@shared/constants'
import type { AppSettings } from '@shared/settings'
import type { RequirementAnalysis, RequirementInput } from '@shared/requirement/types'
import { settingsStore } from '../services/persistence'
import { clearHistory, getHistory, listHistory, removeHistory } from '../services/history'
import { checkForUpdate, downloadUpdate, installUpdate } from '../services/updater'
import {
  analyzeRequirement,
  applyChatRevision,
  cancelAnalysis,
  cancelChat,
  chatWithAnalysis,
  discardChatRevision,
  fetchModels,
  generatePrototype,
  generatePrototypeHtml,
  getConfigState,
  listUsage,
  openPrototypeHtml,
  removeProvider,
  saveProvider,
  setDefaultProvider,
  testProvider,
  testProviderDraft,
  updateAnalysis
} from '../services/ai'
function windowOf(event: Electron.IpcMainInvokeEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(event.sender)
}

function showSave(win: BrowserWindow | null, options: SaveDialogOptions) {
  return win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options)
}

export function registerIpc(): void {
  // ---------- 应用 ----------
  ipcMain.handle(IPC.appInfo, () => ({
    name: app.getName(),
    version: app.getVersion(),
    platform: process.platform,
    userDataPath: app.getPath('userData'),
    isDev: Boolean(process.env['ELECTRON_RENDERER_URL'])
  }))

  ipcMain.handle(IPC.settingsGet, () => settingsStore.get())

  ipcMain.handle(IPC.settingsUpdate, (_event, patch: Partial<AppSettings>) => settingsStore.update(patch))

  ipcMain.handle(IPC.appOpenPath, async (_event, path: string) => {
    await shell.openPath(path)
  })

  ipcMain.handle(IPC.copyText, (_event, text: string) => {
    clipboard.writeText(text)
  })

  // 界面缩放：限制在 80% - 150%，避免被异常值放大到不可用
  ipcMain.on(IPC.appSetZoom, (event, scale: number) => {
    const value = Number(scale)
    if (!Number.isFinite(value)) return
    event.sender.setZoomFactor(Math.min(1.5, Math.max(0.8, value)))
  })

  // ---------- 窗口 ----------
  ipcMain.on(IPC.windowMinimize, (event) => BrowserWindow.fromWebContents(event.sender)?.minimize())
  ipcMain.on(IPC.windowToggleMaximize, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  ipcMain.on(IPC.windowClose, (event) => BrowserWindow.fromWebContents(event.sender)?.close())
  ipcMain.handle(IPC.windowIsMaximized, (event) => windowOf(event)?.isMaximized() ?? false)

  // ---------- AI 配置 ----------
  ipcMain.handle(IPC.aiConfigGet, () => getConfigState())
  ipcMain.handle(IPC.aiProviderSave, (_event, payload) => saveProvider(payload))
  ipcMain.handle(IPC.aiProviderRemove, (_event, id: string) => removeProvider(id))
  ipcMain.handle(IPC.aiProviderSetDefault, (_event, id: string) => setDefaultProvider(id))
  ipcMain.handle(IPC.aiProviderTest, (_event, id: string) => testProvider(id))
  ipcMain.handle(IPC.aiProviderTestDraft, (_event, payload) => testProviderDraft(payload))
  ipcMain.handle(IPC.aiProviderFetchModels, (_event, id: string) => fetchModels(id))
  ipcMain.handle(IPC.aiUsageList, () => listUsage())

  // ---------- 需求分析 ----------
  ipcMain.handle(IPC.analyze, (event, input: RequirementInput, requestId: string) => {
    analyzeRequirement(input, requestId, event.sender).catch((error) => {
      console.error('[analyze] 执行失败', error)
    })
    return { started: true }
  })

  // 手动编辑分析结果：重新校验并重渲染文档
  ipcMain.handle(IPC.analysisUpdate, (_event, recordId: string, analysis: RequirementAnalysis) =>
    updateAnalysis(recordId, analysis)
  )

  ipcMain.on(IPC.analyzeCancel, (_event, requestId: string) => cancelAnalysis(requestId))

  ipcMain.handle(IPC.chat, (event, request, requestId: string) => {
    chatWithAnalysis(request, requestId, event.sender).catch((error) => {
      console.error('[chat] 执行失败', error)
    })
    return { started: true }
  })

  ipcMain.on(IPC.chatCancel, (_event, requestId: string) => cancelChat(requestId))

  // 对话改动：确认后写入文档，放弃则保持原样
  ipcMain.handle(IPC.chatRevisionApply, (_event, recordId: string, messageId: string) =>
    applyChatRevision(recordId, messageId)
  )
  ipcMain.handle(IPC.chatRevisionDiscard, (_event, recordId: string, messageId: string) =>
    discardChatRevision(recordId, messageId)
  )

  // ---------- 原型说明：基于已确认的分析生成页面说明 ----------
  ipcMain.handle(IPC.prototypeGenerate, (_event, recordId: string) => generatePrototype(recordId))

  // ---------- HTML 原型：生成单文件页面，可用默认浏览器打开 ----------
  ipcMain.handle(IPC.prototypeGenerateHtml, (_event, recordId: string) =>
    generatePrototypeHtml(recordId)
  )
  ipcMain.handle(IPC.prototypeOpenHtml, (_event, recordId: string) => openPrototypeHtml(recordId))

  // ---------- 应用更新：检查 GitHub Releases、下载、安装 ----------
  ipcMain.handle(IPC.updateCheck, () => checkForUpdate())

  ipcMain.handle(IPC.updateDownload, (event) =>
    downloadUpdate((payload) => {
      if (!event.sender.isDestroyed()) event.sender.send(IPC.updateEvent, payload)
    })
  )

  ipcMain.handle(IPC.updateInstall, () => installUpdate())

  // ---------- 已有项目：仅选择目录，代码在分析时才读取 ----------
  ipcMain.handle(IPC.projectPickDirectory, async (event) => {
    const win = windowOf(event)
    const options: Electron.OpenDialogOptions = {
      title: '选择项目根目录',
      properties: ['openDirectory'],
      buttonLabel: '添加此目录'
    }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  // ---------- 参考文件：仅选择并记录路径，内容在分析时才读取 ----------
  ipcMain.handle(IPC.referencePickFiles, async (event) => {
    const win = windowOf(event)
    const options: Electron.OpenDialogOptions = {
      title: '选择参考文件（Excel / CSV / 文本）',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '表格与文本', extensions: [...REFERENCE_FILE_EXTENSIONS] },
        { name: '全部文件', extensions: ['*'] }
      ]
    }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return []

    const files: Array<{ path: string; name: string; size: number }> = []
    for (const filePath of result.filePaths.slice(0, MAX_REFERENCE_FILES)) {
      try {
        const info = await stat(filePath)
        if (!info.isFile()) continue
        files.push({ path: filePath, name: basename(filePath), size: info.size })
      } catch {
        // 单个文件读取失败不影响其他文件
      }
    }
    return files
  })

  // ---------- 历史记录 ----------
  ipcMain.handle(IPC.historyList, () => listHistory())
  ipcMain.handle(IPC.historyGet, (_event, id: string) => getHistory(id))
  ipcMain.handle(IPC.historyRemove, (_event, id: string) => removeHistory(id))
  ipcMain.handle(IPC.historyClear, () => clearHistory())

  // ---------- 导出 ----------
  ipcMain.handle(
    IPC.exportFile,
    async (event, content: string, defaultName: string, filters: Array<{ name: string; extensions: string[] }>) => {
      const result = await showSave(windowOf(event), {
        title: '导出文件',
        defaultPath: defaultName,
        filters
      })
      if (result.canceled || !result.filePath) return null
      // 带 BOM 的 CSV 已在内容中处理，这里统一按 UTF-8 写入
      await writeFile(result.filePath, content, 'utf-8')
      return { path: result.filePath }
    }
  )
}
