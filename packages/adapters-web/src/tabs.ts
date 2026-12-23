/**
 * What the tabs of one browser tell each other.
 *
 * Two tabs share one stored log. The storage makes sure that neither
 * overwrites the other; this only lets them know that there is something to
 * read again, or that everything has just been erased.
 */
export type TabMessage = 'changed' | 'erased'

export type Tabs = {
  announce(message: TabMessage): void
  listen(heard: (message: TabMessage) => void): void
}

/** The channel is shared with every app of the origin, so it carries our name. */
export const TABS_CHANNEL = 'kanbo.log'

export function browserTabs(): Tabs {
  // Absent in some embedded browsers. The tabs then learn of each other at the
  // next write, which merges what it finds.
  if (!('BroadcastChannel' in globalThis)) return { announce: () => {}, listen: () => {} }

  const channel = new BroadcastChannel(TABS_CHANNEL)
  return {
    announce: (message) => channel.postMessage(message),
    listen: (heard) =>
      channel.addEventListener('message', (event: MessageEvent<unknown>) => {
        if (event.data === 'changed' || event.data === 'erased') heard(event.data)
      }),
  }
}
