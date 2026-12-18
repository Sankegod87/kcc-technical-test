// Audit log upgrade: keeps 1000 events, shows date and time grouped by day, filters by person, area and date, search, and CSV export.
(function(){
  const E=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const S={q:'',who:'',area:'',range:'all',limit:100};
  const AREAS=[['Security','🔑'],['Crew','👤'],['Gear','📦'],['Schedule','📅'],['Requests','📝'],['Incidents','⚠️'],['Other','🔷']];
  const area=a=>{ a=String(a||'');
    if(/login|password|role|church computer|kiosk|permission|sign/i.test(a)) return 'Security';
    if(/crew|training|hours|announce|feedback|apply/i.test(a)) return 'Crew';
    if(/gear|check|return|missing|found|label|split|asset|maint|bulb|fixture|stock|storage|import/i.test(a)) return 'Gear';
    if(/schedule|swap|availab|call sheet/i.test(a)) return 'Schedule';
    if(/request|agreement|upload/i.test(a)) return 'Requests';
    if(/incident|outage/i.test(a)) return 'Incidents';
    return 'Other'; };
  const icon=a=>(AREAS.find(x=>x[0]===area(a))||AREAS[6])[1];
  window.auditArea=area;
  const dayKey=t=>new Date(t).toLocaleDateString('en-CA',{weekday:'long',month:'long',day:'numeric',year:'numeric'});
  const timeOf=t=>new Date(t).toLocaleTimeString('en-CA',{hour:'numeric',minute:'2-digit'});
  function filtered(){
    const now=Date.now(), ms={today:864e5,week:7*864e5,month:30*864e5}[S.range], q=S.q.toLowerCase().trim();
    return (db.auditLog||[]).filter(e=>(!ms||now-e.at<=ms)&&(!S.who||e.by===S.who)&&(!S.area||area(e.action)===S.area)&&(!q||(e.action+' '+(e.detail||'')+' '+(e.by||'')).toLowerCase().includes(q)));
  }
  window.auditCsv=function(list){
    const q=v=>'"'+String(v==null?'':v).replace(/"/g,'""')+'"';
    return '﻿'+['When,Who,Area,Action,Detail'].concat((list||filtered()).map(e=>[new Date(e.at).toLocaleString('en-CA'),e.by,area(e.action),e.action,e.detail||''].map(q).join(','))).join('\r\n');
  };
  window.auditExport=function(){
    const l=filtered(); if(!l.length){ toast('Nothing to export','error'); return; }
    const b=new Blob([auditCsv(l)],{type:'text/csv;charset=utf-8'}), a=document.createElement('a');
    a.href=URL.createObjectURL(b); a.download='kcc-audit-log-'+new Date().toISOString().slice(0,10)+'.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  };
  window.auditSet=function(k,v){ S[k]=v; if(k!=='limit') S.limit=100; drawResults(); if(k==='q') return; draw(); };
  window.auditMore=function(){ S.limit+=100; drawResults(); };
  function drawResults(){
    const box=document.getElementById('al-results'), cnt=document.getElementById('al-count'); if(!box) return;
    const l=filtered(), show=l.slice(0,S.limit); let last='', html='';
    show.forEach(e=>{ const d=dayKey(e.at); if(d!==last){ last=d; html+='<div class="fw9 tu ls2" style="font-size:11px;margin:14px 0 4px;color:var(--dim)">'+E(d)+'</div>'; }
      html+='<div style="display:flex;align-items:flex-start;gap:10px;padding:8px 0;border-bottom:1px solid var(--border)"><span style="font-size:16px;flex-shrink:0;margin-top:1px">'+icon(e.action)+'</span><div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:700">'+E(e.action)+'</div>'+(e.detail?'<div class="dim" style="font-size:12px">'+E(e.detail)+'</div>':'')+'<div class="dim" style="font-size:11px;font-family:var(--mono)">'+E(e.by)+'</div></div><div class="dim" style="font-size:11px;font-family:var(--mono);flex-shrink:0">'+timeOf(e.at)+'</div></div>'; });
    if(!show.length) html='<div style="text-align:center;padding:32px" class="dim">No events match.</div>';
    if(l.length>show.length) html+='<div style="text-align:center;padding:12px"><button class="btn bgh bsm" onclick="auditMore()">Show more ('+(l.length-show.length)+' left)</button></div>';
    box.innerHTML=html; if(cnt) cnt.textContent=l.length+' of '+(db.auditLog||[]).length+' events';
  }
  function draw(){
    const el=document.getElementById('audit-list'); if(!el) return;
    if(!isAdmin()){ el.innerHTML='<div class="dim" style="padding:12px">Admin access only</div>'; return; }
    if(!(db.auditLog||[]).length){ el.innerHTML='<div style="text-align:center;padding:40px"><div style="font-size:36px;margin-bottom:10px">📋</div><div class="dim">No audit events yet</div></div>'; return; }
    const who=[...new Set((db.auditLog||[]).map(e=>e.by).filter(Boolean))].sort();
    const opt=(v,t,cur)=>'<option value="'+E(v)+'"'+(cur===v?' selected':'')+'>'+E(t)+'</option>';
    el.innerHTML=lastSeen()+'<div class="row gap6 mb8" style="flex-wrap:wrap;align-items:center"><input id="al-q" placeholder="Search events…" value="'+E(S.q)+'" oninput="auditSet(\'q\',this.value)" style="flex:1;min-width:150px">'+
      '<select style="width:auto;flex:none" onchange="auditSet(\'who\',this.value)">'+opt('','Everyone',S.who)+who.map(w=>opt(w,w,S.who)).join('')+'</select>'+
      '<select style="width:auto;flex:none" onchange="auditSet(\'area\',this.value)">'+opt('','All areas',S.area)+AREAS.map(a=>opt(a[0],a[1]+' '+a[0],S.area)).join('')+'</select>'+
      '<select style="width:auto;flex:none" onchange="auditSet(\'range\',this.value)">'+opt('all','All time',S.range)+opt('today','Last 24 hours',S.range)+opt('week','Last 7 days',S.range)+opt('month','Last 30 days',S.range)+'</select>'+
      '<button class="btn bgh bsm" onclick="auditExport()">⬇ CSV</button></div><div id="al-count" class="dim" style="font-size:12px"></div><div id="al-results"></div>';
    drawResults();
  }
  // Sign-ins: every real sign-in (not a page reload) is logged with the device used.
  const device=()=>{ const u=navigator.userAgent||''; return /iPhone|iPad/.test(u)?'iPhone or iPad':/Android/.test(u)?'Android':/Windows/.test(u)?'Windows computer':/Mac/.test(u)?'Mac':/Linux/.test(u)?'Linux computer':'Unknown device'; };
  function logSignIn(id,n){
    const t=(db.technicians||[]).find(x=>x.id===id);
    if(!t){ if((n||0)<30) setTimeout(()=>logSignIn(id,(n||0)+1),500); return; }
    try{ logAudit('Signed in',device()); if(typeof save==='function') save(); }catch(e){}
  }
  window.auditLogSignIn=logSignIn;
  const ago=t=>{ const m=Math.round((Date.now()-t)/60000); return m<1?'just now':m<60?m+' min ago':m<1440?Math.round(m/60)+' h ago':Math.round(m/1440)+' days ago'; };
  function lastSeen(){
    const last={}; (db.auditLog||[]).forEach(e=>{ if(e.action==='Signed in'&&e.byId&&!(last[e.byId]>=e.at)) last[e.byId]=e.at; });
    const rows=(db.technicians||[]).filter(t=>t.active!==false).map(t=>({n:t.name,at:last[t.id]||0})).sort((a,b)=>b.at-a.at||a.n.localeCompare(b.n));
    return '<details style="margin-bottom:10px"><summary class="dim" style="cursor:pointer;font-size:12px">Last sign-in by person</summary><div style="margin-top:6px;font-size:13px">'+
      rows.map(r=>'<div style="display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px solid var(--border)"><span>'+E(r.n)+'</span><span class="dim">'+(r.at?ago(r.at):'Never')+'</span></div>').join('')+'</div></details>';
  }
  window.addEventListener('DOMContentLoaded',()=>{
    renderAuditLog=draw;
    const ol=lsLogin; lsLogin=function(id){ const r=ol.apply(this,arguments); logSignIn(id,0); return r; };
    const h=document.querySelector('#pg-auditlog .dim'); if(h) h.textContent='Admin action history — last 1000 events, newest first';
    logAudit=function(action,detail=''){
      if(!db.auditLog) db.auditLog=[]; const t=getCurTech();
      db.auditLog.unshift({id:'al_'+Date.now()+'_'+Math.floor(Math.random()*1000),action,detail:String(detail||'').slice(0,300),by:t?t.name:'System',byId:t?t.id:'',at:Date.now()});
      if(db.auditLog.length>1000) db.auditLog=db.auditLog.slice(0,1000);
    };
  });
})();
