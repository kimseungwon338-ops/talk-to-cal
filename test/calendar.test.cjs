const test = require('node:test');
const assert = require('node:assert/strict');
const {extract, extractConversation, relativeDay, toICS, google, scheduleError} = require('../site/calendar.js');

const base = '2026-12-09';
const workshop = {id:'workshop', title:'워크숍', kind:'meeting', day:'2026-12-10', endDay:'2026-12-12'};

test('Kakao sent time is metadata, not the deadline', () => {
  const {events, messages} = extractConversation('[지훈] [오후 2:07] 내일 오후 6시까지 집계표 제출', base);
  const [row] = events;
  assert.equal(row.title, '집계표 제출');
  assert.equal(row.owner, '지훈');
  assert.equal(row.time, '18:00');
  assert.equal(row.day, '2026-12-10');
  assert.equal(messages[row.evidence[0]].text, '내일 오후 6시까지 집계표 제출');
});

test('a deadline with no time stays all-day', () => {
  const [row] = extract('[지훈] [오후 2:07] 내일 보고서 제출', base);
  assert.equal(row.time, '');
  assert.match(toICS([{...row, id:'report'}]), /DTSTART;VALUE=DATE:20261210\r\n/);
});

test('the date of a mobile export overrides the manually supplied base', () => {
  const [row] = extract('2026년 12월 31일 오후 11:58, 지훈 : 내일 오전 9시 발표', base);
  assert.equal(row.day, '2027-01-01');
  assert.equal(row.time, '09:00');
  assert.equal(row.owner, '지훈');
});

test('date separators and quoted message indexes survive empty lines', () => {
  const result = extractConversation('----- 2026년 12월 31일 목요일 -----\n\n[나] 내일 발표', base);
  assert.equal(result.events[0].day, '2027-01-01');
  assert.equal(result.messages[result.events[0].evidence[0]].text, '내일 발표');
});

test('start and end times are parsed after a title, including noon and midnight', () => {
  const [meeting] = extract('민지: 내일 회의 14:00~16:00', base);
  assert.deepEqual([meeting.title, meeting.time, meeting.endTime], ['회의', '14:00','16:00']);
  assert.equal(extract('내일 오후 12시 점심', base)[0].time, '12:00');
  assert.equal(extract('내일 오전 12시 마감', base)[0].time, '00:00');
  assert.equal(extract('내일 회의 14:00~26:60', base).length, 0);
});

test('invalid or missing date anchors do not throw or invent a day', () => {
  assert.equal(relativeDay('2026-02-30', 'tomorrow'), '');
  assert.equal(relativeDay('', 'next_2'), '');
  assert.equal(relativeDay('2026-12-06', 'next_1'), '2026-12-07');
});

test('an inclusive multi-day all-day event agrees in .ics and Google Calendar', () => {
  const file = toICS([workshop]);
  assert.match(file, /DTSTART;VALUE=DATE:20261210\r\nDTEND;VALUE=DATE:20261213/);
  assert.equal(new URL(google(workshop)).searchParams.get('dates'),'20261210/20261213');
});

test('a deadline ignores a stale meeting end date after changing type', () => {
  assert.match(toICS([{...workshop,kind:'deadline'}]), /DTEND;VALUE=DATE:20261211/);
});

test('a timed meeting can end after midnight and crosses a year boundary', () => {
  const row = {...workshop,day:'2026-12-31',time:'23:30',endTime:'01:00',endDay:''};
  assert.match(toICS([row]), /DTSTART:20261231T143000Z\r\nDTEND:20261231T160000Z/);
});

test('partial or reversed intervals cannot be exported', () => {
  for (const fields of [{endDay:'2026-12-09'}, {endTime:'11:00'}, {time:'12:00'},
    {day:'2026-02-30'}, {time:'12:00',endDay:'2026-12-10',endTime:'11:00'}]) {
    const row = {...workshop,...fields};
    assert.ok(scheduleError(row));
    assert.throws(() => toICS([row]));
    assert.throws(() => google(row));
  }
});

test('a Korean summary round-trips after escaping and 75-byte folding', () => {
  const title = '한국어 워크숍, 공동 기획; ' + '가'.repeat(70);
  const file = toICS([{...workshop,title}]);
  assert.ok(file.split('\r\n').every(line => Buffer.byteLength(line) <= 75));
  const unfolded = file.replace(/\r\n /g,'');
  assert.ok(unfolded.includes('SUMMARY:'+title.replace(/[,;]/g,'\\$&')));
});
