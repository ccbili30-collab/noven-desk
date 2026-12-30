/** Display the same suggestion before and during an atomic create, ignoring the private starter folder. */
export function worldName(index: number) {
  if (index <= 1) return 'My First World'
  if (index === 2) return 'My Second world'
  return index === 3 ? 'My 3rd World' : 'My World ' + index
}

export function nextWorld(projects: readonly { title: string; misc?: boolean }[]) {
  const names = new Set(projects.map(row => row.title))
  let n = projects.reduce((total, row) => total + Number(!row.misc), 1)
  while (names.has(worldName(n))) n++
  return worldName(n)
}
