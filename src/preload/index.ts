import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '@shared/ipc'
import type { RequirementAgentApi } from '@shared/ipc'

/** 订阅类工具：返回取消订阅函数 */
function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: RequirementAgentApi = {
  app: {
    getInfo: () => ipcRenderer.invoke(IPC.appInfo),
    getSettings: () => ipcRenderer.invoke(IPC.settingsGet),
    updateSettings: (patch) => ipcRenderer.invoke(IPC.settingsUpdate, patch),
    openPath: (path) => ipcRenderer.invoke(IPC.appOpenPath, path),
    copyText: (text) => ipcRenderer.invoke(IPC.copyText, text),
    setZoom: (scale) => ipcRenderer.send(IPC.appSetZoom, scale)
  },
  window: {
    minimize: () => ipcRenderer.send(IPC.windowMinimize),
    toggleMaximize: () => ipcRenderer.send(IPC.windowToggleMaximize),
    close: () => ipcRenderer.send(IPC.windowClose),
    isMaximized: () => ipcRenderer.invoke(IPC.windowIsMaximized),
    onMaximizedChanged: (cb) => subscribe<boolean>(IPC.windowMaximizedChanged, cb)
  },
  aiConfig: {
    get: () => ipcRenderer.invoke(IPC.aiConfigGet),
    saveProvider: (payload) => ipcRenderer.invoke(IPC.aiProviderSave, payload),
    removeProvider: (id) => ipcRenderer.invoke(IPC.aiProviderRemove, id),
    setDefault: (id) => ipcRenderer.invoke(IPC.aiProviderSetDefault, id),
    test: (id) => ipcRenderer.invoke(IPC.aiProviderTest, id),
    testDraft: (payload) => ipcRenderer.invoke(IPC.aiProviderTestDraft, payload),
    fetchModels: (id) => ipcRenderer.invoke(IPC.aiProviderFetchModels, id),
    usage: () => ipcRenderer.invoke(IPC.aiUsageList)
  },
  requirement: {
    analyze: (input, requestId) => ipcRenderer.invoke(IPC.analyze, input, requestId),
    cancel: (requestId) => ipcRenderer.send(IPC.analyzeCancel, requestId),
    onEvent: (cb) => subscribe(IPC.analyzeEvent, cb),
    chat: (request, requestId) => ipcRenderer.invoke(IPC.chat, request, requestId),
    cancelChat: (requestId) => ipcRenderer.send(IPC.chatCancel, requestId),
    onChatEvent: (cb) => subscribe(IPC.chatEvent, cb),
    applyChatRevision: (recordId, messageId) =>
      ipcRenderer.invoke(IPC.chatRevisionApply, recordId, messageId),
    discardChatRevision: (recordId, messageId) =>
      ipcRenderer.invoke(IPC.chatRevisionDiscard, recordId, messageId),
    generatePrototype: (recordId) => ipcRenderer.invoke(IPC.prototypeGenerate, recordId),
    generatePrototypeHtml: (recordId) => ipcRenderer.invoke(IPC.prototypeGenerateHtml, recordId),
    openPrototypeHtml: (recordId) => ipcRenderer.invoke(IPC.prototypeOpenHtml, recordId),
    updateAnalysis: (recordId, analysis) => ipcRenderer.invoke(IPC.analysisUpdate, recordId, analysis)
  },
  project: {
    pickDirectory: () => ipcRenderer.invoke(IPC.projectPickDirectory)
  },
  reference: {
    pickFiles: () => ipcRenderer.invoke(IPC.referencePickFiles)
  },
  history: {
    list: () => ipcRenderer.invoke(IPC.historyList),
    get: (id) => ipcRenderer.invoke(IPC.historyGet, id),
    remove: (id) => ipcRenderer.invoke(IPC.historyRemove, id),
    clear: () => ipcRenderer.invoke(IPC.historyClear)
  },
  export: {
    text: (content, defaultName, filters) =>
      ipcRenderer.invoke(IPC.exportFile, content, defaultName, filters)
  },
  update: {
    check: () => ipcRenderer.invoke(IPC.updateCheck),
    download: () => ipcRenderer.invoke(IPC.updateDownload),
    install: () => ipcRenderer.invoke(IPC.updateInstall),
    onEvent: (cb) => subscribe(IPC.updateEvent, cb)
  }
}

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('agent', api)
} else {
  ;(globalThis as unknown as { agent: RequirementAgentApi }).agent = api
}
