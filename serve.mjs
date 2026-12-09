import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';

const lan = process.argv.includes('--lan');
const port = 8000;
const files = new Map([
  ['/', ['index.html','text/html']],
  ['/sample-1.png', ['sample-1.png','image/png']],
  ['/sample-2.png', ['sample-2.png','image/png']],
  ['/index.html', ['index.html','text/html']],
  ['/style.css', ['style.css','text/css']],
  ['/calendar.js', ['calendar.js','text/javascript']],
  ['/favicon.svg', ['favicon.svg','image/svg+xml']],
  ['/example.js', ['example.js','text/javascript']],
  ['/app.js', ['app.js','text/javascript']]
]);
const server = createServer(async (req,res) => {
  const file = files.get(req.url.split('?')[0]);
  if (!file || !['GET','HEAD'].includes(req.method)) {
    res.writeHead(404).end(); return;
  }
  try {
    const body = await readFile(new URL('./site/' + file[0],import.meta.url));
    res.writeHead(200,{'Content-Type':file[1] + '; charset=utf-8'});
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(500).end('Could not read site file.');
  }
});
server.on('error',err => {console.error(err.message); process.exitCode = 1;});
server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
  console.log('내 노트북  http://localhost:' + port);
  if (lan) for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses || []) if (!address.internal && address.family === 'IPv4') {
      console.log('같은 네트워크  http://' + address.address + ':' + port);
    }
  }
});
