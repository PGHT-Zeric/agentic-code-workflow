// The task board page: one self-contained HTML document laid out as a spreadsheet.
// Task text is only ever set as .value or .textContent, never as HTML.
export const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>aca tasks</title>
<style>
:root{color-scheme:light dark;--bg:#f5f6f8;--card:#fff;--head:#f9fafb;--fg:#111827;--mute:#6b7280;--line:#e5e7eb;--hover:#f3f6ff;--acc:#4f46e5;--shadow:0 1px 2px rgba(16,24,40,.06),0 1px 3px rgba(16,24,40,.08);
 --open:#b7791f;--doing:#2563eb;--done:#16a34a;--stopped:#dc2626;--high:#dc2626;--medium:#7c3aed;--low:#6b7280}
@media(prefers-color-scheme:dark){:root{--bg:#0e1116;--card:#161b22;--head:#1b2129;--fg:#e8ecf1;--mute:#8b95a3;--line:#262d36;--hover:#1c2432;--acc:#818cf8;--shadow:0 1px 2px rgba(0,0,0,.4);
 --open:#f5b84a;--doing:#6ea8ff;--done:#4ade80;--stopped:#f87171;--high:#f87171;--medium:#a78bfa;--low:#9ca3af}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.45 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
button,select,input,textarea{font:inherit;color:inherit}
main{max-width:1180px;margin:0 auto;padding:28px 20px 60px}
header{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:18px}
h1{font-size:24px;letter-spacing:-.02em;margin:0}.sub{color:var(--mute);margin-top:2px}
.prog{min-width:220px;flex:0 1 280px}.prog .l{display:flex;justify-content:space-between;color:var(--mute);font-size:12px;margin-bottom:6px}
.bar{height:8px;border-radius:99px;background:var(--line);overflow:hidden}.bar i{display:block;height:100%;background:var(--done);border-radius:99px;transition:width .3s}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:18px}
.stat{background:var(--card);border-radius:12px;box-shadow:var(--shadow);border:1px solid var(--line);padding:14px 16px;border-top:3px solid var(--c)}
.stat b{display:block;font-size:26px;line-height:1.1;letter-spacing:-.02em}.stat span{color:var(--mute);font-size:12px;text-transform:uppercase;letter-spacing:.06em}
.tools{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:12px}
.search{flex:1;min-width:200px;max-width:340px;border:1px solid var(--line);background:var(--card);border-radius:10px;padding:8px 12px 8px 34px;outline:0;box-shadow:var(--shadow);
 background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%239ca3af' stroke-width='2' viewBox='0 0 24 24'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='m20 20-3.5-3.5'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:10px 50%}
.search:focus{border-color:var(--acc)}
.seg{display:inline-flex;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:3px;box-shadow:var(--shadow);flex-wrap:wrap}
.seg button{border:0;background:transparent;border-radius:7px;padding:5px 12px;cursor:pointer;color:var(--mute)}
.seg button em{font-style:normal;opacity:.7;margin-left:4px;font-size:12px}
.seg button.on{background:var(--acc);color:#fff}.seg button.on em{opacity:.85}
.sheet{background:var(--card);border:1px solid var(--line);border-radius:14px;box-shadow:var(--shadow);overflow:auto;max-height:calc(100vh - 330px);min-height:180px}
table{border-collapse:separate;border-spacing:0;width:100%;table-layout:fixed}
th{position:sticky;top:0;z-index:1;background:var(--head);text-align:left;font-size:11px;font-weight:600;color:var(--mute);text-transform:uppercase;letter-spacing:.07em;
 padding:11px 12px;border-bottom:1px solid var(--line);cursor:pointer;user-select:none;white-space:nowrap}
th:hover{color:var(--fg)}
td{border-bottom:1px solid var(--line);padding:0;vertical-align:middle}
tbody tr:last-child td{border-bottom:0}tbody tr:hover td{background:var(--hover)}
td.n{padding:0 12px;color:var(--mute);font:12px ui-monospace,SFMono-Regular,Menlo,monospace}
td input,td textarea{width:100%;border:0;background:transparent;padding:11px 12px;outline:0;display:block}
td textarea{resize:none;overflow:hidden;min-height:40px;color:var(--mute)}
td.tt input{font-weight:500}
td:focus-within{box-shadow:inset 0 0 0 2px var(--acc);background:var(--card)}
td.st,td.pr{padding:0 8px}
select.pill{appearance:none;-webkit-appearance:none;border:0;border-radius:99px;padding:4px 12px 4px 22px;font-size:12px;font-weight:600;cursor:pointer;outline:0;color:var(--c);
 background:color-mix(in srgb,var(--c) 14%,transparent);position:relative;background-image:radial-gradient(circle,var(--c) 3px,transparent 3.5px);background-size:8px 8px;background-repeat:no-repeat;background-position:9px 50%}
select.pill option{color:var(--fg);background:var(--card);font-weight:400}
select.pill:focus-visible{box-shadow:0 0 0 2px var(--acc)}
[data-v=open]{--c:var(--open)}[data-v=doing]{--c:var(--doing)}[data-v=done]{--c:var(--done)}[data-v=stopped]{--c:var(--stopped)}
[data-v=high]{--c:var(--high)}[data-v=medium]{--c:var(--medium)}[data-v=low]{--c:var(--low)}
tr.done td.tt input,tr.stopped td.tt input{text-decoration:line-through;color:var(--mute)}
tr.add td{background:var(--head);border-bottom:1px solid var(--line)}tr.add input::placeholder{color:var(--mute)}
.x{width:100%;height:40px;border:0;background:transparent;color:var(--mute);cursor:pointer;font-size:16px;border-radius:8px;opacity:0;transition:opacity .15s}
tr:hover .x,.x:focus-visible,.x.sure{opacity:1}.x:hover,.x.sure{color:var(--stopped);font-weight:600;font-size:13px}
.empty td{text-align:center;color:var(--mute);padding:40px 12px}
.toast{position:fixed;right:20px;bottom:20px;background:var(--fg);color:var(--bg);border-radius:10px;padding:8px 14px;font-size:13px;box-shadow:0 6px 20px rgba(0,0,0,.25);opacity:0;transform:translateY(6px);transition:.2s;pointer-events:none}
.toast.show{opacity:1;transform:none}.toast.bad{background:var(--stopped);color:#fff}
@media(max-width:720px){.stats{grid-template-columns:repeat(2,1fr)}}
</style></head><body><main>
<header><div><h1>Tasks</h1><div class="sub">Click any cell to edit. Changes save to <code>mem/TASKS.md</code>.</div></div>
<div class="prog"><div class="l"><span id="plabel"></span><span id="ppct"></span></div><div class="bar"><i id="pbar" style="width:0"></i></div></div></header>
<div class="stats" id="stats"></div>
<div class="tools"><input class="search" type="search" id="q" placeholder="Search tasks"><div class="seg" id="tabs"></div></div>
<div class="sheet"><table>
<colgroup><col style="width:68px"><col style="width:36%"><col style="width:148px"><col style="width:124px"><col><col style="width:60px"></colgroup>
<thead><tr id="head"></tr></thead><tbody id="rows"></tbody></table></div>
<div class="toast" id="msg"></div>
</main>
<script>
const TOKEN='__TOKEN__';
const STATUS={open:'Pending',doing:'In progress',done:'Complete',stopped:'Stopped'};
const LEVEL={high:'High',medium:'Medium',low:'Low'};
const COLS=[['id','ID'],['title','Task'],['status','Status'],['priority','Priority'],['body','Notes']];
const ORDER={status:Object.keys(STATUS),priority:Object.keys(LEVEL)};
let tasks=[],filter='active',query='',sort={key:'priority',dir:1},removing=null,newLevel='medium';
const $=(id)=>document.getElementById(id);
const el=(tag,props={},...kids)=>{const n=document.createElement(tag);Object.assign(n,props);n.append(...kids);return n};
let toast;
const say=(text,bad)=>{const m=$('msg');clearTimeout(toast);m.textContent=text;m.className='toast'+(text?' show':'')+(bad?' bad':'');toast=setTimeout(()=>m.classList.remove('show'),bad?4000:1400)};
async function api(method,path,body){
  const r=await fetch('/api/tasks'+path,{method,headers:{'content-type':'application/json','x-aca-token':TOKEN},body:body&&JSON.stringify(body)});
  const j=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(j.error||r.statusText);
  return j;
}
async function reload(){tasks=await api('GET','')}
async function act(fn,redraw=true){
  say('');
  try{await fn();say('Saved')}catch(e){say(e.message,true);await reload().catch(()=>{});redraw=true}
  if(redraw)draw();
}
const rank=(t,key)=>ORDER[key]?ORDER[key].indexOf(t[key]):key==='id'?Number(t.id.slice(2)):String(t[key]).toLowerCase();
function visible(){
  const q=query.trim().toLowerCase();
  const list=tasks.filter(t=>(filter==='all'||(filter==='active'?t.status==='open'||t.status==='doing':t.status===filter))
    &&(!q||(t.title+' '+t.body).toLowerCase().includes(q)));
  const tie=(a,b)=>Number(a.id.slice(2))-Number(b.id.slice(2));
  return list.sort((a,b)=>{const x=rank(a,sort.key),y=rank(b,sort.key);return (x<y?-1:x>y?1:tie(a,b))*sort.dir});
}
const grow=(ta)=>{ta.style.height='auto';ta.style.height=ta.scrollHeight+'px'};
function textCell(cls,t,field,make){
  const c=make(t[field]);let saved=t[field];
  const commit=()=>{if(c.value===saved)return;const v=c.value;
    act(async()=>{await api('PATCH','/'+t.id,{[field]:v});t[field]=saved=v},false)};
  c.onblur=commit;
  c.onkeydown=(e)=>{
    if(e.key==='Escape'){c.value=saved;c.blur()}
    else if(e.key==='Enter'&&(c.tagName==='INPUT'||!e.shiftKey)){e.preventDefault();c.blur();const next=c.closest('tr').nextElementSibling?.querySelector('.'+cls+' '+c.tagName);next?.focus()}};
  return el('td',{className:cls},c);
}
function pick(map,value,onchange){
  const s=el('select',{className:'pill'});s.dataset.v=value;for(const k in map)s.append(el('option',{value:k,textContent:map[k],selected:k===value}));
  s.onchange=()=>{s.dataset.v=s.value;onchange(s.value)};return s;
}
function taskRow(t){
  const del=el('button',{className:'x'+(removing===t.id?' sure':''),textContent:removing===t.id?'Sure?':'\\u00d7',title:'Delete this task',onclick:()=>{
    if(removing!==t.id){removing=t.id;draw();return}removing=null;act(async()=>{await api('DELETE','/'+t.id);tasks=tasks.filter(x=>x!==t)})}});
  const notes=textCell('nt',t,'body',(v)=>{const a=el('textarea',{value:v,rows:1});setTimeout(()=>grow(a));a.oninput=()=>grow(a);return a});
  return el('tr',{className:t.status},
    el('td',{className:'n',textContent:t.id}),
    textCell('tt',t,'title',(v)=>el('input',{value:v})),
    el('td',{className:'st'},pick(STATUS,t.status,(v)=>act(async()=>{await api('PATCH','/'+t.id,{status:v});t.status=v}))),
    el('td',{className:'pr'},pick(LEVEL,t.priority,(v)=>act(async()=>{await api('PATCH','/'+t.id,{priority:v});t.priority=v}))),
    notes,el('td',{},del));
}
function addRow(){
  const title=el('input',{placeholder:'+ New task: type a title, press Enter'});
  const level=pick(LEVEL,newLevel,(v)=>{newLevel=v});
  const notes=el('input',{placeholder:'Notes (optional)'});
  const submit=async(e)=>{
    if(e.key!=='Enter'||!title.value.trim())return;
    const body={title:title.value,priority:newLevel,body:notes.value};
    title.value=notes.value='';
    await act(async()=>{await api('POST','',body);await reload()});
    $('rows').querySelector('tr.add input').focus();
  };
  title.onkeydown=notes.onkeydown=submit;
  return el('tr',{className:'add'},el('td',{className:'n',textContent:'new'}),el('td',{},title),el('td',{}),el('td',{},level),el('td',{},notes),el('td',{}));
}
function draw(){
  const head=$('head');head.replaceChildren();
  for(const [key,label] of COLS)head.append(el('th',{textContent:label+(sort.key===key?(sort.dir>0?' \\u25b2':' \\u25bc'):''),onclick:()=>{
    sort={key,dir:sort.key===key?-sort.dir:1};draw()}}),);
  head.append(el('th',{style:'cursor:default'}));
  const tabs=$('tabs');tabs.replaceChildren();
  const count=(k)=>tasks.filter(t=>k==='all'||(k==='active'?t.status==='open'||t.status==='doing':t.status===k)).length;
  for(const [k,label] of [['active','Open'],['open','Pending'],['doing','In progress'],['done','Complete'],['stopped','Stopped'],['all','All']])
    tabs.append(el('button',{className:k===filter?'on':'',onclick:()=>{filter=k;draw()}},label,el('em',{textContent:count(k)})));
  const stats=$('stats');stats.replaceChildren();
  for(const k of Object.keys(STATUS)){const c=el('div',{className:'stat'},el('b',{textContent:count(k)}),el('span',{textContent:STATUS[k]}));c.dataset.v=k;stats.append(c)}
  const total=count('all'),done=count('done'),pct=total?Math.round(done/total*100):0;
  $('plabel').textContent=done+' of '+total+' complete';$('ppct').textContent=pct+'%';$('pbar').style.width=pct+'%';
  const keep=document.activeElement;const typing=keep&&keep.closest&&keep.closest('tr.add')?keep.value:null;
  const body=$('rows');const rows=visible();
  body.replaceChildren(addRow(),...rows.map(taskRow));
  if(!rows.length)body.append(el('tr',{className:'empty'},el('td',{colSpan:6,textContent:query?'No tasks match your search.':'Nothing here yet. Add a task in the row above.'})));
  if(typing!==null)body.querySelector('tr.add input').value=typing;
}
$('q').oninput=(e)=>{query=e.target.value;draw()};
act(reload);
</script></body></html>
`;
