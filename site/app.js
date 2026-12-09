const $ = id => document.getElementById(id);
const buttons = [...document.querySelectorAll('.sample')];
let rows = [], messages = [], generation = 0,  retryAction;
let phase = 'empty', example=false, locked=false, lastError='없음';
let staged=[], zoomTrigger;
const fileHint='받은 .ics 파일을 열고, 원하는 캘린더 앱에서 저장하세요.';
const emptyText = '내 대화 캡처를 올리거나 예시로 바로 체험해 보세요.';
const noEvents = '이 대화에서 날짜가 정해진 일정을 찾지 못했어요';
const unreadable = '글자가 선명하게 보이도록 사진을 잘라 다시 올려주세요';
function element(tag,cls,text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}
function createRow(data={}) {
  const status=data.status || (data.confirmed===false?'undated':'confirmed');
  return {id:Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'),title:'',day:'',time:'',endTime:'',endDay:'',place:'',owner:'',reason:'',change:'',
    evidence:[],kind:/마감|제출/.test(data.title||'')?'deadline':'meeting',...data,status,confirmed:!['undated','cancelled'].includes(status) && data.confirmed!==false,selected:false};
}
function allowed(row) {
  return row.confirmed && row.status !== 'cancelled' && !TalkCalendar.scheduleError(row);
}
function persist() {
  if(phase!=='ready') return;
  // Keep just the transcript lines needed to explain or re-date the saved cards.
  const used=new Set(rows.flatMap(row=>[...row.evidence,row.anchor]));
  const indices=new Map(), evidence=[];
  messages.forEach((message,i)=>{
    if(message.kind==='date' || used.has(i)){indices.set(i,evidence.length);evidence.push(message);}
  });
  const savedRows=rows.map(row=>({...row,evidence:row.evidence.map(i=>indices.get(i)).filter(Number.isInteger),anchor:indices.get(row.anchor)??-1}));
  try {sessionStorage.setItem('talk-results-v2',JSON.stringify({rows:savedRows,messages:evidence,example,base:$('base').value,needsBase:!$('baseLabel').hidden}));} catch {}
}
function inputMode(text) {
  $('textEntry').hidden=!text;
  $('photoEntry').hidden=text;
  $('photoMode').setAttribute('aria-pressed',String(!text));
  $('textMode').setAttribute('aria-pressed',String(text));
}
$('photoMode').onclick=()=>inputMode(false);
$('textMode').onclick=()=>inputMode(true);
const exportActions=$('exportActions');
new ResizeObserver(()=>{
  document.documentElement.style.setProperty('--export-height',exportActions.offsetHeight+'px');
}).observe(exportActions);
function cart() {
  const eligible=rows.filter(allowed), selected=eligible.filter(r=>r.selected);
  const ready=phase==='ready';
  $('toggleAll').hidden=!ready || eligible.length<2;
  $('toggleAll').textContent=selected.length===eligible.length?'선택 해제':'전체 선택';
  $('restart').hidden=!ready;
  $('restart').textContent=example?'내 대화로 해보기':'새 대화 분석하기';
  $('exports').hidden=!ready || !eligible.length;
  $('prompt').hidden=!ready;
  $('prompt').textContent=eligible.length?'캘린더에 담을 일정을 선택하세요':'등록할 일정이 없어요';
  if(selected.length) $('prompt').textContent=selected.length===eligible.length ? eligible.length+'개 모두 선택됨' : eligible.length+'개 중 '+selected.length+'개 선택됨';
  $('heading').textContent=ready?'찾은 일정 '+eligible.length+'개':'찾은 일정';
  $('reviewHint').hidden=!ready || !rows.length;
  document.body.classList.toggle('has-selection',ready && selected.length>0);
  $('download').disabled=!selected.length || locked;
  $('download').textContent=selected.length?'일정 '+selected.length+'개 · 캘린더 파일 받기':'저장할 일정을 선택하세요';
  return selected;
}
function changed() { $('afterDownload').textContent='';$('fileStatus').textContent=fileHint; cart(); persist(); }
function focusResult() {
  if(matchMedia('(max-width:750px)').matches){$('heading').focus({preventScroll:true});$('heading').scrollIntoView({block:'start'});}
}
function formatDay(row) {
  if (!row.day) return '날짜 확인 필요';
  const date = new Date(row.day+'T12:00:00Z');
  const day = (date.getUTCMonth()+1)+'월 '+date.getUTCDate()+'일('+'일월화수목금토'[date.getUTCDay()]+')';
  if (!row.time) {
    if (row.kind === 'deadline') return day + '까지 · 시간 미정';
    return day + (row.endDay && row.endDay !== row.day ? ' ~ ' + row.endDay : '') + ' · 종일';
  }
  return day+' '+TalkCalendar.clockLabel(row.time)+(row.kind==='deadline'?'까지':row.endTime?' ~ '+(row.endDay && row.endDay!==row.day ? row.endDay+' ' : '')+TalkCalendar.clockLabel(row.endTime):'');
}
function card(row,editing=false) {
  const box = element('article','card'), head = element('header'), check = element('input');
  check.type='checkbox';
  box.classList.toggle('cancelled',row.status==='cancelled');
  const title = element('h3'), meta = element('p','meta'), tools = element('div','tools');
  const proof = element('button','proof','근거 보기'), editLabel=row.status==='undated'?'날짜 입력하기':'수정', edit=element('button','edit',editing?'수정 닫기':editLabel);
  const pick=element('label','pick'), when=element('p','when'), tags=element('div','tags');
  pick.append(check);
  box.classList.toggle('undated',row.status==='undated');
  const badge=element('small','exportBadge','파일로 받음');
  const quotes = element('div','quotes'), fields = element('div','fields');
  quotes.hidden = true; fields.hidden = !editing;
  const google=element('a','googleLink','Google 캘린더에서 바로 열기');
  google.target='_blank'; google.rel='noopener noreferrer';
  const refresh = () => {
    google.hidden=!allowed(row);
    if(google.hidden) google.removeAttribute('href');
    else {google.href=TalkCalendar.google(row);google.setAttribute('aria-label',row.title+' · Google 캘린더에서 바로 열기');}

    badge.hidden=!row.exported;
    check.checked=row.selected && allowed(row); check.disabled=!allowed(row);
    check.setAttribute('aria-label',(row.title || '새 일정')+' 선택');
    title.textContent=row.title || '새 일정';
    when.hidden=row.status==='undated' && !row.day;when.textContent=formatDay(row);
    tags.replaceChildren();
    for (const [style,label] of [['cancel',row.status==='cancelled' && '취소됨'],['change',row.change],['deadline',row.kind==='deadline' && '마감']]) {
      if(label) tags.append(element('span','tag '+style,label));
    }
    tags.append(badge);
    meta.textContent = [(!row.confirmed && row.status!=='cancelled')&&row.reason,row.day && row.status!=='cancelled' && TalkCalendar.scheduleError(row),row.place&&'장소  '+row.place,row.owner&&'담당  '+row.owner,!row.confirmed&&!['cancelled','undated'].includes(row.status)&&'확인 필요'].filter(Boolean).join('　');
    cart();
  };
  check.onchange = () => {row.selected=check.checked;changed();};
  for (const i of row.evidence) {
    const msg=messages[i];
    if (msg) {
      const quote=element('blockquote');
      quote.append(element('strong','',msg.speaker||'발화자 미상'),element('p','',msg.text));
      quotes.append(quote);
    }
  }
  proof.disabled=!quotes.children.length;
  proof.setAttribute('aria-expanded','false');
  proof.onclick=()=>{quotes.hidden=!quotes.hidden;proof.setAttribute('aria-expanded',String(!quotes.hidden));proof.textContent=quotes.hidden?'근거 보기':'근거 접기';};
  edit.setAttribute('aria-expanded',String(editing));
  edit.onclick=()=>{fields.hidden=!fields.hidden;edit.setAttribute('aria-expanded',String(!fields.hidden));edit.textContent=fields.hidden?editLabel:'수정 닫기';if (!fields.hidden) fields.querySelector(row.status==='undated'?'input[type=date]':'input').focus();};
  const kindLabel=element('label','','일정 유형'), kind=document.createElement('select');
  for(const [value,label] of [['meeting','약속'],['deadline','마감']]) kind.add(new Option(label,value));
  kind.value=row.kind;kind.onchange=()=>{row.exported=false;row.kind=kind.value;render(row.id);changed();};kindLabel.append(kind);fields.append(kindLabel);
  for (const [key,label,type] of [['title','일정명','text'],['day','날짜','date'],['time','시간','time'],...(row.kind==='deadline'?[]:[['endTime','종료 시간','time'],['endDay','종료 날짜','date']]),['place','장소','text'],['owner','담당자','text']]) {
    const group=element('label','',label), input=element('input');
    input.type=type;input.value=row[key]||''; input.oninput=()=>{row.exported=false;row[key]=input.value;if(key==='day')row.dateEdited=true;refresh();changed();};
    group.append(input);fields.append(group);
  }
  if (!row.confirmed && row.status!=='cancelled') {
    const confirm=element('button','','이 일정 확정');
    confirm.onclick=()=>{const error=TalkCalendar.scheduleError(row);if (error) { $('status').textContent=error;return; }row.confirmed=true;row.status='confirmed';row.reason='';row.selected=true;row.dateEdited=true;render();changed();$('rows').querySelector('[data-id="'+row.id+'"] input').focus();$('status').textContent='일정이 확정되어 목록으로 이동했어요.';};fields.append(confirm);
  }
  box.dataset.id=row.id; head.append(pick,title);tools.append(proof);if(row.status==='undated'){const next=element('div','dateAction');next.append(element('span','','날짜를 입력하면 담을 수 있어요'),edit);tools.append(next);}else if(row.status!=='cancelled') tools.append(edit);tools.append(google);box.append(head,when,tags,meta,tools,quotes,fields);refresh();return box;
}
function render(editId) {
  $('rows').replaceChildren();$('cancelRows').replaceChildren();$('undatedRows').replaceChildren();
  $('heading').textContent=phase==='ready'?'찾은 일정 '+rows.length+'개':'찾은 일정';
  if (phase==='empty') $('rows').append(element('div','outline'));
  if (phase==='loading') $('rows').append(element('div','skeleton'),element('div','skeleton'));
  const ordered = [...rows].sort((a,b)=>(a.day||'9999').localeCompare(b.day||'9999') || (a.time||'').localeCompare(b.time||''));
  for(const r of ordered) (r.status==='cancelled'?$('cancelRows'):r.status==='undated'?$('undatedRows'):$('rows')).append(card(r,r.id===editId));
  $('cancelGroup').hidden=!$('cancelRows').children.length;
  $('undatedGroup').hidden=!$('undatedRows').children.length;
  $('excluded').hidden=$('cancelGroup').hidden && $('undatedGroup').hidden;
  for(const id of ['excluded','cancelGroup','undatedGroup']) $(id).setAttribute('aria-hidden',String($(id).hidden));
  $('rows').setAttribute('aria-busy',String(phase==='loading'));
  for(const id of ['both','photo','textAI','extract','retry','analyze']) $(id).disabled=phase==='loading';
  $('photoBase').disabled=phase==='loading';
  renderPreviews();
  for(const button of $('textSamples').children) button.disabled=phase==='loading';$('add').disabled=phase==='loading';cart();
}
function errorBanner(message='',code='없음') {
  lastError=code;
  $('errorMessage').textContent=message;
  $('errorBanner').hidden=!message;
  $('reportStatus').textContent='';
}
function reset() {
  errorBanner();
  try{sessionStorage.removeItem('talk-results-v2');}catch{} example=false; $('afterDownload').textContent='';$('fileStatus').textContent=fileHint;generation++;rows=[];messages=[];retryAction=null;phase='empty';
  $('base').value='';$('baseLabel').hidden=true;$('retry').hidden=true;
  $('transcript').hidden=true;$('transcript').open=false;$('messages').replaceChildren();
  $('status').textContent=emptyText;render();
  return generation;
}
function updateDates() {
  for (const row of rows) {
    if (!row.dateEdited && row.rule) {
      const previous=messages.slice(0,row.anchor+1).filter(m=>m.kind==='date').at(-1);
      const resolved=TalkCalendar.relativeDay(previous?.day || $('base').value,row.rule);
      if(resolved!==row.day) row.exported=false;
      row.day=resolved;
    }
  }
}
function receive(data,photo) {
  phase='ready';$('transcript').querySelector('summary').textContent=data.restored?'저장된 일정 근거 보기':'읽어낸 대화 보기';if(data.textBase) $('base').value=data.textBase;example=!!data.example;messages=data.messages||[];
  if (photo && !data.readable) {phase='unreadable';$('status').textContent=unreadable;render();return;}
  for (const m of messages) $('messages').append(element('li','',m.kind==='date'?m.text:[m.speaker||'발화자 미상',m.clock,m.text].filter(Boolean).join(' · ')));
  $('transcript').hidden=!messages.length;
  rows=data.events.map(e=>createRow({...e,evidence:[...new Set(e.evidence||[])].slice(0,2)}));
  const needsBase=photo && (!messages.some(m=>m.kind==='date' && m.day) ||
    rows.some(r=>r.rule && !messages.slice(0,r.anchor+1).some(m=>m.kind==='date' && m.day)));
  $('baseLabel').hidden=!needsBase;
  updateDates();
  $('status').textContent=(example?'예시 결과':'')+(rows.length?'':noEvents);render();persist();focusResult();
}
$('base').onchange=()=>{updateDates();render();changed();};
function clearPreview() {
  staged.forEach(item=>URL.revokeObjectURL(item.url));staged=[];renderPreviews();$('uploadNotice').textContent='';
}
async function send(path,body,type) {
  const response=await fetch(path,{method:'POST',body,headers:type ? {'Content-Type':type} : {},signal:AbortSignal.timeout(175000)});
  const data=await response.json().catch(()=>({}));
  if (!response.ok || !Array.isArray(data.events)) { lastError='HTTP '+response.status;throw Error(data.error || '서버에 연결하지 못했어요. 잠시 뒤 다시 시도하세요.'); }
  return data;
}
async function run(getData,photo,retry) {
  const ticket=reset();
  phase='loading';$('status').textContent='대화에서 일정을 찾고 있어요';render();
  try {
    const data=await getData(ticket);
    if (ticket!==generation) return;
    receive(data,photo);
  } catch (err) {
    if (ticket!==generation) return;
    phase='error';$('status').textContent='';errorBanner(err.name==='TimeoutError'?'분석 시간이 초과됐어요. 사진을 줄여 다시 시도하세요.':err instanceof TypeError?'네트워크 연결을 확인하고 다시 시도하세요.':err.message || '분석 요청에 실패했어요.',err.name==='TimeoutError'?'Timeout':lastError==='없음'?'Analysis':lastError);
    retryAction=retry;$('retry').hidden=false;render();
  }
  if (matchMedia('(max-width:750px)').matches) $('result').scrollIntoView({block:'start'});
}
async function prepareImage(file) {
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || !file.size || file.size>8*1024*1024) throw Error('각각 8MB 이하의 PNG, JPG, WEBP 사진을 선택하세요.');
  if(file.size<2*1024*1024 || !window.createImageBitmap) return file;
  const bitmap=await createImageBitmap(file);
  try {
    const scale=Math.min(1,Math.max(5000/Math.max(bitmap.width,bitmap.height),720/Math.min(bitmap.width,bitmap.height)));
    const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
    const compressed=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',0.94));
    return compressed && compressed.size<file.size ? compressed : file;
  } finally {bitmap.close();}
}
function renderPreviews() {
  $('previews').replaceChildren();
  staged.forEach((item,i)=>{
    const row=element('div','stagedPhoto'), view=element('button'), thumb=element('img');
    thumb.src=item.url;thumb.alt='';view.append(element('span','ordinal',String(i+1)),thumb,element('span','filename',item.file.name));
    view.setAttribute('aria-label',(i+1)+'번째 사진 '+item.file.name+' 확대');
    view.onclick=()=>openPhoto(item.url,view);
    const remove=element('button','removePhoto','×');
    remove.setAttribute('aria-label',item.file.name+' 삭제');
    remove.onclick=()=>{URL.revokeObjectURL(item.url);staged.splice(i,1);renderPreviews();$('retry').hidden=true;retryAction=null;};
    remove.disabled=phase==='loading';
    const order=element('div','orderControls');
    for(const [offset,label] of [[-1,'앞으로'],[1,'뒤로']]){
      const dest=i+offset, move=element('button','',label);
      move.disabled=phase==='loading'||dest<0||dest>=staged.length;
      move.setAttribute('aria-label',item.file.name+' '+label);
      move.onclick=()=>{
        staged.splice(dest,0,staged.splice(i,1)[0]);
        renderPreviews();
        $('previews').children[dest].querySelector('button').focus();
        $('uploadNotice').textContent=item.file.name+' · '+(dest+1)+'번째 사진';
      };
      order.append(move);
    }
    row.append(view,order,remove);$('previews').append(row);
  });
  $('analyze').hidden=!staged.length;
  $('analyze').textContent='선택한 사진 '+staged.length+'장 분석';
}
function stageFiles(files) {
  if(!files.length) return;
  if(staged.length+files.length>3){$('uploadNotice').textContent='최대 3장까지 선택할 수 있어요. 기존 사진을 삭제하고 추가하세요.';return;}
  if(files.some(f=>!['image/png','image/jpeg','image/webp'].includes(f.type)||!f.size||f.size>8*1024*1024)){
    $('uploadNotice').textContent='각각 8MB 이하의 PNG, JPG, WEBP 사진을 선택하세요.';return;
  }
  staged.push(...files.map(file=>({file,url:URL.createObjectURL(file)})));
  staged.sort((a,b)=>a.file.name.localeCompare(b.file.name,'ko',{numeric:true}));
  $('uploadNotice').textContent='순서를 확인한 뒤 분석을 눌러주세요.';$('retry').hidden=true;retryAction=null;renderPreviews();
}
function analyzeFiles() {
  if(phase==='loading'||!staged.length)return;
  if(!$('photoBase').reportValidity()) return;
  const base=$('photoBase').value;
  const files=staged.map(item=>item.file);
  return run(async ()=>{
    const prepared=await Promise.all(files.map(prepareImage));
    const form=new FormData();
    prepared.forEach((file,i)=>form.append('photos',file,'capture-'+i));
    const path='/api/photo?base='+encodeURIComponent(base);
    const data=await (prepared.length===1?send(path,prepared[0],prepared[0].type):send(path,form));
    return {...data,textBase:base};
  },true,analyzeFiles);
}
$('analyze').onclick=analyzeFiles;
function openPhoto(src,trigger) {
  zoomTrigger=trigger;const img=element('img');img.alt='확대한 대화 원본';img.src=src;
  $('zoomExample').hidden=!buttons.includes(trigger);
  $('zoom').hidden=false;$('zoom').setAttribute('aria-hidden','false');
  $('zoom').insertBefore(img,$('zoomExample'));$('zoom').showModal();$('zoom').scrollTop=0;
}
buttons.forEach(b=>b.onclick=()=>openPhoto(b.querySelector('img').src,b));
$('both').onclick=()=>{clearPreview();reset();receive({...exampleConversation,example:true},false);};
$('photo').onchange=e=>{const files=Array.from(e.target.files);e.target.value='';stageFiles(files);};
$('closeZoom').onclick=()=>$('zoom').close();
$('zoom').onclick=e=>{if(e.target===$('zoom')) $('zoom').close();};
$('zoomExample').onclick=()=>{zoomTrigger=null;$('zoom').close();$('both').click();$('heading').focus();};
$('zoom').onclose=()=>{$('zoom').hidden=true;$('zoom').setAttribute('aria-hidden','true');$('zoom').querySelector('img')?.remove();zoomTrigger?.focus();};
$('retry').onclick=()=>retryAction?.();
$('photoBase').value=$('textBase').value=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
function useText(ai) {
  const chat=$('chat').value.trim(),base=$('textBase').value;
  if(new TextEncoder().encode(JSON.stringify({chat,base})).length>16000 && ai){$('status').textContent='AI 분석은 16KB 이하의 대화로 나눠 주세요.';return;}
  if(!chat || !base){$('status').textContent='대화 원문과 기준일을 입력하세요.';return;}
  clearPreview();
  if(ai) return run(async()=>({...await send('/api/extract',JSON.stringify({chat,base}),'application/json'),textBase:base}),false,()=>useText(true));
  reset();receive(TalkCalendar.extractConversation(chat,base),false);
}
$('extract').onclick=()=>useText(false);$('textAI').onclick=()=>useText(true);
const textExamples = [
  '[민지] 12월 7일 오후 2시 기획 회의\n[지훈] 12월 8일까지 화면 초안 공유\n[승원] 12월 10일 오후 4시 발표 리허설',
  '[수빈] 내일 오전 10시 미적분 문제 풀이\n[도윤] 모레까지 기출 풀이 업로드',
  '[예린] 12월 12일 오후 1시 수원역에서 점심\n[준호] 12월 12일 오후 3시 전시 관람'
];
[...$('textSamples').children].forEach((button,i) => button.onclick=()=>{
  $('chat').value=textExamples[i];$('textBase').value='2026-12-05';useText(false);
});
$('add').onclick=()=>{phase='ready';const row=createRow();rows.push(row);$('status').textContent='일정명과 날짜를 입력한 뒤 선택하세요.';render(row.id);$('rows').querySelector('[data-id="'+row.id+'"] .fields input').focus();};
$('download').onclick=()=>{
  if(locked) return;
  const selected=cart();if(!selected.length)return;
  locked=true;cart();persist();
  try {
    errorBanner();
    const blob=new Blob([TalkCalendar.toICS(selected)],{type:'text/calendar;charset=utf-8'});
    const stamp = new Date().toISOString().replace(/[-:.]/g, '');
    const suffix = Array.from(crypto.getRandomValues(new Uint8Array(4)), byte => byte.toString(16).padStart(2, '0')).join('');
    const url = URL.createObjectURL(blob);
    const a = element('a');
    a.href = url;
    const title = Array.from(selected[0].title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').trim())
      .slice(0, 48).join('').trim() || '일정';
    const additional = selected.length > 1 ? ` 외 ${selected.length - 1}개` : '';
    a.download = `${title}${additional}_${stamp}_${suffix}.ics`;
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    selected.forEach(row=>row.exported=true);render();persist();
    $('afterDownload').textContent='받은 파일을 열고 ‘캘린더에 저장’을 누르세요.';$('fileStatus').textContent='';
  } catch {errorBanner('파일 생성에 실패했어요. 날짜와 시간을 확인하고 다시 눌러주세요.','Export');}
  setTimeout(()=>{locked=false;cart();},1200);
};
$('report').onclick=async()=>{
  const info='톡투캘 | '+new Date().toISOString()+' | 상태 '+phase+' | 오류 '+lastError;
  try{await navigator.clipboard.writeText(info);$('reportStatus').textContent='오류 정보를 복사했어요.';}
  catch{$('reportStatus').textContent=info;}
};
$('toggleAll').onclick=()=>{
  const eligible=rows.filter(allowed), select=eligible.some(row=>!row.selected);
  eligible.forEach(row=>row.selected=select);render();changed();
};
$('restart').onclick=()=>{
  clearPreview();reset();$('chat').value='';$('photo').value='';inputMode(false);
  $('photoBase').value=$('textBase').value=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
  $('reportStatus').textContent='';lastError='없음';$('inputHeading').focus({preventScroll:true});$('inputHeading').scrollIntoView({block:'start'});
};
function initialize(){
  let saved;
  try{saved=JSON.parse(sessionStorage.getItem('talk-results-v2'));}catch{}
  reset();
  const url = new URL(location.href);
  const demo = url.searchParams.get('demo') === '1';
  if (demo) {
    url.searchParams.delete('demo');
    history.replaceState(history.state, '', url);
  }
  if (!Array.isArray(saved?.rows) || !Array.isArray(saved.messages)) {
    if (demo) $('both').click();
    return;
  }
  receive({events:saved.rows,messages:saved.messages,example:saved.example,restored:true},false);
  rows=saved.rows;$('base').value=saved.base||'';$('baseLabel').hidden=!saved.needsBase;render();persist();
}
$('kakaoNotice').hidden=!/KAKAOTALK/i.test(navigator.userAgent);
initialize();
