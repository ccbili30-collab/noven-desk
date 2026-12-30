import { app, BrowserWindow, dialog, session, shell } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { startStudio } from './backend/server.ts'

import { configureProfile, productName as name } from './backend/profile.ts'

const browserData = join(configureProfile(app.getPath('appData')), 'electron')
app.setName(name)
mkdirSync(browserData, { recursive: true })
app.setPath('userData', browserData)
app.setPath('sessionData', browserData)

let studio: Awaited<ReturnType<typeof startStudio>> | undefined
let window: BrowserWindow | undefined
let shuttingDown = false

async function show(): Promise<void> {
  if (!studio) return
  if (window) { window.show(); window.focus(); return }
  const mac = process.platform === 'darwin'
  const current = new BrowserWindow({
    width: 1440, height: 930, minWidth: 780, minHeight: 560, show: false, autoHideMenuBar: true, title: name,
    ...(mac && { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 12, y: 19 } }),
    icon: join(import.meta.dirname, '../assets/noven-icon.png'),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false },
  })
  window = current
  current.on('closed', () => { if (window === current) window = undefined })
  current.webContents.setWindowOpenHandler(({ url }) => {
    const site = URL.parse(url)
    if (site && site.origin !== studio?.origin && (site.protocol === 'https:' || site.protocol === 'http:') &&
      !site.username && !site.password && current.isFocused()) {
      // An embedded card can request a link. Only the author can approve handing it to the system.
      void dialog.showMessageBox(current, {
        message: '用浏览器打开这个网页？', detail: site.href, buttons: ['取消', '打开'], cancelId: 0, defaultId: 1,
      }).then(answer => { if (answer.response === 1) return shell.openExternal(site.href) }).catch(console.warn)
    }
    return { action: 'deny' }
  })
  current.webContents.on('will-navigate', (event, target) => {
    if (new URL(target).origin !== studio?.origin) event.preventDefault()
  })
  if (app.isPackaged || !process.argv.includes('--noven-background')) current.once('ready-to-show', () => current.show())
  await current.loadURL(studio.url)
}

async function launch(): Promise<void> {
  await app.whenReady()
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false))
  studio = await startStudio({
    web: join(import.meta.dirname, 'web'), trashItem: path => shell.trashItem(path),
    async selectProgram(preset) {
      if (!window) return
      const parent = window
      const picked = await dialog.showOpenDialog(parent, {
        title: preset ? '选择本机助手程序 · ' + preset : '选择本机助手说明文件',
        properties: ['openFile'], ...(!preset && { filters: [{ name: '助手说明', extensions: ['json'] }] }),
      })
      const file = picked.filePaths[0]
      if (picked.canceled || !file) return
      const answer = await dialog.showMessageBox(parent, {
        message: '信任并接入这个助手？',
        detail: file + '\n助手会以你的本机账户运行，可以执行本机命令。仅接入来源可信的程序和说明文件。',
        buttons: ['取消', '接入'], cancelId: 0, defaultId: 0,
      })
      if (answer.response === 1) return file
    },
    async pickDirectory() {
      if (!window) return
      const reply = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'] })
      return reply.canceled ? undefined : reply.filePaths[0]
    },
  })
  await show()
  app.on('activate', () => { void show() })
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { void show() })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
  app.on('before-quit', event => {
    if (!studio || shuttingDown) return
    event.preventDefault()
    shuttingDown = true
    void studio.close().finally(() => app.quit())
  })
  void launch().catch(error => {
    console.error('诺文启动失败', error)
    dialog.showErrorBox('诺文无法打开', error.message)
    app.quit()
  })
}
