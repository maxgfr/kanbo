import { readFileSync } from 'node:fs'

const config = readFileSync(new URL('../../../docker/nginx.conf', import.meta.url), 'utf8').replace(
  /#.*$/gm,
  '',
)
const locations = [...config.matchAll(/location\s+([^{]+?)\s*\{([^}]*)\}/g)]

describe('the headers of the container', () => {
  // nginx takes the add_header of the server only where a location has none of its own.
  it.each(locations.map(([, path, body]) => [path, body]))(
    'location %s keeps those of the server',
    (_path, body) => {
      expect(body).not.toContain('add_header')
    },
  )

  it('are set for the whole server, and the documents are not cached', () => {
    const server = config.slice(config.indexOf('server {')).replace(/location[^{]+\{[^}]*\}/g, '')
    for (const header of [
      'X-Content-Type-Options nosniff',
      'Referrer-Policy no-referrer',
      'Cross-Origin-Opener-Policy same-origin',
      'Cross-Origin-Resource-Policy same-origin',
    ])
      expect(server).toContain(`add_header ${header} always;`)
    expect(server).toContain('add_header Cache-Control $kanbo_cache_control;')
    expect(config).toMatch(/\/index\.html\s+"no-cache";/)
    expect(config).toMatch(/\/connect\.html\s+"no-cache";/)
  })
})
