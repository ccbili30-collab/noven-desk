/* [设计意图] 只把按钮交给窗口。对齐、拖放、撤销和切换手感仍由工作台维护。
 * 发布变化后的工具状态，回来的命令要再核对项目、房间和当前页，不让先前的菜单作用于别的桌面。
 * 页签多时只滚动标签，保持文字字号和落点。只在用户实际切页时跟随选中位置。 */
let lastTools = '', activeTab = null, activePlayers = 0;
function reportTools() {
  if (!projectRootPath || !CAPS.length) return;
  const cap = getActiveCapId();
  const state = { kind: 'tools', cap, expanded: !$('stage-wrap').classList.contains('expanded'),
    undo: zRev === cap, history: currentUndo()?.action ?? null, running: activePlayers };
  const key = JSON.stringify([projectRootPath, currentScopeId, state]);
  if (key === lastTools) return;
  lastTools = key;
  postAction(state);
}
// The host menu owns keyboard navigation. Return only to the room and page
// that raised the menu; picking a new image still uses this room's input.
function deskContext(e,target,detail={}) {
  postAction({kind:'deskContext',target,cap:getActiveCapId(),x:e.clientX,y:e.clientY,...detail});
}
function runDeskTool(action) {
  if (action.projectRoot !== projectRootPath || action.scope !== currentScopeId ||
      action.cap !== getActiveCapId() || !CAPS.length) return;
  switch (action.id) {
    case 'addSticker': return requestCreation(action.cell);
    case 'pasteCopy': case 'pasteLink':
      if (canPaste) postAction({kind:'pasteEntity',capId:action.cap,cell:action.cell,mode:action.id==='pasteLink'?'portal':'clone'});
      return;
    case 'peekSky': case 'shrinkSky': return $('stage-wrap').classList.toggle('sky-peek',action.id==='peekSky');
    case 'changeSky': return pickMedia('sky');
    case 'resetSky': setSkySrc(defaultSkyUrl); return saveMediaOverride('sky',null);
    case 'viewAvatar': return openImgLightbox($('mh-logo').src);
    case 'changeAvatar': case 'addAvatar': return pickMedia('avatar');
    case 'removeAvatar':
      $('mh-logo').style.display='none';
      return saveMediaOverride('avatar','__none__');
    case 'demote':
      if (canDemoteTheme && currentFolderPath) postAction({kind:'demoteFolderTheme',folderPath:currentFolderPath,fileId:currentFolderId});
      return;
    case 'theme': return postAction({kind:'starter',id:'themes',capId:action.cap});
    case 'plainTheme': return requestCreation(null,'theme',action.initial);
    case 'note': return requestCreation(null, 'doc');
    case 'folder': return requestCreation(null, 'folder');
    case 'arrange': return arrangeDesk(grid.compose);
    case 'undo': case 'undoMove': case 'undoResize':
      if (currentUndo()?.action === action.id) restorePrevZ();
      return;
    case 'fit': return arrangeDesk(grid.fitRows);
    case 'reset': return arrangeDesk(grid.reset);
    case 'import': return postAction({kind:'importIntoProject', ...deskTarget()});
    case 'trash': return toggleTrash();
    case 'refresh': return postAction({kind:'refreshCanvas'});
    case 'search': return toggleOrb();
    case 'addDesk': return requestCreation(null, 'desk');
    case 'foldSky':
    case 'expandSky': {
      const hidden = action.id === 'foldSky';
      closeSearch();
      $('stage-wrap').classList.toggle('expanded',hidden);
      $('stage-wrap').classList.remove('sky-peek');
      $('stage-wrap').scrollTop = 0;
      reportTools();
      return syncSpokePill(true);
    }
  }
}

function arrangeDesk(strategy) {
  if (!organize(strategy)) return;
  zRev = getActiveCapId();
  reportTools();
  clearTimeout(zTimer);
  zTimer = setTimeout(() => { zRev = false; reportTools(); }, 6000);
}

// Fade a clipped label only on the side where more tabs can be reached.
function showTabEdges(strip) {
  if (!strip) return;
  strip.toggleAttribute('data-more-start', strip.scrollLeft > 1);
  strip.toggleAttribute('data-more-end', strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 1);
}

