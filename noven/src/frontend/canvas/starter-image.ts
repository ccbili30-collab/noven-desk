/** Only official bundled illustrations are passed here. Resolve their historical
 * paint names to current tokens before embedding into an isolated image. */
const paints: Record<string,string>={
  '--bg':'--nv-canvas','--sf':'--nv-surface','--t1':'--nv-primary-text','--t2':'--nv-secondary-text',
  '--mint':'--nv-accent','--mint-d':'--nv-accent-deep'
}

export function starterImage(artwork:string){
  const style=getComputedStyle(document.body)
  const paint=(key:string)=>style.getPropertyValue(paints[key]??key).trim()
  const source=artwork.replace(/var\((--[a-z0-9-]+)\)/g,(_,key)=>paint(key))
    .replaceAll('currentColor',paint('--t2'))
  return 'data:image/svg+xml,'+encodeURIComponent(source)
}
