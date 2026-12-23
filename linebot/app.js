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
</style></head><body>
<header><h1>Ngern Rao</h1><small id="sub">กำลังโหลด…</small><div class="month"><button id="prev">‹</button><span id="mname"></span><button id="next">›</button></div></header>
<main id="main"></main>
<nav><button data-t="sum" class="on"><b>◔</b>สรุป</button><button data-t="list"><b>☰</b>รายการ</button><button data-t="bills"><b>🧾</b>บิล</button></nav>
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
document.getElementById('next').disabled=ym>=D.now;const M=document.getElementById('main');M.innerHTML=tab==='sum'?sum():tab==='list'?list():bills();
M.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{if(!confirm('ลบรายการนี้?'))return;await fetch('/api/del?u='+encodeURIComponent(U)+'&s='+encodeURIComponent(S)+'&id='+b.dataset.del,{method:'POST'});load()});
M.querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>{cat=b.dataset.cat||null;draw()});}
function sum(){const t=D.totals,bal=t.in-t.out,mx=Math.max(1,...D.cats.map(c=>c.s));
let h='<div class="card tiles"><div class="tile"><div class="l">รายจ่าย</div><div class="v out">'+B(t.out)+'</div></div><div class="tile"><div class="l">รายรับ</div><div class="v inc">'+B(t.in)+'</div></div><div class="tile"><div class="l">คงเหลือ</div><div class="v '+(bal<0?'neg':'')+'">'+B(bal)+'</div></div><div class="tile"><div class="l">เฉลี่ยใช้ต่อวัน</div><div class="v">'+B(t.out/Math.max(1,D.days))+'</div></div></div>';
h+='<div class="card"><h2>6 เดือนล่าสุด</h2>'+chart()+'<div class="tip"><span class="out">■</span> รายจ่าย &nbsp; <span class="inc">■</span> รายรับ</div></div>';
h+='<div class="card"><h2>รายจ่ายตามหมวด</h2>'+(D.cats.length?D.cats.map(c=>'<div class="bar"><div class="n">'+(ICON[c.cat]||'📦')+' '+esc(c.cat)+'</div><div class="t"><i style="width:'+(c.s/mx*100)+'%"></i></div><div class="a">'+B(c.s)+'</div></div>').join(''):'<div class="empty">ยังไม่มีรายจ่ายเดือนนี้</div>')+'</div>';
return h}
function chart(){const L=D.last6,W=320,H=150,mx=Math.max(1,...L.flatMap(r=>[r.out,r.in])),bw=W/L.length;
return '<svg viewBox="0 0 '+W+' '+(H+20)+'" width="100%">'+L.map((r,i)=>{const x=i*bw+bw*.18,w=bw*.3,ho=r.out/mx*H,hi=r.in/mx*H;
return '<rect x="'+x+'" y="'+(H-ho)+'" width="'+w+'" height="'+ho+'" rx="4" fill="#2D6FD6"/><rect x="'+(x+w+2)+'" y="'+(H-hi)+'" width="'+w+'" height="'+hi+'" rx="4" fill="#1E9E7A"/><text x="'+(i*bw+bw/2)+'" y="'+(H+15)+'" text-anchor="middle">'+TH[+r.ym.slice(5)-1]+'</text>'}).join('')+'</svg>'}
function list(){const cats=[...new Set(D.tx.map(t=>t.cat))];let rows=D.tx.filter(t=>!cat||t.cat===cat);
let h='<div class="card"><div class="chips"><button data-cat="" class="'+(cat?'':'on')+'">ทั้งหมด</button>'+cats.map(c=>'<button data-cat="'+esc(c)+'" class="'+(c===cat?'on':'')+'">'+esc(c)+'</button>').join('')+'</div>';
if(!rows.length)return h+'<div class="empty">ยังไม่มีรายการ<br>พิมพ์ในแชท เช่น ข้าว 55</div></div>';
let last='';for(const t of rows){if(t.date!==last){h+='<div class="day">'+(+t.date.slice(8))+' '+TH[+t.date.slice(5,7)-1]+'</div>';last=t.date}
h+='<div class="tx"><div class="ic">'+(ICON[t.cat]||'📦')+'</div><div class="m"><b>'+esc(t.note)+'</b><small>'+esc(t.cat)+'</small></div><div class="a '+(t.kind==='in'?'inc':'out')+'">'+(t.kind==='in'?'+':'−')+B(t.amt).slice(1)+'</div><button data-del="'+t.id+'" aria-label="ลบ">✕</button></div>'}
return h+'</div>'}
function bills(){if(!D.bills.length)return '<div class="card empty">ยังไม่มีบิล<br>พิมพ์ในแชท เช่น บิล ค่าเน็ต 590 วันที่ 5</div>';
const left=D.bills.filter(b=>!b.paid).reduce((a,b)=>a+b.amt,0);
return '<div class="card"><h2>บิลเดือนนี้</h2><div class="tip">ยังไม่จ่าย '+B(left)+'</div>'+D.bills.map(b=>'<div class="bill"><div class="s">'+(b.paid?'✅':'⬜')+'</div><div class="m"><b>'+esc(b.name)+'</b><br><small>ทุกวันที่ '+b.day+(b.paid?' · จ่ายแล้ว':'')+'</small></div><div class="k">'+B(b.amt)+'</div></div>').join('')+'<div class="tip">จ่ายแล้วพิมพ์ในแชทว่า "จ่าย ชื่อบิล"</div></div>'}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{tab=b.dataset.t;document.querySelectorAll('nav button').forEach(x=>x.classList.toggle('on',x===b));draw()});
const step=d=>{const[y,m]=ym.split('-').map(Number);const t=new Date(Date.UTC(y,m-1+d,1));ym=t.toISOString().slice(0,7);load()};
document.getElementById('prev').onclick=()=>step(-1);document.getElementById('next').onclick=()=>step(1);
load();
</script></body></html>`;