function fitRigidCapsules(instant = true) {
  const track = $('capsules'), tab = track.querySelector('.capsule.active');
  const key = tab?.dataset.capId;
  for (const button of track.querySelectorAll('.capsule')) {
    button.setAttribute('aria-selected', String(button === tab));
    button.tabIndex = button === tab ? 0 : -1;
  }
  if (tab && key !== activeTab && !tab.classList.contains('room-overview')) {
    const strip = $('desk-tabs');
    const offset = tab.offsetLeft, right = offset + tab.offsetWidth;
    if (offset < strip.scrollLeft) strip.scrollLeft = offset;
    else if (right > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = right - strip.clientWidth;
  }
  activeTab = key;
  syncSpokePill(instant);
  showTabEdges($('desk-tabs'));
}

function activateTab(id) {
  if (!CAPS.some(c => c.id === id)) return;
  const previous = getActiveCapId();
  CAPS.forEach(c => { c.active = c.id === id; });
  $('capsules').querySelectorAll('.capsule').forEach(c => c.classList.toggle('active', c.dataset.capId === id));
  fitRigidCapsules(false);
  if (previous !== id) morphBoardTransition();
  else syncBoard();
  reportView();
  reportTools();
}

function navigateTabs(event) {
  const tabs = [...event.currentTarget.querySelectorAll('.capsule')], i = tabs.indexOf(event.target);
  if (i === -1 || event.altKey || event.ctrlKey || event.metaKey) return;
  const keys = { ArrowLeft:(i-1+tabs.length)%tabs.length, ArrowRight:(i+1)%tabs.length,
    Home:0, End:tabs.length-1, Enter:i, ' ':i };
  if (!Object.hasOwn(keys,event.key)) return;
  const target = tabs[keys[event.key]];
  event.preventDefault();
  event.stopPropagation();
  activateTab(target.dataset.capId);
  target.focus({preventScroll:true});
}

function installTabTrack() {
  const track = $('capsules');
  track.addEventListener('keydown',navigateTabs);
  track.addEventListener('wheel',event=>{
    const strip = $('desk-tabs');
    if (!strip || event.ctrlKey || !event.deltaY || event.deltaX || strip.scrollWidth <= strip.clientWidth) return;
    const prev = strip.scrollLeft;
    strip.scrollLeft += event.deltaY;
    if (strip.scrollLeft !== prev) event.preventDefault();
  },{passive:false});
  new ResizeObserver(() => {
    activeTab = undefined;
    fitRigidCapsules();
  }).observe(track);
}

// Shared buttons on the permanent desk. An empty cell and the bin are physical
// drop / hit surfaces, so their own geometry replaces the small icon hit area.
function installDeskButtons(){
  function place(id,button,click){
    const slot=$(id);
    button.id=id;
    button.onclick=click;
    button.append(...slot.childNodes);
    slot.replaceWith(button);
    return button;
  }
  place('trash-close',actionButton(document,'close'),()=>toggleTrash(false));
  place('zoom-close',actionButton(document,'close'),()=>$('zoom-bg').classList.remove('open'));
  const trash=place('trash-btn',actionButton(document,'trash'),()=>onTrashClick());
  trash.tabIndex=-1;
  trash.classList.add('tool','trash-btn');
  trash.ondblclick=event=>onTrashDblClick(event);
  const insert=place('empty-add',actionButton(document,'addSticker'),()=>requestCreation(hoverCell));
  insert.className='empty-add';
  bindStickerPull(insert,()=>requestCreation(hoverCell));
  insert.tabIndex=-1;
  delete insert.dataset.hint;
  bindInsert();
  for(const id of ['ret-btn','orb-ret']){
    const back=place(id,actionButton(document,'backToPosition'),()=>returnOrigin());
    back.dataset.hit='24';
    back.classList.add('ret-btn');
  }
  const group=$('trash-filter');
  for(const [name,filter] of [['all','all'],['folders','folder'],['files','file'],['web','web']]){
    const tab=deskItem(document,'');
    tab.removeAttribute('aria-label');
    tab.id='trash-'+name;
    tab.classList.add('td-tab');
    tab.setAttribute('aria-pressed',String(filter==='all'));
    tab.onclick=()=>setTrashTab(filter,tab);
    group.append(tab);
  }
  const empty=actionButton(document,'empty',undefined,true);
  empty.id='trash-empty';
  $('trash-close').before(empty);
}

// One add tile rests immediately after the last row and follows a chosen free cell.
let restingCell, hoverCell;
function resetInsert(tiles) {
  cancelAnimationFrame(hovRaf);
  hovRaf = 0;
  restingCell = tiles.length ? {col:0,row:tiles.reduce((max,t)=>Math.max(max,t.row+t.h),0)} : null;
  restAdd();
}
function restAdd(){
  const btn=$('empty-add');
  if(!btn || btn.hasAttribute('data-pulling') || btn.style.visibility==='hidden')return;
  btn.classList.remove('show');
  btn.classList.toggle('rest',!!restingCell);
  btn.tabIndex=restingCell?0:-1;
  hoverCell=restingCell;
  if(!restingCell)return;
  const {colW}=metrics(), step=colW+GAP;
  const size=Math.min(56,Math.max(44,colW));
  setRect(btn,{left:0,top:restingCell.row*step,width:size,height:size});
}
// Hover empty grid cell -> show nearest '+' tile
let hovRaf = 0, hx = 0, hy = 0;
function bindInsert() {
  document.addEventListener('noven-entry-closed', restAdd);
  $('grid-board').addEventListener('pointermove', e => {
    if (e.target.closest('.empty-add')) { cancelAnimationFrame(hovRaf); hovRaf = 0; return; }
    if (e.buttons || e.target.closest('.sticker,.free-layer,.sw-board-empty') || !restingCell) { cancelAnimationFrame(hovRaf); hovRaf = 0; if (hoverCell!==restingCell) restAdd(); return; }
    hx = e.clientX; hy = e.clientY;
    if (!hovRaf) hovRaf = requestAnimationFrame(() => {
      hovRaf = 0;
      const { board, colW } = metrics(), br = board.getBoundingClientRect(), step = colW + GAP;
      const c = Math.max(0, Math.min(COLS - 1, Math.floor((hx - br.left) / step)));
      const r = Math.max(0, Math.floor((hy - br.top) / step));
      const busy = getStickers().some(s => c >= s.col && c < s.col + s.w && r >= s.row && r < s.row + s.h);
      const btn = $('empty-add');
      if(btn.hasAttribute('data-pulling') || btn.style.visibility==='hidden')return;
      // Returning to the first free cell must keep the same corner through a pull and its reversal.
      if (busy || (c === restingCell?.col && r === restingCell.row)) {
        if (hoverCell !== restingCell) restAdd();
        return;
      }
      btn.classList.remove('rest');
      hoverCell = { col: c, row: r };
      const size = Math.min(56, colW), inset = (colW - size) / 2;
      setRect(btn, { left: c * step + inset, top: r * step + inset, width: size, height: size });
      btn.classList.add('show');
    });
  });
  $('grid-board').addEventListener('pointerleave', () => { cancelAnimationFrame(hovRaf); hovRaf = 0; restAdd(); });
}
