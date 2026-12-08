import { create } from 'zustand'
import type { AppInfo, AppSettings } from '@shared/settings'
import { DEFAULT_SETTINGS } from '@shared/settings'

type ResolvedTheme = 'dark' | 'light'

interface SettingsState {
  settings: AppSettings
  info: AppInfo | null
  loaded: boolean
  resolvedTheme: ResolvedTheme
  load: () => Promise<void>
  update: (patch: Partial<AppSettings>) => Promise<void>
  applyTheme: () => void
}

function resolveTheme(mode: AppSettings['theme']): ResolvedTheme {
  if (mode === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return mode
}

export const useSettingsStore = create<SettingsState>()((set, get) => ({
  settings: DEFAULT_SETTINGS,
  info: null,
  loaded: false,
  resolvedTheme: 'dark',

  load: async () => {
    const [settings, info] = await Promise.all([
      window.agent.app.getSettings(),
      window.agent.app.getInfo()
    ])
    set({ settings, info, loaded: true, resolvedTheme: resolveTheme(settings.theme) })
    get().applyTheme()
  },

  update: async (patch) => {
    const next = await window.agent.app.updateSettings(patch)
    set({ settings: next, resolvedTheme: resolveTheme(next.theme) })
    get().applyTheme()
  },

  applyTheme: () => {
    const theme = resolveTheme(get().settings.theme)
    document.documentElement.dataset.theme = theme
    set({ resolvedTheme: theme })
  }
}))
