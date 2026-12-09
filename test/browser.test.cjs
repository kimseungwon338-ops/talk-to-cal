const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {readFile, mkdtemp, rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');

function exercisePage() {
  const get = id => document.getElementById(id);
  const check = (ok, detail) => { if (!ok) throw Error(detail); };
  const result = document.createElement('output');
  result.id = 'browser-test-result';
  document.body.append(result);
  try {
    check(get('rows').children.length === 2, 'Demo URL did not open two eligible cards');
    check(get('cancelRows').children.length === 1 && get('undatedRows').children.length === 1, 'Excluded groups');
    check(get('download').disabled, 'Initial selection must be empty');
    get('toggleAll').click();
    check(get('download').textContent.includes('2개'), 'Select both eligible cards');
    const pending = get('undatedRows').querySelector('article');
    pending.querySelector('.edit').click();
    const date = pending.querySelector('input[type=date]');
    date.value = '2026-12-15';
    date.dispatchEvent(new Event('input'));
    pending.querySelector('.fields button').click();
    check(get('undatedRows').children.length === 0 && get('rows').children.length === 3, 'Confirming a pending date');
    get('restart').click();
    get('textMode').click();
    get('chat').value = '[지훈] [오후 2:07] 내일 오후 6시까지 집계표 제출';
    get('textBase').value = '2026-12-09';
    get('extract').click();
    const card = get('rows').querySelector('article');
    check(card.querySelector('.when').textContent.includes('오후 6시'), 'Deadline clock');
    card.querySelector('.proof').click();
    check(card.querySelector('blockquote').textContent.includes('내일 오후 6시까지'), 'Quoted evidence');
    card.querySelector('input[type=checkbox]').click();
    get('download').click();
    check(!get('errorMessage').textContent && get('rows').querySelector('.exportBadge')?.hidden === false, 'Calendar file download');
    const saved = JSON.parse(sessionStorage.getItem('talk-results-v2'));
    check(saved.rows[0].exported && saved.rows[0].selected, 'Exported selection persisted');
    const files = [...document.querySelectorAll('.examples a[download]')];
    check(files[0].download.includes('01') && files[0].href.endsWith('sample-2.png'), 'First image order');
    check(files[1].download.includes('02') && files[1].href.endsWith('sample-1.png'), 'Second image order');
    result.textContent = 'passed';
  } catch (err) {
    result.textContent = err.message;
  }
}

test('browser: demo → edit → select → export and quick text → evidence', {skip:!process.env.CHROME_BIN}, async () => {
  const profile = await mkdtemp(join(tmpdir(), 'talk-to-cal-browser-'));
  const site = join(__dirname,'..','site');
  const types = {html:'text/html',js:'text/javascript',css:'text/css',png:'image/png',svg:'image/svg+xml'};
  const server = http.createServer(async (req,res) => {
    const path = new URL(req.url,'http://localhost').pathname;
    try {
      if (path === '/run.js') {
        res.writeHead(200, {'Content-Type':'text/javascript'}).end('('+exercisePage.toString()+')();');
        return;
      }
      const name = path === '/' ? 'index.html' : path.slice(1);
      if (!/^[a-z0-9.-]+$/.test(name)) { res.writeHead(404).end(); return; }
      let data = await readFile(join(site,name));
      if (name === 'index.html') data = data.toString().replace('</head>','<script defer src="/run.js"></script></head>');
      res.writeHead(200, {'Content-Type':types[name.split('.').pop()] || 'application/octet-stream'}).end(data);
    } catch { res.writeHead(404).end(); }
  });
  try {
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    const {stdout} = await promisify(execFile)(process.env.CHROME_BIN, [
      '--headless','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking',
      '--user-data-dir='+profile,'--dump-dom','http://127.0.0.1:'+server.address().port+'/?demo=1'
    ], {timeout:30000, maxBuffer:2*1024*1024, cwd:profile});
    assert.equal(stdout.match(/<output id="browser-test-result">([^<]*)<\/output>/)?.[1], 'passed');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(profile, {recursive:true,force:true,maxRetries:3,retryDelay:100});
  }
});
