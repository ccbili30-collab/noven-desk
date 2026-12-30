/**
 * Hand a user-requested copy to the browser and retire the temporary address after it starts.
 * @param blob - Contents of the copy.
 * @param name - Filename offered to the user.
 */
export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  downloadFile(url,name)
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Start the browser's native download for an existing document address. */
export function downloadFile(url:string,name:string){
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
}
