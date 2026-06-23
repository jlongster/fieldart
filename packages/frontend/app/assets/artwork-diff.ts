import { createTwoFilesPatch, diffLines } from 'diff'

export function artworkPatch(path: string, before: string, after: string) {
  let patch = createTwoFilesPatch(path, path, before.replaceAll('\r\n', '\n'), after.replaceAll('\r\n', '\n'), '', '', { context: 3 })
  let additions = 0
  let deletions = 0
  for (let change of diffLines(before, after)) {
    if (change.added) additions += change.count ?? 0
    if (change.removed) deletions += change.count ?? 0
  }
  return { path, patch, additions, deletions }
}
