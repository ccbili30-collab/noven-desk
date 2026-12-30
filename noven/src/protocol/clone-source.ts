/** Allowed address forms for a user-entered repository. Pass only a whole, credential-free address to the host. */
export function cloneSource(value:unknown,local:boolean):string|undefined{
  if(typeof value!=='string')return
  const url=value.trim()
  if(!url || url.length>4096 || /[\p{Cc}]/u.test(url))return
  if(local && (/^\/[^/]/.test(url)||/^[a-zA-Z]:[\\/]/.test(url)))return url
  if(/[\s?#\\]/.test(url))return
  if(/^git@[\w.-]+:[^:/]+\/.+/.test(url))return url
  if(!URL.canParse(url))return
  const parsed=new URL(url)
  if(!parsed.pathname||parsed.pathname==='/'||parsed.password)return
  if(local&&url.startsWith('file:///')&&!parsed.host&&!parsed.username)return url
  if(!parsed.hostname)return
  if(url.startsWith('https://')&&!parsed.username)return url
  if(url.startsWith('ssh://')&&(!parsed.username||parsed.username==='git'))return url
  return
}

/** Decode only one final component for display. A decoded separator must never change the parent. */
export function cloneName(source:string){
  if(!/^(?:file|https|ssh):\/\//.test(source)||!URL.canParse(source))return ''
  const leaf=new URL(source).pathname.replace(/\/+$/,'').split('/').at(-1)
  if(!leaf)return ''
  try{
    const plain=decodeURIComponent(leaf).replace(/\.git$/i,'').trim()
    return validCloneName(plain)?plain:''
  }catch{
    // A literal percent in an old remote is left to the host's normal folder policy.
    return ''
  }
}

export function validCloneName(value:unknown):value is string{
  return typeof value==='string'&&value.length<=192&&value!=='.'&&value!=='..'&&!/[/\\:\p{Cc}]/u.test(value)
}
