import { useEffect, useRef, useState } from 'react'
import { useSettingsStore } from '../../stores/settingsStore'

interface Props {
  code: string
  id: string
}

/** 将 Mermaid 源码渲染为 SVG，失败时回退展示源码；mermaid 按需加载避免拖慢启动 */
export default function MermaidView({ code, id }: Props): JSX.Element {
  const theme = useSettingsStore((s) => s.resolvedTheme)
  const [svg, setSvg] = useState('')
  const [error, setError] = useState('')
  const seq = useRef(0)

  useEffect(() => {
    let cancelled = false
    seq.current += 1
    const renderId = `mmd-${id.replace(/[^\w-]/g, '')}-${seq.current}`

    void (async () => {
      try {
        const { default: mermaid } = await import('mermaid')
        mermaid.initialize({
          startOnLoad: false,
          theme: theme === 'dark' ? 'dark' : 'default',
          securityLevel: 'loose',
          fontFamily: 'inherit'
        })
        const result = await mermaid.render(renderId, code)
        if (!cancelled) {
          setSvg(result.svg)
          setError('')
        }
      } catch (err) {
        if (!cancelled) {
          setSvg('')
          setError((err as Error)?.message ?? '图语法有误')
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [code, theme, id])

  if (error) {
    return (
      <div>
        <p className="mb-1.5 text-[11px] text-warning">图渲染失败：{error}</p>
        <pre className="max-h-[280px] overflow-auto rounded-md border border-line bg-surface-muted p-2.5 text-[11px] leading-5 text-content-muted">
          {code}
        </pre>
      </div>
    )
  }

  return <div className="mermaid-box" dangerouslySetInnerHTML={{ __html: svg }} />
}
