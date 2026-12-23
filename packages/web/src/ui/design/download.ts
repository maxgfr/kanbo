/** How long the browser gets to start reading a file before it is let go. */
const REVOKE_AFTER = 60_000

/**
 * Hand a file to the browser without a round trip through any server.
 *
 * The URL is let go a minute later rather than right after the click. The
 * browser reads the file when it starts the download, which can be after the
 * person has chosen where to put it, and one that comes too late fails in
 * silence — on the one screen where a missing export is what stands between
 * someone and erasing everything.
 */
export function download(name: string, content: string | Uint8Array, type: string): void {
  const url = URL.createObjectURL(new Blob([content as BlobPart], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.rel = 'noopener'
  link.style.display = 'none'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER)
}
