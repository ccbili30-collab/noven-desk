/**
 * Encode a browser-selected file or a verified work resource for the existing project and card commands.
 * @param file - The selected file, read only after the user picks it.
 * @returns The base64 body without the data URI prefix.
 */
export function readBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result
      const separator = typeof result === 'string' ? result.indexOf(',') : -1
      if (typeof result !== 'string' || separator < 0 || (file.size && separator + 1 === result.length)) {
        reject(new Error('Incomplete file read'))
        return
      }
      resolve(result.slice(separator + 1))
    }
    reader.onabort = () => reject(new DOMException('File read cancelled', 'AbortError'))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/** Shared raster preparation for project imagery and profile pictures.
 * Resolve only after decoding. A failed selection cannot replace a prior one.
 */
export async function scaledImage(url:string,maxEdge:number,quality:number){
  const image=new Image()
  image.src=url
  await image.decode()
  const edge=Math.max(image.naturalWidth,image.naturalHeight)
  if(!edge)throw new Error('Empty image')
  const scale=Math.min(1,maxEdge/edge)
  const canvas=document.createElement('canvas')
  canvas.width=Math.max(1,Math.round(image.naturalWidth*scale))
  canvas.height=Math.max(1,Math.round(image.naturalHeight*scale))
  const context=canvas.getContext('2d')
  if(!context)throw new Error('Image unavailable')
  // Flatten alpha against the original paper backing, independent of the window theme.
  context.fillStyle='#fff'
  context.fillRect(0,0,canvas.width,canvas.height)
  context.drawImage(image,0,0,canvas.width,canvas.height)
  return canvas.toDataURL('image/jpeg',quality)
}

export async function pickedImage(file:File,maxEdge:number,quality:number){
  const url=URL.createObjectURL(file)
  try{return await scaledImage(url,maxEdge,quality)}
  finally{URL.revokeObjectURL(url)}
}
