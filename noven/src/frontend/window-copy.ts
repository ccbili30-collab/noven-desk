const zh = {
  brand: '诺文', engineering: '工程', activeTasks: '运行中或退出未确认的任务', close: '关闭', settings: '设置', workbench: '工作台', appearance: '外观',
  projects: '切换项目', open: '打开文件夹', path: '项目文件夹的完整路径', accept: '打开',
  fold: '收起侧栏', expand: '展开侧栏', home: '回到项目', agent: '助手', members: '常驻助手', manual: '手作',
  importFailed: '导入失败，请检查文件和目标项目。',
}
const en: Record<keyof typeof zh, string> = {
  brand: 'Noven', engineering: 'Engineering', activeTasks: 'Running or unverified tasks', close: 'Close', settings: 'Settings', workbench: 'Workbench', appearance: 'Appearance',
  projects: 'Switch projects', open: 'Open folder', path: 'Full path of the project folder', accept: 'Open',
  fold: 'Collapse sidebar', expand: 'Expand sidebar', home: 'Back to project', agent: 'Assistant', members: 'Members', manual: 'Create by hand',
  importFailed: 'Could not import. Check the file and destination.',
}
export const copy = { zh, en }
