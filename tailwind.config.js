/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // 语义化主题色，实际取值由 CSS 变量驱动
        surface: 'var(--dm-surface)',
        'surface-muted': 'var(--dm-surface-muted)',
        'surface-raised': 'var(--dm-surface-raised)',
        line: 'var(--dm-line)',
        'line-strong': 'var(--dm-line-strong)',
        content: 'var(--dm-content)',
        'content-muted': 'var(--dm-content-muted)',
        accent: 'var(--dm-accent)',
        'accent-soft': 'var(--dm-accent-soft)',
        danger: 'var(--dm-danger)',
        warning: 'var(--dm-warning)',
        success: 'var(--dm-success)'
      },
      fontFamily: {
        sans: ['Inter', 'HarmonyOS Sans SC', 'Microsoft YaHei', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Consolas', 'monospace']
      },
      borderRadius: {
        card: '10px'
      }
    }
  },
  plugins: []
}
