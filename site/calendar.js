// Pure conversion functions shared by the website and local checks.
const TalkCalendar = (() => {
  function dayString(year, month, day) {
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return '';
    return date.toISOString().slice(0, 10);
  }

  function shiftDay(day, offset) {
    const date = new Date(day + 'T00:00:00Z');
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  }

  const clock = /(?:(오전|오후)\s*)?(\d{1,2})(?:시(?:\s*(\d{1,2})분|\s*(반))?|:(\d{2}))/;
  function clockTime(match, period = match[1]) {
    const hour = Number(match[2]);
    const minutes = Number(match[3] || match[5] || (match[4] ? 30 : 0));
    if (minutes > 59 || (period ? hour < 1 || hour > 12 : hour > 23)) return '';
    const hours = period ? hour % 12 + (period === '오후' ? 12 : 0) : hour;
    return String(hours).padStart(2, '0') + ':' + String(minutes).padStart(2, '0');
  }

  function extractConversation(text, base) {
    const absolute = /(?:(\d{4})\s*(?:년|[-./])\s*)?(\d{1,2})\s*(?:월\s*|[-./])(\d{1,2})일?(?!\d)/;
    const relative = /(?:이번|다음)\s*주\s*([월화수목금토일])요일|오늘|내일|모레/;
    const separator = /^[-\s]*(\d{4})[년./-]\s*(\d{1,2})[월./-]\s*(\d{1,2})일?(?:\s*[월화수목금토일]요일)?[-\s]*$/;
    const mobile = /^(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s+(?:오전|오후)\s*\d{1,2}:\d{2},\s*([^:]+?)\s*:\s*/;
    const speaker = /^(?:\[([^\]]+)\](?:\s*\[(?:(?:오전|오후)\s*)?\d{1,2}:\d{2}\])?|(?!\d{1,2}:)([^:\s]{1,15})\s*:)\s*/;
    const events = [], messages = [];
    let current = base;
    for (const line of text.split(/\r?\n/)) {
      let body = line.trim();
      if (!body) continue;
      const header = body.match(separator);
      if (header) {
        current = dayString(...header.slice(1, 4).map(Number));
        messages.push({kind:'date', day:current, text:body});
        continue;
      }
      const sent = body.match(mobile);
      const prefix = sent || body.match(speaker);
      const owner = sent ? sent[4] : prefix?.[1] || prefix?.[2] || '';
      if (sent) current = dayString(...sent.slice(1, 4).map(Number));
      if (prefix) body = body.slice(prefix[0].length).trim();
      const index = messages.length;
      messages.push({kind:'message', speaker:owner, text:body});

      const date = body.match(absolute), rel = body.match(relative);
      if (!date && !rel) continue;
      const rule = rel?.[1] ? (rel[0].startsWith('이번') ? 'this_' : 'next_') + ('월화수목금토일'.indexOf(rel[1]) + 1)
        : ({오늘:'today', 내일:'tomorrow', 모레:'after_tomorrow'})[rel?.[0]];
      const day = date ? dayString(Number(date[1] || current?.slice(0, 4)), Number(date[2]), Number(date[3]))
        : relativeDay(current, rule);
      const deadline = /까지|마감|제출/.test(body);
      body = body.replace((date || rel)[0], '').trim();

      const start = body.match(clock);
      let time = '', endTime = '';
      if (start) {
        time = clockTime(start);
        if (!time) continue;
        let after = body.slice(start.index + start[0].length);
        const range = after.match(/^\s*(?:~|–|부터|-)\s*/);
        const finish = range && after.slice(range[0].length).match(clock);
        if (finish && finish.index === 0) {
          endTime = clockTime(finish, finish[1] || start[1]);
          if (!endTime) continue;
          after = after.slice(range[0].length + finish[0].length);
        }
        body = body.slice(0, start.index) + ' ' + after.replace(/^\s*(?:까지|부터|에)(?=\s|$)/, '');
      }
      const title = body.replace(/^\s*(?:까지|부터|에)\s*/, '').replace(/\s+/g, ' ').trim();
      if (!title) continue;
      events.push({title, day, time, endTime, kind:deadline && !endTime ? 'deadline' : 'meeting',
        status:/취소/.test(body) ? 'cancelled' : day ? 'confirmed' : 'undated', owner,
        evidence:[index], anchor:index, selected:true});
    }
    return {events, messages};
  }

  function extract(text, base) {
    return extractConversation(text, base).events;
  }

  function escapeText(value) {
    return value.replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/[,;]/g,'\\$&');
  }
  function fold(line) {
    let output = '', bytes = 0;
    const encoder = new TextEncoder();
    for (const c of line) {
      const size = encoder.encode(c).length;
      if (bytes + size > 75) { output += '\r\n '; bytes = 1; }
      output += c;
      bytes += size;
    }
    return output;
  }
  function isDay(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + 'T00:00:00Z');
    return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
  }

  function scheduleError(row) {
    if (!row.title?.trim()) return '일정명을 입력하세요.';
    if (!isDay(row.day)) return '시작 날짜를 확인하세요.';
    const validTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
    if (row.time && !validTime.test(row.time)) return '시작 시간을 확인하세요.';
    if (row.kind === 'deadline') return '';
    if (row.endDay && (!isDay(row.endDay) || row.endDay < row.day)) return '종료 날짜는 시작 날짜 이후나 같은 날로 지정하세요.';
    if (row.endTime && (!row.time || !validTime.test(row.endTime))) return '시작 시간과 종료 시간을 함께 확인하세요.';
    if (row.time && row.endDay && row.endDay !== row.day && !row.endTime) return '여러 날에 걸친 약속은 종료 시간도 입력하세요.';
    if (row.endDay === row.day && row.endTime && row.endTime < row.time) return '같은 날 종료 시간은 시작 시간 이후로 지정하세요.';
    return '';
  }

  function eventValues(row) {
    const error = scheduleError(row);
    if (error) throw Error(error);
    const deadline = row.kind === 'deadline';
    const title = deadline && !row.title.includes('마감') ? row.title+' 마감' : row.title;
    const notes = [];
    if (deadline) notes.push((row.time ? clockLabel(row.time) : row.day)+'까지 '+(/제출|업로드/.test(title)?'제출':'완료'));
    if (row.owner) notes.push('담당자 '+row.owner);
    if (row.description) notes.push(row.description);
    const description = notes.join('\n');
    if (!row.time) return {title,description,start:row.day.replace(/-/g,''),end:shiftDay((!deadline && row.endDay) || row.day,1).replace(/-/g,''),allDay:true};
    const instant = (day, time) => Date.parse(day+'T'+time+':00+09:00');
    const format = ms => new Date(ms).toISOString().replace(/[-:]/g,'').replace('.000','');
    const start=instant(row.day,row.time);
    const end=deadline ? start : row.endTime ? instant(row.endDay || (row.endTime < row.time ? shiftDay(row.day,1) : row.day),row.endTime) : start+3600000;
    if (end<start) throw Error('종료 일시를 확인하세요.');
    return {title,description,start:format(start),end:format(end),allDay:false};
  }
  function clockLabel(time) {
    const [h,m]=time.split(':').map(Number);
    return (h<12?'오전 ':'오후 ')+(h%12||12)+'시'+(m?' '+m+'분':'');
  }
  function toICS(rows) {
    const stamp=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
    const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Talk to Cal//KO','CALSCALE:GREGORIAN'];
    for (const row of rows) {
      const e=eventValues(row), suffix=e.allDay?';VALUE=DATE:':':';
      lines.push('BEGIN:VEVENT','UID:'+row.id+'@talk-to-cal.pages.dev','DTSTAMP:'+stamp,'DTSTART'+suffix+e.start);
      if(e.end!==e.start) lines.push('DTEND'+suffix+e.end);
      if(row.place) lines.push('LOCATION:'+escapeText(row.place));
      lines.push('SUMMARY:'+escapeText(e.title),'DESCRIPTION:'+escapeText(e.description),'END:VEVENT');
    }
    return [...lines,'END:VCALENDAR'].map(fold).join('\r\n')+'\r\n';
  }
  function google(row) {
    const e=eventValues(row);
    return 'https://calendar.google.com/calendar/render?'+new URLSearchParams({action:'TEMPLATE',text:e.title,dates:e.start+'/'+e.end,ctz:'Asia/Seoul',location:row.place||'',details:e.description});
  }
  function relativeDay(base,rule) {
    if (!isDay(base) || !rule) return '';
    const offsets = {today:0,tomorrow:1,after_tomorrow:2};
    if (Object.hasOwn(offsets,rule)) return shiftDay(base,offsets[rule]);
    const parts = /^(upcoming|this|next)_([1-7])$/.exec(rule);
    if (!parts) return '';
    const weekday = new Date(base + 'T00:00:00Z').getUTCDay() || 7;
    const diff = Number(parts[2]) - weekday;
    return shiftDay(base,parts[1] === 'next' ? diff+7 : parts[1] === 'this' ? diff : (diff+7)%7);
  }
  return {extract,extractConversation,toICS,google,relativeDay,clockLabel,scheduleError};
})();
if (typeof module !== 'undefined') module.exports = TalkCalendar;
