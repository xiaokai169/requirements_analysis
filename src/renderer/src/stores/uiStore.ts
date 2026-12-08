import { create } from 'zustand'

export type ToastType = 'info' | 'success' | 'warning' | 'error'

export interface Toast {
  id: string
  type: ToastType
  message: string
  detail?: string
}

interface UIState {
  settingsOpen: boolean
  settingsSection: string
  toasts: Toast[]
  openSettings: (section?: string) => void
  closeSettings: () => void
  toast: (type: ToastType, message: string, detail?: string) => void
  dismissToast: (id: string) => void
}

export const useUIStore = create<UIState>()((set, get) => ({
  settingsOpen: false,
  settingsSection: 'general',
  toasts: [],

  openSettings: (section = 'general') => set({ settingsOpen: true, settingsSection: section }),
  closeSettings: () => set({ settingsOpen: false }),

  toast: (type, message, detail) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    set((s) => ({ toasts: [...s.toasts, { id, type, message, detail }].slice(-3) }))
    const ttl = type === 'error' ? 8000 : 2600
    setTimeout(() => get().dismissToast(id), ttl)
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
}))
