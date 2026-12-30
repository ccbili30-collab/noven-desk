/** Only a reading aid. Never use these labels to resolve a path, rename a file or address a tool. */
const folders = new Map(Object.entries({
  assets:'素材', src:'源代码', dist:'构建产物', licenses:'许可声明', release:'发布包', releases:'发布包',
  scripts:'脚本', tests:'测试', test:'测试', docs:'文档', fonts:'字体', agents:'智能体',
  images:'图片', audio:'音频', video:'视频', icons:'图标', styles:'样式', public:'公共资源',
  frontend:'前端界面', backend:'后端服务', assistant:'助手', assistants:'助手', components:'界面组件',
  controls:'通用控件', protocol:'通信协议', locales:'多语言', config:'配置', templates:'模板',
  appearance:'外观', intelligence:'智能体服务', ledger:'项目记录', store:'状态管理', workbench:'工作台',
  import:'导入', assist:'辅助工具', assets3d:'三维素材',
  themes:'主题', models:'模型', modules:'模块', layouts:'布局', design:'设计', plugins:'插件',
  examples:'示例', tools:'工具', packages:'软件包', shared:'共用代码', resources:'资源',
  chapters:'章节', characters:'角色', scenes:'场景', maps:'地图', art:'美术', music:'音乐',
  drafts:'草稿', references:'参考资料', screenshots:'截图', textures:'纹理', shaders:'着色器',
}))
const files = new Map(Object.entries({
  'package.json':'项目脚本', 'package-lock.json':'依赖版本', 'tsconfig.json':'编译设置',
  'readme.md':'项目说明', 'readme.zh.md':'中文说明', 'readme.en.md':'英文说明',
  'readme.i18n.yaml':'翻译配置', license:'许可协议', 'agents.md':'智能体工作约定',
  'desktop.ts':'桌面入口', 'index.html':'网页入口', 'changelog.md':'更新记录',
}))

/** Match whole conventional names only, retaining the original for search and disambiguation. */
export function entryHint(row:{path:string;dir?:boolean|undefined;title:string;theme?:unknown}) {
  if (row.theme || typeof document==='undefined' || !document.documentElement.lang.startsWith('zh')) return
  const name=row.path.slice(row.path.lastIndexOf('/')+1)
  if (row.title!==name) return
  return (row.dir?folders:files).get(name.toLowerCase())
}
export function entryCaption(row:Parameters<typeof entryHint>[0]) {
  const hint=entryHint(row)
  return hint ? hint+' · '+row.title : row.title
}
