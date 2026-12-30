/**
 * The command names shared by the sidebar, editors and embedded desk. A target
 * supplies its own operation and availability. Never hold a current path here.
 */
import type { IconName } from '../../controls/icons/index.tsx'
import { zh, en } from '../locales.ts'
import { copy } from '../window-copy.ts'
import { labels as engineering } from '../engineering/locales.ts'
import { words } from '../assistant/words.ts'

const chinese = document.documentElement.lang.startsWith('zh')
const t = chinese ? zh : en
const shell = chinese ? copy.zh : copy.en
const label = (a: string, b: string) => chinese ? a : b

export const actions = {
  showTree: ['folder',t['create.tree']],
  foldSide: ['side',shell.fold], expandSide: ['side',shell.expand],
  settings: ['settings',shell.settings], engineering: ['terminal',shell.engineering],
  newShelfDocument:['note',t['spatial.hall.newDoc']], newConversation:['compose',words.startThread], projectFilter:['alignL',label('筛选与排列','Filter and sort')], conversationDesk:['clock',label('对话','Chats')], chat: ['assistant',words.open], foldChat: ['assistant',words.fold], configure: ['assistant',t['create.configure']],
  addBot: ['plus',t['create.bot']], addWorld: ['plus',t['create.project']],
  pinWorld: ['pin',label('固定到前面','Pin project')], unpinWorld: ['pin',label('取消固定','Unpin project')],
  createProject: ['newProject',t['me.project.dialog.title']], me: ['person',t['nav.me']],
  editProfile: ['edit',t['me.profile.edit']], renameProject:['edit',t['me.home.renameLibrary']],
  removeProject:['side',t['me.home.removeLibrary']], trashProject:['trash',t['me.home.deleteLibrary'],true],
  projects: ['switcher',shell.projects], projectsRail: ['folder',shell.projects], selectFolder: ['folder',shell.open],
  search: ['search',label('搜索项目','Search project')], searchTree: ['search',t['spatial.tree.searchPlaceholder']],
  clear: ['x',label('清除搜索','Clear search')], fold: ['down',t['spatial.tree.collapse']], expand: ['right',t['spatial.tree.expand']],
  trash: ['trash',t['spatial.trash']], empty: ['purge',t['spatial.trash.empty'],true],
  purge: ['purge',t['spatial.trash.purge'],true], restore: ['undo',t['spatial.trash.restore']],
  unhide: ['undo',t['spatial.tree.unhide']], retry: ['retry',t['tree.retry']],
  dock:['grid',t['spatial.folder.dockToGrid']], backToPosition:['undo',label('返回之前的位置','Return to previous position')],
  addSticker: ['plus',t['spatial.empty.action']], pasteCopy:['copy',t['spatial.menu.paste']], pasteLink:['link',t['spatial.menu.pasteLink']],
  peekSky:['eye',label('展开欣赏天幕','Show full sky')], shrinkSky:['mini',label('收起天幕','Exit full sky')],
  changeSky:['pic',label('更换天幕','Change sky')], resetSky:['undo',label('恢复默认天幕','Restore default sky')],
  addAvatar:['person',label('添加头像','Add portrait')], changeAvatar:['person',label('更换头像','Change portrait')],
  viewAvatar:['full',label('查看大图','View full size')], removeAvatar:['x',label('去除头像','Remove portrait'),true],
  create: ['plus',t['nav.create']], theme: ['theme',t['spatial.hall.newTheme']],
  folder: ['folder',t['spatial.hall.newFolder']], note: ['note',t['spatial.hall.newDoc']],
  bringConversations: ['upload',label('带入已有项目与对话','Import existing projects and chats')],
  import: ['upload',t['canvas.start.import']], addDesk: ['plus',label('新建工作台','New workbench')],
  arrange: ['grid',t['spatial.desk.compose']], undo: ['undo',t['spatial.desk.undo']],
  save:['save',t['spatial.focus.save']], source:['code',t['spatial.focus.source']], preview:['eye',t['spatial.focus.preview']],
  downloadFile:['download',t['spatial.focus.download']],
  actualImage:['full',t['spatial.focus.actualSize']],fitImage:['mini',t['spatial.focus.fit']],
  crispImage:['grid',t['spatial.focus.pixelCrisp']],
  downloadDraft:['download',t['spatial.focus.downloadDraft']],
  retryLayout: ['retry',t['spatial.layout.retrySave']], exportLayout: ['download',t['spatial.layout.export']],
  undoMove: ['undo',label('撤销移动','Undo move')], undoResize: ['undo',label('撤销调整大小','Undo resize')],
  fit: ['layers',label('自由整理','Fit to rows')], reset: ['grid',label('恢复默认排布','Reset layout')],
  engineeringMenu: ['more',label('工程操作','Engineering options')],
  engineeringRefresh: ['refresh',engineering.refresh], copyDirectory:['copy',engineering.copy],
  newTree: ['plus',engineering.newTree], retryRun: ['retry',engineering.retry], closeRun: ['x',engineering.forget],
  runFile: ['play',engineering.startFile], stopFile:['stop',engineering.stop],
  openSource: ['edit',engineering.openSource], openRun:['terminal',engineering.openRun],
  completedRun: ['completedRun',engineering.openRun],
  previewRun: ['outside',engineering.launch],
  revealLive: ['floating',label('悬浮显示','Show in a floating window')],
  loadWarn: ['alert',label('负载较高','Elevated load')],
  loadHigh: ['alert',label('负载过高','Heavy load')],
  retryMedia: ['retry',label('无法播放，重试','Can’t play. Retry')],
  runPreview: ['play',label('在运行画面中打开','Open in live preview')],
  playPage: ['play',t['spatial.focus.run']], stopPage: ['stop', t['spatial.focus.stop']],
  stopAll: ['stop',label('全部停止','Stop all'),true], confirmStopAll: ['stop',label('确认全部停止','Confirm stop all'),true],
  documentDrafts: ['note',label('找回草稿','Recover document drafts')],
  running: ['pulse',label('运行中的贴纸','Running stickers')],
   refresh: ['refresh',t['spatial.refresh']],
  more: ['more',label('更多','More')], foldSky: ['up',label('收起天幕','Collapse canopy')],
  expandSky: ['down',label('展开天幕','Expand canopy')],
  open: ['arrow',t['ctx.open']], external: ['outside',t['spatial.menu.external']],
  stickerGroup: ['pic',label('贴纸外观','Sticker appearance')],
  deskGroup: ['grid',label('摆放与工作台','Placement and desks')],
  copyGroup: ['copy',label('复制与链接','Copy and link')],
  fileGroup: ['folder',label('管理原件','Manage original')],
  onDesk: ['aim',t['spatial.focusOnCanvas']], locate: ['aim',t['spatial.menu.locate']], float: ['floating',t['spatial.menu.float']],
  lock: ['pin',t['spatial.menu.lock']], unlock: ['pin',t['spatial.menu.unlock']],
  label: ['edit',t['spatial.menu.label']], resetLabel: ['undo',t['spatial.menu.resetLabel']],
  trialShow: ['eye',label('查看试放','View preview')],
  trialCompare: ['columns',label('对照原样','Compare original')],
  trialUse: ['check',label('采用这张卡面','Use this face')],
  trialNo: ['undo',label('不用','Decline')],
  cause: ['alert',label('查看原因','See cause')],
  resetFace: ['undo',t['spatial.menu.resetFace']],
  cover: ['pic',t['spatial.menu.cover']], clearCover: ['x',t['spatial.menu.clearCover']],
  reload: ['refresh',t['spatial.menu.reload']], connect: ['layers',t['spatial.tree.connect']],
  disconnect: ['layers',t['spatial.tree.disconnect']], placement: ['mini',t['spatial.tree.treeOnly']],
  showOriginal: ['grid',t['spatial.tree.showOriginal']], link: ['link',t['spatial.tree.addLink']],
  newLink: ['link',t['spatial.menu.newLink']], copy: ['copy',t['spatial.makeCopy']],
  clipboard: ['copy',t['spatial.menu.copy']], url: ['link',t['spatial.menu.copyUrl']],
  copyPath: ['copy',t['spatial.tree.copyPath']], quote: ['quote',t['spatial.sendToAi']],
  retarget:['link',t['spatial.link.retarget']], remove: ['x',t['spatial.link.remove'],true], discard: ['trash',t['spatial.trash.discard'],true],
  display: ['edit',t['spatial.tree.displayName']], room: ['theme',t['spatial.folder.promoteTheme']],
  demote: ['folder',t['spatial.folder.demoteTheme']], name: ['edit',t['spatial.tree.realName']],
  hide: ['mini',t['spatial.tree.hide']],
  full: ['full',t['common.fullscreen']], mini: ['mini',t['common.exitFullscreen']],
  close: ['x',shell.close], conversations: ['down',words.history], options: ['more',words.options],
  originals:['branch',words.originals], events:['clock',words.event],
  focus: ['full',words.focus], sideBySide: ['columns',words.sideBySide], back: ['left',words.back],
  floatChat: ['floating',words.floatChat], tuckChat:['rule',words.tuck], unfoldChat:['assistant',words.unfold],
  folderHere: ['folder',words.seeFolder], location: ['folder',words.showLocation], attach: ['paperclip',words.attach], detach: ['x',words.detach],
  nextHit:['down',words.nextHit],previousHit:['up',words.previousHit],endFind:['x',words.endFind],
  compareReply:['pin',words.compare],
  copyAnswer:['copy',words.copyAnswer], quoteAnswer:['quote',words.quoteAnswer],
  send: ['send',words.send], stop: ['stop',words.stop], queue: ['clock',words.queue],
  changeAgent: ['down',words.changeAgent], download: ['download',words.download],
} as const satisfies Record<string, readonly [IconName,string,boolean?]>

export type ActionName = keyof typeof actions
export function command(name:ActionName) {
  const [icon, text, danger = false] = actions[name]
  return { id:name, icon, label:text, danger }
}
