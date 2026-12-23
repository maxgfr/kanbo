/**
 * Ask the browser not to clear this project when it runs short of space.
 *
 * What a site stores is disposable unless it asks. This browser is the only
 * place the board exists, so it asks once: when a project starts here.
 */
export function keepStorage(): void {
  void navigator.storage?.persist?.().catch(() => undefined)
}
