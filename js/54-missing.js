// Missing gear (admins): mark an item missing, see the Missing list, mark it found. Everyone can see what is missing.
(function(){
  const E=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const find=id=>(db.gearItems||[]).find(x=>x.id===id);
  const who=()=>{ const t=getCurTech(); return t?t.name:'Master admin'; };
  const missingList=()=>(db.gearItems||[]).filter(g=>g.missing);
  function ensureModal(){
    if(document.getElementById('m-markMissing')) return;
    const d=document.createElement('div'); d.id='m-markMissing'; d.className='mover'; d.style.display='none'; d.setAttribute('onclick',"mOut(event,'markMissing')");
    d.innerHTML='<div class="modal"><div class="mh"><span class="mt">Mark as missing</span><button class="xb" onclick="closeM(\'markMissing\')">✕</button></div><div class="mb">'+
      '<input type="hidden" id="mm-id"><div id="mm-name" class="fw7 mb8"></div>'+
      '<div class="fg"><label>Last seen (where or with who)</label><input id="mm-last" placeholder="e.g. Sunday service, with Mike"></div>'+
      '<div class="fg"><label>Note</label><textarea id="mm-note" rows="3" placeholder="What you know, what you checked"></textarea></div>'+
      '</div><div class="mf"><button class="btn bgh" onclick="closeM(\'markMissing\')">Cancel</button><button class="btn br" onclick="saveMissing()">Mark missing</button></div></div>';
    document.body.appendChild(d);
  }
  window.openMarkMissing=function(id){
    if(!isAdmin()){ toast('Only admins can do this','error'); return; }
    const g=find(id); if(!g) return; ensureModal();
    document.getElementById('mm-id').value=id; document.getElementById('mm-name').textContent=g.name+(g.assetId?' ('+g.assetId+')':'');
    const co=typeof activeCheckout==='function'?activeCheckout(id):null, p=co?(db.technicians||[]).find(x=>x.id===co.personId):null;
    document.getElementById('mm-last').value=p?'With '+p.name:''; document.getElementById('mm-note').value='';
    openM('markMissing');
  };
  window.saveMissing=function(){
    if(!isAdmin()) return;
    const g=find(document.getElementById('mm-id').value); if(!g) return;
    g.missing={at:Date.now(),by:who(),last:(document.getElementById('mm-last').value||'').trim().slice(0,160),note:(document.getElementById('mm-note').value||'').trim().slice(0,500)};
    (g.missingLog=g.missingLog||[]).push({at:Date.now(),by:who(),what:'Marked missing'});
    try{ logAudit('Gear missing',g.name); }catch(e){}
    save(); closeM('markMissing'); renderCheckout(); toast(g.name+' marked missing','info');
  };
  window.markFound=function(id){
    if(!isAdmin()){ toast('Only admins can do this','error'); return; }
    const g=find(id); if(!g||!g.missing) return;
    if(!confirm('Mark '+g.name+' as found?')) return;
    (g.missingLog=g.missingLog||[]).push({at:Date.now(),by:who(),what:'Found'});
    delete g.missing; try{ logAudit('Gear found',g.name); }catch(e){}
    save(); renderCheckout(); toast(g.name+' found','success');
  };
  // Email every active crew member about a missing item (master admin).
  window.emailMissing=async function(id){
    if(!isAdmin()){ toast('Only admins can do this','error'); return; }
    const g=find(id); if(!g||!g.missing) return;
    if(typeof emailjs==='undefined'||typeof kccNoticeParams!=='function'){ toast('Email is not available right now','error'); return; }
    const crew=(db.technicians||[]).filter(t=>t.active!==false&&t.email&&t.email.includes('@'));
    if(!crew.length){ toast('No crew have an email address','error'); return; }
    if(!confirm('Email '+crew.length+' crew member'+(crew.length>1?'s':'')+' that "'+g.name+'" is missing?')) return;
    const m=g.missing; let ok=0;
    toast('Sending to '+crew.length+' people…','info');
    for(const t of crew){
      try{
        await emailjs.send(EJSID,EJTPL,kccNoticeParams(t,'❓ Missing equipment: '+g.name,{tone:'red',badge:'Missing equipment',headline:g.name+(g.assetId?' ('+g.assetId+')':'')+' is missing',
          rows:[['Item',g.name],['Asset ID',g.assetId||''],['Last seen',m.last||'Unknown'],['Reported by',m.by||'']].filter(r=>r[1]),
          body:(m.note?m.note+'\n\n':'')+'If you have it or know where it is, please tell the tech team or bring it back to the tech desk. Thank you.'},
          {fixture_name:'Missing: '+g.name,fixture_id:g.assetId||g.id}));
        ok++;
      }catch(e){ console.warn('Missing email failed',e); }
      await new Promise(r=>setTimeout(r,500));
    }
    try{ logAudit('Missing gear emailed',g.name+' to '+ok+' crew'); }catch(e){}
    m.notifiedAt=Date.now(); m.notifiedCount=ok; (g.missingLog=g.missingLog||[]).push({at:Date.now(),by:who(),what:'Emailed '+ok+' crew'});
    save(); renderCheckout(); toast('📧 Emailed '+ok+' of '+crew.length,ok?'success':'error');
  };
  function ensureTab(){
    const tabs=document.getElementById('co-tabs'); if(!tabs) return;
    let b=document.getElementById('co-tab-missing');
    if(!b){ b=document.createElement('button'); b.id='co-tab-missing'; b.className='tab'; b.setAttribute('onclick',"coSetTab('missing',this)"); tabs.appendChild(b); }
    const n=missingList().length; b.textContent='❓ Missing'+(n?' ('+n+')':'');
  }
  function renderMissing(){
    const list=document.getElementById('co-list'), items=missingList().sort((a,b)=>b.missing.at-a.missing.at);
    if(!items.length){ list.innerHTML='<div style="text-align:center;padding:40px"><div style="font-size:36px;margin-bottom:10px">✅</div><div class="dim">Nothing is missing.</div></div>'; return; }
    list.innerHTML=items.map(g=>{ const m=g.missing;
      return '<div class="co-card" style="border-left:3px solid var(--red)"><div class="co-icon">'+(typeof gearIcon==='function'?gearIcon(g):'📦')+'</div><div style="flex:1;min-width:0">'+
        '<div class="row gap6 mb8"><div class="fw7 gd-link" onclick="openGearDetail(\''+E(g.id)+'\')" style="font-size:14px">'+E(g.name)+'</div>'+(g.assetId?'<span class="badge blow" style="font-size:9px">'+E(g.assetId)+'</span>':'')+'<span class="co-badge-over">MISSING</span></div>'+
        '<div class="dim">'+E(g.category||'')+(g.qty>1?' · qty '+E(g.qty):'')+'</div>'+
        (m.last?'<div class="dim">Last seen: '+E(m.last)+'</div>':'')+(m.note?'<div class="dim">'+E(m.note)+'</div>':'')+
        (m.notifiedAt?'<div class="dim">📧 Crew emailed '+(typeof fmtDate==='function'?fmtDate(m.notifiedAt):'')+' ('+(m.notifiedCount||0)+' people)</div>':'')+'<div class="dim">Reported '+(typeof fmtDate==='function'?fmtDate(m.at):new Date(m.at).toLocaleDateString())+' by '+E(m.by||'')+'</div></div>'+
        '<div class="row gap6">'+(isAdmin()?'<button class="btn bgh bsm" onclick="emailMissing(\''+E(g.id)+'\')">📧 Email crew</button><button class="btn bb bsm" onclick="markFound(\''+E(g.id)+'\')">✅ Found</button>':'')+'</div></div>'; }).join('');
  }
  function decorate(){
    const list=document.getElementById('co-list'); if(!list) return;
    list.querySelectorAll('.co-card').forEach(c=>{
      const l=c.querySelector('.gd-link'); const m=l&&/openGearDetail\('([^']*)'\)/.exec(l.getAttribute('onclick')||''); if(!m) return;
      const g=find(m[1]); if(!g) return;
      if(g.missing){ c.style.borderLeft='3px solid var(--red)'; const top=l.parentNode; if(top&&!top.querySelector('.co-missing')){ const s=document.createElement('span'); s.className='co-badge-over co-missing'; s.textContent='MISSING'; top.appendChild(s); } }
      if(isAdmin()&&!c.querySelector('.co-miss-btn')){
        c.style.flexWrap='wrap';
        const b=document.createElement('button'); b.className=(g.missing?'btn bb':'btn br')+' co-miss-btn'; b.style.cssText='flex:1 1 100%;margin-top:6px;justify-content:center';
        b.textContent=g.missing?'✅ Mark found':'❓ Mark missing'; b.setAttribute('onclick',(g.missing?'markFound':'openMarkMissing')+"('"+E(g.id)+"')"); c.appendChild(b);
      }
    });
  }
  window.addEventListener('DOMContentLoaded',()=>{
    const o=renderCheckout; renderCheckout=function(){
      const r=o.apply(this,arguments); ensureTab();
      const n=missingList().length, st=document.getElementById('co-stats');
      if(st&&n){ const d=document.createElement('div'); d.className='sc cr'; d.innerHTML='<div class="sc-label">Missing</div><div class="sc-val">'+n+'</div>'; st.appendChild(d); }
      if((window._coTab||'active')==='missing') renderMissing(); else decorate();
      return r; };
  });
})();
