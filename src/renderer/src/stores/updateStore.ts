import { create } from 'zustand'
import type { UpdateEvent, UpdateInfo } from '@shared/update'
import { useUIStore } from './uiStore'

type UpdateStatus = 'idle' | 'checking' | 'available' | 'latest' | 'downloading' | 'downloaded'

interface UpdateState {
  status: UpdateStatus
  info: UpdateInfo | null
  progress: { received: number; total: number }
  error: string | null
  dialogOpen: boolean
  check: (manual?: boolean) => Promise<void>
  download: () => Promise<void>
  install: () => Promise<void>
  openDialog: () => void
  closeDialog: () => void
  handleEvent: (event: UpdateEvent) => void
}

export const useUpdateStore = create<UpdateState>()((set, get) => ({
  status: 'idle',
  info: null,
  progress: { received: 0, total: 0 },
  error: null,
  dialogOpen: false,

  check: async (manual = false) => {
    // 旧版 preload 没有该方法时直接跳过，避免整页崩溃
    if (typeof window.agent.update?.check !== 'function') return
    if (get().status === 'downloading') return

    if (manual) set({ status: 'checking', error: null })
    try {
      const result = await window.agent.update.check()
      if (!result.ok || !result.info) {
        set({ status: 'idle', error: result.error ?? '检查更新失败' })
        if (manual) useUIStore.getState().toast('error', '检查更新失败', result.error)
        return
      }

      const hasUpdate = result.info.hasUpdate
      set({ info: result.info, status: hasUpdate ? 'available' : 'latest', error: null })
      if (manual) {
        set({ dialogOpen: true })
        useUIStore
          .getState()
          .toast('info', hasUpdate ? `发现新版本 v${result.info.latestVersion}` : '当前已是最新版本')
      }
    } catch (error) {
      set({ status: 'idle', error: (error as Error).message })
      if (manual) useUIStore.getState().toast('error', '检查更新失败', (error as Error).message)
    }
  },

  download: async () => {
    if (typeof window.agent.update?.download !== 'function') return
    set({
      status: 'downloading',
      progress: { received: 0, total: get().info?.assetSize ?? 0 },
      error: null,
      dialogOpen: true
    })
    try {
      const result = await window.agent.update.download()
      if (!result.ok) set({ status: 'available', error: result.error ?? '下载失败' })
    } catch (error) {
      set({ status: 'available', error: (error as Error).message })
    }
  },

  install: async () => {
    if (typeof window.agent.update?.install !== 'function') return
    try {
      const result = await window.agent.update.install()
      if (!result.ok) useUIStore.getState().toast('error', '安装失败', result.error)
    } catch (error) {
      useUIStore.getState().toast('error', '安装失败', (error as Error).message)
    }
  },

  openDialog: () => set({ dialogOpen: true }),
  closeDialog: () => set({ dialogOpen: false }),

  handleEvent: (event) => {
    if (event.type === 'progress') {
      set({ status: 'downloading', progress: { received: event.received, total: event.total } })
      return
    }
    if (event.type === 'done') {
      set({ status: 'downloaded' })
      useUIStore.getState().toast('success', '安装包已下载，可以立即安装')
      return
    }
    set({ status: 'available', error: event.message })
    useUIStore.getState().toast('error', '下载更新失败', event.message)
  }
}))
