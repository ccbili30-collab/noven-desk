/**
 * [设计意图] 丢弃不吸附。跨窗口与画布内都只认指针下看得见的篓口或篓面板。
 * 抽屉、菜单、文件等挡住时，下面即使有旧位置记录也不得收件。
 */
export function trashHit(doc:Document,x:number,y:number) {
  return doc.elementFromPoint(x,y)?.closest<HTMLElement>('#trash-board.open, #trash-btn')??null
}
