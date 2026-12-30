import { deskGuidance } from './desk-issues.ts'
// Human-readable consequences and recovery steps shared by canvas and conversation.
// Raw provider output stays in the transcript and never travels to the canvas.
export function workGuidance(chinese:boolean) {
  const desk = deskGuidance(chinese)
  return chinese ? {
  ...desk,
  writeDenied:'系统拒绝写入。请检查原件和所在文件夹的写入权限。', readDenied:'无法读取。请检查原件和所在文件夹的读取权限。',
  permission:'系统拒绝访问。请检查文件夹权限。',missing:'原位置找不到它。请查看文件树或废纸篓。',
  space:'空间不足。请腾出磁盘空间后再保存。',exists:'已经有同名文件，请换个名字。',readOnly:'该位置只读。请换到可写的文件夹。',
  inUse:'原件正被占用。请先关闭占用它的程序。',directory:'这里是文件夹，请选中里面的文件。',
  login:'助手已退出登录。请在助手设置中重新登录。',service:'暂时连不上助手，请检查网络连接。',limit:'助手额度已用完。可切换助手或等待额度恢复。',
  context:'对话过长。请新开对话，带上需要的原件。',timeout:'等候超时。请先核对结果，以免重复操作。',
  setup:'找不到助手程序。请在助手设置中检查安装位置。',unconfirmed:'原因待核对，可查看这次操作。',
  details:'技术详情',
  } : {
  ...desk,
  writeDenied:'Write denied. Check write access to the file and its folder.', readDenied:'Read denied. Check access to the file and its folder.',
  permission:'Access was denied. Check folder permissions.',missing:'Not found here. Check the file tree or Trash.',
  space:'Free up space and save again.',exists:'This name is taken. Choose a different name.',readOnly:'Read-only location. Choose a writable folder.',
  inUse:'Close the app that is using this item.',directory:'Choose a file inside the folder.',
  login:'Sign in again in Assistant settings.',service:'Cannot reach the assistant. Check your network.',limit:'Switch assistants or wait for the limit to reset.',
  context:'This chat is full. Start a new one with the files you need.',timeout:'Timed out. Check the result before trying again.',
  setup:'Check the installation path in Assistant settings.',unconfirmed:'Check this action for details.',
  details:'Technical details',
  }
}
