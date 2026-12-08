import type { RequirementAgentApi } from '@shared/ipc'

declare global {
  interface Window {
    agent: RequirementAgentApi
  }
}

export {}
