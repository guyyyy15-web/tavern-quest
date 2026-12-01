// A tiny static server for looking at the app locally: node scripts/serve.cjs [port]
const http = require('http'), fs = require('fs'), path = require('path')
const root = path.join(__dirname, '..'), port = Number(process.argv[2] || process.env.PORT || 8790)
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' }
http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'
  const f = path.join(root, p)
  if (!f.startsWith(root)) { res.writeHead(403); return res.end() }
  fs.readFile(f, (err, b) => { if (err) { res.writeHead(404); return res.end('not found') } res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); res.end(b) })
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`))
