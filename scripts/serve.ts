import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { extname, join } from 'node:path'

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.woff2': 'font/woff2',
}
const allowed = /^\/pierogi(?:\.(?:css|js|svg|jpg)|-(?:display|text|mono)\.woff2)$/
const csp = "default-src 'self'; base-uri 'none'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; img-src 'self' data:; object-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'"

export async function serve(port = 0) {
  const server = createServer(async (req, res) => {
    const path = req.url?.split('?')[0] ?? ''
    const page = path === '/' || path === '/pierogi' || path === '/pierogi/'
    const file = page ? 'index.html' : path.slice(1)
    if ((!page && !allowed.test(path)) || !['HEAD', 'GET'].includes(req.method ?? '')) {
      res.writeHead(404).end()
      return
    }
    try {
      const buffer = await readFile(join('dist', file))
      res.writeHead(200, {
        'content-type': types[extname(file)]!, 'content-length': buffer.length,
        'content-security-policy': csp, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
      })
      res.end(req.method === 'HEAD' ? undefined : buffer)
    } catch {
      res.writeHead(404).end('Build the site first: npm run build')
    }
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw new Error('No local server address')
  return { origin: `http://127.0.0.1:${addr.port}`, [Symbol.asyncDispose]: () => server[Symbol.asyncDispose]() }
}

if (import.meta.main) {
  const { origin } = await serve(Number(process.env.PORT ?? 5174))
  console.log(`Pierogi 504 · ${origin}/pierogi`)
}
