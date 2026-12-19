import { Hono } from 'hono'

// Static-site Worker. The console's data comes from the FastAPI service
// (server/main.py); when it is not reachable the SPA falls back to its local
// simulator, so this Worker only needs to answer a health check and serve the
// built assets.
type Env = {
  ASSETS: Fetcher
}

const app = new Hono<{ Bindings: Env }>()

app.get('/api/health', (c) => c.json({ ok: true, api: 'static' }))
app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw))

export default app
