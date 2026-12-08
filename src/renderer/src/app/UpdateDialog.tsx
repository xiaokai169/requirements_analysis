import { ArrowDownToLine, CheckCircle2, Loader2, RefreshCw, X } from 'lucide-react'
import { useUpdateStore } from '../stores/updateStore'

function formatSize(bytes: number): string {
  if (!bytes) return '未知大小'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`
}

/** 更新面板：检查结果、更新说明、下载进度与安装入口 */
export default function UpdateDialog(): JSX.Element | null {
  const dialogOpen = useUpdateStore((s) => s.dialogOpen)
  const status = useUpdateStore((s) => s.status)
  const info = useUpdateStore((s) => s.info)
  const progress = useUpdateStore((s) => s.progress)
  const error = useUpdateStore((s) => s.error)
  const closeDialog = useUpdateStore((s) => s.closeDialog)
  const check = useUpdateStore((s) => s.check)
  const download = useUpdateStore((s) => s.download)
  const install = useUpdateStore((s) => s.install)

  if (!dialogOpen) return null

  const percent =
    progress.total > 0 ? Math.min(100, Math.round((progress.received / progress.total) * 100)) : 0

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6" onClick={closeDialog}>
      <div
        className="w-full max-w-[520px] overflow-hidden rounded-xl border border-line bg-surface shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div className="flex items-center gap-2">
            <RefreshCw size={14} className="text-accent" />
            <span className="text-[13px] font-medium text-content">软件更新</span>
          </div>
          <button
            className="rounded p-1 text-content-muted hover:bg-surface-muted hover:text-content"
            onClick={closeDialog}
          >
            <X size={14} />
          </button>
        </div>

        <div className="px-4 py-4">
          {status === 'checking' && (
            <div className="flex items-center gap-2 py-6 text-[12px] text-content-muted">
              <Loader2 size={14} className="animate-spin" />
              正在检查更新……
            </div>
          )}

          {status === 'latest' && info && (
            <div className="flex items-center gap-2 py-6 text-[12px] text-success">
              <CheckCircle2 size={15} />
              当前已是最新版本 v{info.currentVersion}
            </div>
          )}

          {(status === 'available' || status === 'downloading' || status === 'downloaded') && info && (
            <>
              <div className="flex items-baseline gap-2">
                <span className="text-[15px] font-semibold text-content">v{info.latestVersion}</span>
                {info.hasUpdate && (
                  <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] text-accent">
                    当前 v{info.currentVersion}
                  </span>
                )}
                {info.assetSize ? (
                  <span className="text-[10px] text-content-muted">{formatSize(info.assetSize)}</span>
                ) : null}
              </div>

              {info.notes?.trim() && (
                <div className="mt-2 max-h-[200px] overflow-y-auto whitespace-pre-wrap rounded-md border border-line bg-surface-muted px-3 py-2 text-[11px] leading-5 text-content-muted">
                  {info.notes}
                </div>
              )}

              {error && <p className="mt-2 text-[11px] text-danger">{error}</p>}

              {status === 'downloading' && (
                <div className="mt-3">
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
                    <div
                      className="h-full rounded-full bg-accent transition-all"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex justify-between text-[10px] text-content-muted">
                    <span>{percent}%</span>
                    <span>
                      {formatSize(progress.received)} / {formatSize(progress.total)}
                    </span>
                  </div>
                </div>
              )}
            </>
          )}

          {status === 'idle' && (
            <div className="py-4">
              <p className="text-[12px] text-content-muted">还没有检查到可用的更新。</p>
              {error && <p className="mt-2 text-[11px] text-danger">{error}</p>}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
          <button
            className="rounded-md border border-line px-3 py-1.5 text-[11px] text-content-muted hover:text-content"
            onClick={() => void check(true)}
            disabled={status === 'downloading'}
          >
            重新检查
          </button>

          {status === 'available' && (
            <button
              className="flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-[11px] font-medium text-white hover:opacity-90"
              onClick={() => void download()}
            >
              <ArrowDownToLine size={12} />
              下载并安装
            </button>
          )}

          {status === 'downloaded' && (
            <button
              className="flex items-center gap-1.5 rounded-md bg-success px-3 py-1.5 text-[11px] font-medium text-white hover:opacity-90"
              onClick={() => void install()}
            >
              <CheckCircle2 size={12} />
              立即安装并重启
            </button>
          )}

          {status === 'downloading' && (
            <button
              className="flex cursor-wait items-center gap-1.5 rounded-md bg-accent/70 px-3 py-1.5 text-[11px] font-medium text-white"
              disabled
            >
              <Loader2 size={12} className="animate-spin" />
              下载中
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
