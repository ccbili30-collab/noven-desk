const key = new URLSearchParams(location.hash.slice(1)).get('open')
const windowed = new URLSearchParams(location.search).get('preview') === 'canvas'
if (key) history.replaceState(null, '', windowed ? '/?preview=canvas' : '/')
const root = document.getElementById('root')
try {
  if (key) {
    const reply = await fetch('/api/open', { method: 'POST', headers: { 'X-Noven-Access': key } })
    const engineeringKey = reply.headers.get('X-Noven-Engineering')
    if (reply.ok && engineeringKey) {
      try { sessionStorage.setItem('noven.engineering', engineeringKey) } catch {}
    }
    if (!reply.ok) throw new Error('请用这次启动诺文时提供的完整地址重新打开。')
  }
  const status = await fetch('/api/studio')
  if (!status.ok) throw new Error('窗口连接已失效。请从诺文重新打开。')
  const state = await status.json()
  const initial = state.preview && new URLSearchParams(location.search).get('compare') === 'initial'
  if (initial) document.documentElement.dataset.initialPreview = ''
  if (windowed && state.preview) {
    document.documentElement.dataset.windowPreview = ''
    state.directoryPicker = false
  }
  const sheet = document.createElement('link')
  sheet.rel = 'stylesheet'
  sheet.href = initial ? '/initial.css' : '/studio.css'
  document.head.append(sheet)
  const { mount } = await import(initial ? '/initial.js' : '/studio.js')
  mount(root, state)
} catch (error) {
  if(window.parent!==window)window.parent.postMessage({kind:'noven-failed'},'*')
  root.textContent = error instanceof Error ? error.message : '工作台未能打开。'
}
