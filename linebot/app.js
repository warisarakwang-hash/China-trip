// หน้าเว็บแอป Ngern Rao (เปิดจากปุ่มในแชท LINE)
export const APP_HTML = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Ngern Rao</title><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Kanit:wght@400;500;600&family=Sarabun:wght@400;600&display=swap" rel="stylesheet">
<style>
:root{--blue:#2D6FD6;--ink:#10233F;--muted:#6B7A90;--bg:#F3F7FC;--card:#fff;--line:#E3EAF3;--in:#1E9E7A;--yel:#FFD66B}
*{box-sizing:border-box}body{margin:0;font-family:Sarabun,system-ui,sans-serif;background:var(--bg);color:var(--ink);padding-bottom:84px}
h1,h2,.k{font-family:Kanit,sans-serif;font-weight:600}
header{background:var(--blue);color:#fff;padding:18px 18px 54px}header h1{margin:0;font-size:22px}header small{opacity:.85}
.month{display:flex;align-items:center;gap:8px;margin-top:10px}.month button{background:rgba(255,255,255,.2);border:0;color:#fff;border-radius:10px;width:34px;height:34px;font-size:18px}
.month span{font-family:Kanit;font-size:18px;min-width:120px;text-align:center}
main{padding:0 14px;margin-top:-40px}.card{background:var(--card);border-radius:18px;padding:16px;margin-bottom:12px;box-shadow:0 1px 3px rgba(16,35,63,.06)}
.tiles{display:grid;grid-template-columns:1fr 1fr;gap:10px}.tile .l{color:var(--muted);font-size:13px}.tile .v{font-family:Kanit;font-size:22px;font-weight:600;margin-top:2px}
.out{color:var(--blue)}.inc{color:var(--in)}.neg{color:#C2410C}
h2{font-size:17px;margin:0 0 10px}
.bar{display:flex;align-items:center;gap:8px;margin:8px 0}.bar .n{width:88px;font-size:14px}.bar .t{flex:1;height:12px;background:var(--line);border-radius:6px;overflow:hidden}.bar .t i{display:block;height:100%;background:var(--blue);border-radius:6px}.bar .a{width:74px;text-align:right;font-size:14px;font-variant-numeric:tabular-nums}
svg text{font-size:11px;fill:var(--muted)}
.day{font-family:Kanit;font-size:14px;color:var(--muted);margin:14px 4px 6px}
.tx{display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--line)}.tx:first-child{border-top:0}
.tx .ic{width:34px;height:34px;border-radius:10px;background:#E8F0FC;display:grid;place-items:center;font-size:16px}
.tx .m{flex:1;min-width:0}.tx .m b{display:block;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tx .m small{color:var(--muted)}
.tx .a{font-family:Kanit;font-weight:500;font-variant-numeric:tabular-nums}.tx button{border:0;background:none;color:#9AA7B8;font-size:18px;padding:4px 6px}
.chips{display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;margin-bottom:6px}.chips button{border:0;border-radius:999px;padding:7px 14px;background:#E8F0FC;color:var(--ink);font-family:Kanit;white-space:nowrap}.chips button.on{background:var(--blue);color:#fff}
.bill{display:flex;align-items:center;gap:10px;padding:12px 0;border-top:1px solid var(--line)}.bill:first-child{border-top:0}.bill .s{font-size:20px}.bill .m{flex:1}.bill small{color:var(--muted)}
.empty{text-align:center;color:var(--muted);padding:30px 0}
nav{position:fixed;left:0;right:0;bottom:0;background:#fff;border-top:1px solid var(--line);display:flex;padding:8px 0 calc(8px + env(safe-area-inset-bottom))}
nav button{flex:1;border:0;background:none;font-family:Kanit;font-size:13px;color:var(--muted);display:flex;flex-direction:column;align-items:center;gap:2px}nav button b{font-size:20px;font-weight:400}nav button.on{color:var(--blue)}
.tip{font-size:13px;color:var(--muted);margin-top:8px}
.btn{border:0;border-radius:12px;padding:9px 14px;background:var(--blue);color:#fff;font-family:Kanit;font-size:14px}.btn.ghost{background:#E8F0FC;color:var(--blue)}
.fab{position:fixed;right:18px;bottom:calc(84px + env(safe-area-inset-bottom));width:58px;height:58px;border-radius:50%;border:0;background:var(--blue);color:#fff;font-size:30px;box-shadow:0 6px 16px rgba(45,111,214,.35)}
.sheet{position:fixed;inset:0;background:rgba(16,35,63,.4);display:flex;align-items:flex-end;z-index:9}.sheet>div{background:#fff;width:100%;border-radius:22px 22px 0 0;padding:20px 18px calc(20px + env(safe-area-inset-bottom))}
.seg{display:flex;background:#E8F0FC;border-radius:12px;padding:4px;margin-bottom:12px}.seg button{flex:1;border:0;background:none;padding:9px;border-radius:9px;font-family:Kanit;font-size:15px;color:var(--muted)}.seg button.on{background:#fff;color:var(--ink)}
.in{width:100%;border:1px solid var(--line);border-radius:12px;padding:12px;font-size:17px;margin-bottom:10px;font-family:inherit}.amt{font-family:Kanit;font-size:28px;text-align:right}
.debt{padding:12px 0;border-top:1px solid var(--line)}.debt:first-child{border-top:0}.debt .r{display:flex;justify-content:space-between;align-items:center;gap:8px}.prog{height:10px;background:var(--line);border-radius:6px;margin:8px 0 4px;overflow:hidden}.prog i{display:block;height:100%;background:var(--in)}
.who{font-size:11px;background:#EEF2F7;color:var(--muted);border-radius:6px;padding:1px 6px;margin-left:4px}
</style></head><body>
<header><h1>Ngern Rao</h1><small id="sub">กำลังโหลด…</small><div class="month"><button id="prev">‹</button><span id="mname"></span><button id="next">›</button></div></header>
<main id="main"></main>
<button class="fab" id="fab" aria-label="จดรายการ">+</button><div id="sheet"></div>
<nav><button data-t="sum" class="on"><b>◔</b>สรุป</button><button data-t="list"><b>☰</b>รายการ</button><button data-t="bills"><b>🧾</b>บิล</button><button data-t="debts"><b>💳</b>หนี้</button></nav>
<script>
const q=new URLSearchParams(location.search),U=q.get('u'),S=q.get('s');
const TH=['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
const B=n=>'฿'+Math.round(n).toLocaleString('th-TH');
const ICON={'กิน':'🍚','เดินทาง':'🚗','บ้าน':'🏠','สัตว์เลี้ยง':'🐱','สุขภาพ':'💊','บันเทิง':'🎬','หนี้/ผ่อน':'💳','บิล':'🧾','รายรับ':'💰'};
let tab='sum',ym=null,D=null,cat=null;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
async function load(){const r=await fetch('/api/data?u='+encodeURIComponent(U)+'&s='+encodeURIComponent(S)+(ym?'&m='+ym:''));if(!r.ok){document.getElementById('main').innerHTML='<div class="card empty">ลิงก์นี้ใช้ไม่ได้ ลองกดปุ่มเปิดแอปจากแชทอีกครั้ง</div>';return}D=await r.json();ym=D.ym;draw()}
function mname(k){const[y,m]=k.split('-').map(Number);return TH[m-1]+' '+(y+543)}
function draw(){document.getElementById('mname').textContent=mname(ym);document.getElementById('sub').textContent='อัปเดต '+new Date().toLocaleTimeString('th-TH',{hour:'2-digit',minute:'2-digit'});
document.getElementById('next').disabled=ym>=D.now;const M=document.getElementById('main');M.innerHTML=tab==='sum'?sum():tab==='list'?list():tab==='bills'?bills():debts();
M.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{if(!confirm('ลบรายการนี้?'))return;await fetch('/api/del?u='+encodeURIComponent(U)+'&s='+encodeURIComponent(S)+'&id='+b.dataset.del,{method:'POST'});load()});
M.querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>{cat=b.dataset.cat||null;draw()});
M.querySelectorAll('[data-pb]').forEach(b=>b.onclick=async()=>{const r=await api('/api/paybill',{},'&id='+b.dataset.pb);toast(r.msg);load()});
M.querySelectorAll('[data-pd]').forEach(b=>b.onclick=async()=>{const d=D.debts.find(x=>x.id==b.dataset.pd);const v=prompt('จ่ายหนี้ '+d.name+' เท่าไหร่?',d.minpay||'');if(!v)return;const r=await api('/api/paydebt',{amt:v},'&id='+d.id);toast(r.msg);load()});
M.querySelectorAll('[data-inv]').forEach(b=>b.onclick=async()=>{const r=await fetch('/api/invite?u='+encodeURIComponent(U)+'&s='+encodeURIComponent(S)).then(r=>r.json());sheet('<h2>ชวนคนในบ้าน</h2><p class="tip">ส่งลิงก์นี้ให้คนในบ้าน เปิดในมือถือแล้วใส่ชื่อ จะเห็นและจดรายการชุดเดียวกัน ไม่ต้องมี LINE</p><input class="in" readonly value="'+r.link+'"><button class="btn" style="width:100%;padding:13px" id="cp">คัดลอกลิงก์</button>');document.getElementById('cp').onclick=async()=>{try{await navigator.clipboard.writeText(r.link)}catch(e){}toast('คัดลอกลิงก์แล้ว');sheet('')}});}
function sum(){const t=D.totals,bal=t.in-t.out,mx=Math.max(1,...D.cats.map(c=>c.s));
let h='<div class="card tiles"><div class="tile"><div class="l">รายจ่าย</div><div class="v out">'+B(t.out)+'</div></div><div class="tile"><div class="l">รายรับ</div><div class="v inc">'+B(t.in)+'</div></div><div class="tile"><div class="l">คงเหลือ</div><div class="v '+(bal<0?'neg':'')+'">'+B(bal)+'</div></div><div class="tile"><div class="l">เฉลี่ยใช้ต่อวัน</div><div class="v">'+B(t.out/Math.max(1,D.days))+'</div></div></div>';
if(D.enough)h+='<div class="card"><pre style="white-space:pre-wrap;font:inherit;font-size:14px;line-height:1.6;margin:0">'+esc(D.enough)+'</pre></div>';
h+='<div class="card"><h2>6 เดือนล่าสุด</h2>'+chart()+'<div class="tip"><span class="out">■</span> รายจ่าย &nbsp; <span class="inc">■</span> รายรับ</div></div>';
h+='<div class="card"><h2>รายจ่ายตามหมวด</h2>'+(D.cats.length?D.cats.map(c=>'<div class="bar"><div class="n">'+(ICON[c.cat]||'📦')+' '+esc(c.cat)+'</div><div class="t"><i style="width:'+(c.s/mx*100)+'%"></i></div><div class="a">'+B(c.s)+'</div></div>').join(''):'<div class="empty">ยังไม่มีรายจ่ายเดือนนี้</div>')+'</div>';
const dt=D.debts.reduce((a,d)=>a+d.bal,0);if(D.debts.length)h+='<div class="card"><h2>หนี้คงเหลือ</h2><div class="k" style="font-size:24px">'+B(dt)+'</div><div class="tip">'+D.debts.length+' ก้อน · ดูรายละเอียดที่แท็บหนี้</div></div>';
h+='<div class="card"><h2>คนในบ้าน</h2><div>'+D.members.map(m=>esc(m.name)+(m.me?' (คุณ)':'')).join(' · ')+'</div><div style="margin-top:10px"><button class="btn ghost" data-inv>+ ชวนคนในบ้าน</button></div></div>';
return h}
function debts(){if(!D.debts.length)return '<div class="card empty">ยังไม่มีหนี้ในระบบ<br>พิมพ์ในแชท เช่น<br>หนี้ บัตร UOB 55000 ขั้นต่ำ 2000 วันที่ 5</div>';
const tot=D.debts.reduce((a,d)=>a+d.bal,0),st=D.debts.reduce((a,d)=>a+d.start,0);
return '<div class="card"><h2>หนี้คงเหลือ '+B(tot)+'</h2><div class="prog"><i style="width:'+(st?(1-tot/st)*100:0)+'%"></i></div><div class="tip">จ่ายไปแล้ว '+B(st-tot)+' จาก '+B(st)+'</div></div><div class="card">'+D.debts.map(d=>'<div class="debt"><div class="r"><b>'+esc(d.name)+'</b><span class="k">'+B(d.bal)+'</span></div><div class="prog"><i style="width:'+(d.start?(1-d.bal/d.start)*100:0)+'%"></i></div><div class="r"><small class="tip" style="margin:0">'+(d.minpay?'ขั้นต่ำ '+B(d.minpay):'')+(d.day?' · วันที่ '+d.day:'')+(d.months?' · อีก ~'+d.months+' เดือน':'')+(d.minpay?(d.done?' · ✅ เดือนนี้จ่ายแล้ว':' · ⬜ เดือนนี้ยังไม่จ่าย'):'')+'</small><button class="btn ghost" data-pd="'+d.id+'">จ่าย</button></div></div>').join('')+'</div>'}
function chart(){const L=D.last6,W=320,H=150,mx=Math.max(1,...L.flatMap(r=>[r.out,r.in])),bw=W/L.length;
return '<svg viewBox="0 0 '+W+' '+(H+20)+'" width="100%">'+L.map((r,i)=>{const x=i*bw+bw*.18,w=bw*.3,ho=r.out/mx*H,hi=r.in/mx*H;
return '<rect x="'+x+'" y="'+(H-ho)+'" width="'+w+'" height="'+ho+'" rx="4" fill="#2D6FD6"/><rect x="'+(x+w+2)+'" y="'+(H-hi)+'" width="'+w+'" height="'+hi+'" rx="4" fill="#1E9E7A"/><text x="'+(i*bw+bw/2)+'" y="'+(H+15)+'" text-anchor="middle">'+TH[+r.ym.slice(5)-1]+'</text>'}).join('')+'</svg>'}
function list(){const cats=[...new Set(D.tx.map(t=>t.cat))];let rows=D.tx.filter(t=>!cat||t.cat===cat);
let h='<div class="card"><div class="chips"><button data-cat="" class="'+(cat?'':'on')+'">ทั้งหมด</button>'+cats.map(c=>'<button data-cat="'+esc(c)+'" class="'+(c===cat?'on':'')+'">'+esc(c)+'</button>').join('')+'</div>';
if(!rows.length)return h+'<div class="empty">ยังไม่มีรายการ<br>พิมพ์ในแชท เช่น ข้าว 55</div></div>';
let last='';for(const t of rows){if(t.date!==last){h+='<div class="day">'+(+t.date.slice(8))+' '+TH[+t.date.slice(5,7)-1]+'</div>';last=t.date}
h+='<div class="tx"><div class="ic">'+(ICON[t.cat]||'📦')+'</div><div class="m"><b>'+esc(t.note)+'</b><small>'+esc(t.cat)+(D.members.length>1&&t.who?'<span class="who">'+esc(t.who)+'</span>':'')+'</small></div><div class="a '+(t.kind==='in'?'inc':'out')+'">'+(t.kind==='in'?'+':'−')+B(t.amt).slice(1)+'</div><button data-del="'+t.id+'" aria-label="ลบ">✕</button></div>'}
return h+'</div>'}
function bills(){if(!D.bills.length)return '<div class="card empty">ยังไม่มีบิล<br>พิมพ์ในแชท เช่น บิล ค่าเน็ต 590 วันที่ 5</div>';
const left=D.bills.filter(b=>!b.paid).reduce((a,b)=>a+b.amt,0);
return '<div class="card"><h2>บิลเดือนนี้</h2><div class="tip">ยังไม่จ่าย '+B(left)+'</div>'+D.bills.map(b=>'<div class="bill"><div class="s">'+(b.paid?'✅':'⬜')+'</div><div class="m"><b>'+esc(b.name)+'</b><br><small>ทุกวันที่ '+b.day+(b.paid?' · จ่ายแล้ว':'')+'</small></div><div class="k">'+B(b.amt)+'</div>'+(b.paid?'':'<button class="btn ghost" data-pb="'+b.id+'">จ่ายแล้ว</button>')+'</div>').join('')+'</div>'}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{tab=b.dataset.t;document.querySelectorAll('nav button').forEach(x=>x.classList.toggle('on',x===b));draw()});
function sheet(html){const el=document.getElementById('sheet');el.innerHTML=html?'<div class="sheet"><div>'+html+'</div></div>':'';if(html)el.firstChild.onclick=e=>{if(e.target===el.firstChild)sheet('')};return el}
const api=(p,b,x='')=>fetch(p+'?u='+encodeURIComponent(U)+'&s='+encodeURIComponent(S)+x,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b||{})}).then(r=>r.json());
function toast(t){document.getElementById('sub').textContent=t}
document.getElementById('fab').onclick=()=>{let kind='out';const el=sheet('<div class="seg"><button data-k="out" class="on">รายจ่าย</button><button data-k="in">รายรับ</button></div><input class="in amt" id="fa" type="number" inputmode="decimal" placeholder="0"><input class="in" id="fn" placeholder="ชื่อรายการ เช่น ข้าว น้ำมัน"><button class="btn" id="fs" style="width:100%;padding:13px">บันทึก</button>');
el.querySelectorAll('[data-k]').forEach(b=>b.onclick=()=>{kind=b.dataset.k;el.querySelectorAll('[data-k]').forEach(x=>x.classList.toggle('on',x===b))});
setTimeout(()=>document.getElementById('fa').focus(),50);
document.getElementById('fs').onclick=async()=>{const r=await api('/api/add',{kind,amt:document.getElementById('fa').value,note:document.getElementById('fn').value});if(r.error){alert(r.error);return}sheet('');toast('✅ '+r.msg);ym=null;load()}};
const step=d=>{const[y,m]=ym.split('-').map(Number);const t=new Date(Date.UTC(y,m-1+d,1));ym=t.toISOString().slice(0,7);load()};
document.getElementById('prev').onclick=()=>step(-1);document.getElementById('next').onclick=()=>step(1);
load();
</script></body></html>`;

export const JOIN_HTML = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>เข้าร่วม Ngern Rao</title><link href="https://fonts.googleapis.com/css2?family=Kanit:wght@500;600&family=Sarabun:wght@400&display=swap" rel="stylesheet">
<style>body{margin:0;font-family:Sarabun,system-ui;background:#2D6FD6;min-height:100vh;display:grid;place-items:center;padding:20px;box-sizing:border-box}
.c{background:#fff;border-radius:22px;padding:24px;max-width:380px;width:100%}h1{font-family:Kanit;color:#10233F;margin:0 0 6px;font-size:24px}p{color:#6B7A90;margin:0 0 16px}
input{width:100%;box-sizing:border-box;border:1px solid #E3EAF3;border-radius:12px;padding:13px;font-size:18px;margin-bottom:12px}button{width:100%;border:0;border-radius:12px;padding:14px;background:#2D6FD6;color:#fff;font-family:Kanit;font-size:17px}</style></head>
<body><div class="c"><h1>💙 Ngern Rao</h1><p>มีคนชวนคุณมาจดรายรับรายจ่ายของบ้านด้วยกัน ใส่ชื่อที่อยากให้คนในบ้านเห็น</p>
<input id="n" placeholder="ชื่อเล่น เช่น เป้" maxlength="20"><button id="b">เข้าร่วม</button><p id="e" style="color:#C2410C;margin-top:10px"></p></div>
<script>
const q=location.search;try{const sv=localStorage.getItem('ngernrao_link');if(sv&&confirm('เคยเข้าร่วมในเครื่องนี้แล้ว เปิดแอปเลยไหม?'))location.href=sv}catch(e){}
document.getElementById('b').onclick=async()=>{const r=await fetch('/api/join'+q,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:document.getElementById('n').value})});
if(!r.ok){document.getElementById('e').textContent='ลิงก์ชวนนี้ใช้ไม่ได้';return}const j=await r.json();if(j.error){document.getElementById('e').textContent=j.error;return}
try{localStorage.setItem('ngernrao_link',j.link)}catch(e){}alert('เข้าร่วมแล้ว! ต่อไปเปิดแอปจากหน้านี้ได้เลย แนะนำให้กด แชร์ แล้วเลือก เพิ่มไปยังหน้าจอโฮม');location.href=j.link};
</script></body></html>`;
