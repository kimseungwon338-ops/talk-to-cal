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

  function extract(text, base) {
    const absolute = /(?:(\d{4})\s*(?:년|[-./])\s*)?(\d{1,2})\s*(?:월\s*|[-./])(\d{1,2})일?(?!\d)/;
    const relative = /(?:이번|다음)\s*주\s*[월화수목금토일]요일|오늘|내일|모레/;
    const clock = /(?:(오전|오후)\s*)?(\d{1,2})(?:시(?:\s*(\d{1,2})분|\s*(반))?|:(\d{2}))/;
    const rows = [];
    let current=base;
    for (const line of text.split(/\r?\n/)) {
      const speaker = line.match(/^\s*(?:\[([^\]]+)\]|([^:\s]{1,15})\s*:)\s*/);
      let body = line.slice(speaker?.[0].length || 0).trim();
      const separator=/^[-\s]*(\d{4})[년.\/-]\s*(\d{1,2})[월.\/-]\s*(\d{1,2})(?:일)?(?:\s*[월화수목금토일]요일)?[-\s]*$/.exec(body);
      if(separator){current=dayString(...separator.slice(1).map(Number));continue;}
      const deadline=/까지|마감|제출/.test(body);
      const date = body.match(absolute);
      const rel = body.match(relative);
      if (!date && !rel) continue;
      const day = date ? dayString(Number(date[1] || current.slice(0,4)), Number(date[2]), Number(date[3]))
        : relativeDay(current, /요일/.test(rel[0]) ? (rel[0].startsWith('이번')?'this_':'next_')+('월화수목금토일'.indexOf(rel[0].at(-3))+1) : ({오늘:'today',내일:'tomorrow',모레:'after_tomorrow'})[rel[0]]);
      body = body.replace(date?.[0] || rel[0], '').trim();
      const hour = body.match(clock);
      let time = '', endTime='';
      if (hour) {
        const numeral = Number(hour[2]);
        const minutes = Number(hour[3] || hour[5] || (hour[4] ? 30 : 0));
        if (numeral < (hour[1] ? 1 : 0) || numeral > (hour[1] ? 12 : 23) || minutes > 59) continue;
        const hours = hour[1] ? numeral % 12 + (hour[1] === '오후' ? 12 : 0) : numeral;
        time = String(hours).padStart(2, '0') + ':' + String(minutes).padStart(2, '0');
        body = body.replace(hour[0], '');
        const until=/^\s*(?:~|–|부터|-)\s*/.exec(body);
        const second=until && body.slice(until[0].length).match(clock);
        if(second && second.index===0){const h=Number(second[2]),period=second[1]||hour[1];endTime=String(period?h%12+(period==='오후'?12:0):h).padStart(2,'0')+':'+String(Number(second[3]||second[5]||(second[4]?30:0))).padStart(2,'0');body=body.slice(until[0].length+second[0].length);}
      }
      const title = body.replace(/^\s*(?:까지|부터|에)\s*/, '').trim();
      if (title) rows.push({title, day, time,endTime,kind:deadline&&!endTime?'deadline':'meeting',status:/취소/.test(body)?'cancelled':'confirmed', owner:speaker?.[1] || speaker?.[2] || '', selected:true});
    }
    return rows;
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
  function eventValues(row) {
    const deadline = row.kind === 'deadline';
    const title = deadline && !row.title.includes('마감') ? row.title+' 마감' : row.title;
    const notes = [];
    if (deadline) notes.push((row.time ? clockLabel(row.time) : row.day)+'까지 '+(/제출|업로드/.test(title)?'제출':'완료'));
    if (row.owner) notes.push('담당자 '+row.owner);
    if (row.description) notes.push(row.description);
    const description = notes.join('\n');
    if (!row.time) return {title,description,start:row.day.replace(/-/g,''),end:shiftDay(row.day,1).replace(/-/g,''),allDay:true};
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
    if (!base || !rule) return '';
    const offsets = {today:0,tomorrow:1,after_tomorrow:2};
    if (Object.hasOwn(offsets,rule)) return shiftDay(base,offsets[rule]);
    const parts = /^(upcoming|this|next)_([1-7])$/.exec(rule);
    if (!parts) return '';
    const weekday = new Date(base + 'T00:00:00Z').getUTCDay() || 7;
    const diff = Number(parts[2]) - weekday;
    return shiftDay(base,parts[1] === 'next' ? diff+7 : parts[1] === 'this' ? diff : (diff+7)%7);
  }
  return {extract,toICS,google,relativeDay,clockLabel};
})();
if (typeof module !== 'undefined') module.exports = TalkCalendar;
