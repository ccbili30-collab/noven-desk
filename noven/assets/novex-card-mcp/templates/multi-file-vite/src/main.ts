import { getNovexStage, loadStageJsonStrict, saveStageJson, type NovexStageSnapshot } from './novexBridge'

const root = document.getElementById('app')!
root.style.cssText = [
  'display:flex',
  'flex-direction:column',
  'height:100dvh',
  'padding:calc(var(--nv-safe-top, 0px) + 16px) 16px calc(max(var(--nv-ime-bottom, 0px), var(--nv-safe-bottom, 0px)) + 16px)',
  'font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif',
  'background:var(--nv-canvas)',
  'color:var(--nv-primary-text)',
  'box-sizing:border-box',
  'gap:12px',
].join(';')

root.innerHTML = `
  <h2 id="title" style="margin:0;font-size:18px;">{{CARD_NAME}}</h2>
  <div id="info" style="font-size:13px;opacity:0.75;">正在连接 Novex 宿主…</div>
  <div style="display:flex;gap:8px;">
    <button id="saveBtn" style="padding:8px 14px;border-radius:10px;border:0;background:var(--nv-accent);color:var(--nv-surface);">测试按对话存档 +1</button>
    <button id="sayBtn" style="padding:8px 14px;border-radius:10px;border:1px solid var(--nv-divider);background:var(--nv-surface);color:inherit;">向宿主发消息</button>
  </div>
`

const titleEl = document.getElementById('title')!
const infoEl = document.getElementById('info')!
const saveBtn = document.getElementById('saveBtn')!
const sayBtn = document.getElementById('sayBtn')!

let count = 0

function render(snapshot?: NovexStageSnapshot) {
  const ctx = snapshot?.sessionContext
  if (ctx?.character?.name) titleEl.textContent = ctx.character.name
  infoEl.textContent = `对话：${snapshot?.sessionId || '独立预览'} · 用户：${ctx?.user?.name || '我'} · 存档计数：${count}`
}

async function boot() {
  const stage = getNovexStage()
  if (!stage) {
    render()
    return
  }
  stage.setStatusBarStyle('dark')
  try {
    const saved = await loadStageJsonStrict<{ count?: number }>('demo/counter')
    if (typeof saved?.count === 'number') count = saved.count
  } catch (err) {
    console.warn('[NovexCard] storage read failed, keeping defaults:', err)
  }
  stage.onUpdate((snap) => render(snap))
  render(stage.getState())
}

saveBtn.addEventListener('click', async () => {
  count += 1
  await saveStageJson('demo/counter', { count })
  render(getNovexStage()?.getState())
})

sayBtn.addEventListener('click', () => {
  getNovexStage()?.send('你好，这是来自多文件前端卡的一条测试消息。')
})

void boot()
