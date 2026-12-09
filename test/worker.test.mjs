import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// Import the exact Pages module independently of the package's Node module mode.
const source = await readFile(new URL('../site/_worker.js', import.meta.url), 'utf8');
const {default: worker} = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
const env = {
  OPENAI_API_KEY:'test-placeholder',
  AI_BUDGET:{prepare() { return {bind() { return this; }, async run() { return {meta:{changes:1}}; }}; }}
};
const message = text => ({kind:'message',speaker:'지훈',clock:'',text,day:''});
const first = '보고서 금요일까지 제출', last = '토요일까지로 변경';
function event(overrides = {}) {
  return {title:'보고서 제출',day:'2026-12-12',time:'',owner:'지훈',place:'',kind:'deadline',
    status:'changed',confirmed:true,change:'',beforeValue:'금요일',afterValue:'토요일',
    evidence:[first,last],anchor:last,rule:'',reason:'',endTime:'',endDay:'',...overrides};
}
async function analyze(t, messages, events) {
  const payload = JSON.stringify({readable:true,messages,events});
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    status:'completed',output:[{type:'message',content:[{type:'output_text',text:payload}]}]
  }));
  const request = new Request('https://example.test/api/extract',{method:'POST',
    headers:{Origin:'https://example.test','Content-Type':'application/json'},
    body:JSON.stringify({chat:messages.map(m=>m.text).join('\n'),base:'2026-12-09'})});
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 200);
  return response.json();
}

test('two unique quotes support a final changed date', async t => {
  const result = await analyze(t, [message(first),message(last)], [event()]);
  assert.equal(result.events[0].confirmed, true);
  assert.deepEqual(result.events[0].evidence,[0,1]);
  assert.match(result.events[0].change,/금요일 → 토요일/);
});

test('unverified change stays pending while the supported event survives', async t => {
  const other = '내일 장비 반납';
  const good = event({title:'장비 반납',status:'confirmed',anchor:other,evidence:[other]});
  const result = await analyze(t,[message(first),message(last),message(other)], [event({afterValue:'일요일'}),good]);
  assert.equal(result.events[0].confirmed,false);
  assert.match(result.events[0].reason,/최종 일정/);
  assert.equal(result.events[1].confirmed,true);
});

test('repeated or missing quotes cannot silently confirm a card', async t => {
  const result = await analyze(t,[message(first),message(first)], [
    event({status:'confirmed',anchor:first,evidence:[first]}),
    event({title:'다른 일정',status:'confirmed',anchor:'없는 발언',evidence:['없는 발언']})
  ]);
  for (const row of result.events) {
    assert.equal(row.confirmed,false);
    assert.deepEqual(row.evidence,[]);
  }
});

test('a dated Kakao separator is retained and a decorative rule has no date', async t => {
  const date = text => ({kind:'date',speaker:'',clock:'',text,day:'2025-01-01'});
  const result = await analyze(t,[date('----- 2026년 12월 10일 목요일 -----'), date('-----'), message(first)],
    [event({status:'confirmed',anchor:first,evidence:[first]})]);
  assert.deepEqual(result.messages.slice(0,2).map(m=>m.day),['2026-12-10','']);
});
