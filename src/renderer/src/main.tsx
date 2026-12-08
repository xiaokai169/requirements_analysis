import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles/index.css'

// 启动期错误直接输出到页面，便于定位白屏
window.addEventListener('error', (event) => {
  const box = document.createElement('pre')
  box.style.cssText = 'color:#f0546a;padding:16px;font-size:12px;white-space:pre-wrap'
  box.textContent = `运行错误：${event.message}\n${event.filename}:${event.lineno}`
  document.body.appendChild(box)
})
window.addEventListener('unhandledrejection', (event) => {
  const box = document.createElement('pre')
  box.style.cssText = 'color:#f0a24a;padding:16px;font-size:12px;white-space:pre-wrap'
  box.textContent = `未处理的 Promise 异常：${String((event.reason as Error)?.message ?? event.reason)}`
  document.body.appendChild(box)
})

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
