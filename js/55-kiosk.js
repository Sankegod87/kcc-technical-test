// Church computer view: a crew account marked as the "church computer" gets a big, simple home screen
// (check out gear, scan, report a problem, see who is on Sunday) and no menus. Set it up in Forms > Church computer view.
(function(){
  const E=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ALLOW=['kiosk','checkout','scan','sunday'];
  const ids=()=>((db.settings&&db.settings.kioskIds)||[]);
  window.isKiosk=function(){ try{ return !!(_techId&&ids().includes(_techId)); }catch(e){ return false; } };
  function applyKiosk(){ document.body.classList.toggle('kiosk',isKiosk()); }
  function css(){
    if(document.getElementById('kiosk-css')) return;
    const s=document.createElement('style'); s.id='kiosk-css';
    s.textContent='body.kiosk #appSidebar,body.kiosk #bottomNav{display:none!important}body.kiosk #appShell{display:block!important}body.kiosk #appContent{margin-left:0!important;max-width:none!important;width:100%!important}'+
      '#kiosk-home{display:none;position:fixed;left:16px;bottom:16px;z-index:900;padding:16px 26px;font-size:18px;font-weight:800;border-radius:14px;border:0;background:var(--green,#2fd39b);color:#06251b;box-shadow:0 6px 20px rgba(0,0,0,.4);cursor:pointer}'+
      'body.kiosk.kiosk-sub #kiosk-home{display:block}'+
      '.kk-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:18px;margin:22px 0}'+
      '.kk-tile{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:34px 16px;border-radius:20px;border:1px solid var(--border,#2a3a35);background:var(--card,#101a17);color:inherit;font-size:22px;font-weight:800;cursor:pointer;min-height:150px}'+
      '.kk-tile:hover{border-color:var(--green,#2fd39b)}.kk-tile .ic{font-size:46px}.kk-tile.p{background:var(--green,#2fd39b);color:#06251b}'+
      '.kk-box{border:1px solid var(--border,#2a3a35);border-radius:16px;padding:16px 18px;margin-bottom:16px}';
    document.head.appendChild(s);
  }
  function ensurePage(){
    if(document.getElementById('pg-kiosk')) return;
    const ref=document.getElementById('pg-sunday'); if(!ref) return;
    const d=document.createElement('div'); d.id='pg-kiosk'; d.style.display='none'; ref.parentNode.insertBefore(d,ref);
    const h=document.createElement('button'); h.id='kiosk-home'; h.textContent='🏠 Home'; h.setAttribute('onclick',"go('kiosk')"); document.body.appendChild(h);
  }
  function renderKiosk(){
    const el=document.getElementById('pg-kiosk'); if(!el) return;
    const t=getCurTech(), now=new Date(), sun=sdNextSunday(), tm=sdTimes(sun), key=schedKey(sun), en=(db.schedules||{})[key]||{crew:[],roles:{}};
    const f=d=>d.toLocaleTimeString('en-CA',{hour:'numeric',minute:'2-digit'});
    const crew=(en.crew||[]).map(id=>{ const p=(db.technicians||[]).find(x=>x.id===id); return p?'<span style="display:inline-block;margin:3px 10px 3px 0"><b>'+E(p.name)+'</b>'+(en.roles&&en.roles[id]?' <span class="dim">'+E(en.roles[id])+'</span>':'')+'</span>':''; }).join('');
    const out=(db.checkouts||[]).filter(c=>!c.returnedAt);
    const outHtml=out.length?out.map(co=>{ const g=(db.gearItems||[]).find(x=>x.id===co.gearId)||{name:'Unknown item'}, p=(db.technicians||[]).find(x=>x.id===co.personId)||{name:'Unknown'};
      return '<div style="display:flex;align-items:center;gap:12px;padding:8px 0;border-top:1px solid var(--border,#2a3a35)"><div style="flex:1"><b>'+E(g.name)+'</b><div class="dim">'+E(p.name)+(co.dueDate?' · due '+(typeof fmtDateShort==='function'?fmtDateShort(co.dueDate):''):'')+'</div></div><button class="btn bb" onclick="openReturnModal(\''+E(co.id)+'\')">↩ Return</button></div>'; }).join(''):'<div class="dim">Nothing is checked out.</div>';
    const miss=(db.gearItems||[]).filter(g=>g.missing);
    el.innerHTML='<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap"><div><div style="font-size:34px;font-weight:900" id="kk-clock">'+f(now)+'</div><div class="dim" style="font-size:16px">'+now.toLocaleDateString('en-CA',{weekday:'long',month:'long',day:'numeric'})+'</div></div>'+
      '<div style="text-align:right"><div class="fw9 tu ls2" style="font-size:14px">KCC Technical · Tech desk</div><button class="btn bgh bsm" style="margin-top:8px" onclick="lsLogout()">Sign out</button></div></div>'+
      '<div class="kk-grid"><button class="kk-tile p" onclick="openM(\'checkoutGear\')"><span class="ic">📤</span>Check out gear</button>'+
      '<button class="kk-tile" onclick="go(\'scan\')"><span class="ic">📷</span>Scan</button>'+
      '<button class="kk-tile" onclick="openM(\'reportOutage\')"><span class="ic">⚠️</span>Report a problem</button>'+
      '<button class="kk-tile" onclick="go(\'sunday\')"><span class="ic">🗓️</span>Service day</button>'+
      '<button class="kk-tile" onclick="window.open(location.origin+location.pathname+\'#request\',\'_blank\',\'noopener\')"><span class="ic">📝</span>Tech request form</button></div>'+
      '<div class="kk-box"><div class="fw9 tu ls2" style="font-size:12px;margin-bottom:6px">Next service · '+sun.toLocaleDateString('en-CA',{weekday:'long',month:'long',day:'numeric'})+'</div><div class="dim" style="margin-bottom:6px">Call time '+f(tm.call)+' · Service '+f(tm.svc)+'</div>'+(crew||'<div class="dim">No crew scheduled yet.</div>')+'</div>'+
      '<div class="kk-box"><div class="fw9 tu ls2" style="font-size:12px;margin-bottom:6px">Checked out now</div>'+outHtml+'</div>'+
      (miss.length?'<div class="kk-box" style="border-color:var(--red,#e24b4a)"><div class="fw9 tu ls2" style="font-size:12px;margin-bottom:6px;color:var(--red,#e24b4a)">Missing</div>'+miss.map(g=>'<div>'+E(g.name)+(g.assetId?' <span class="dim">'+E(g.assetId)+'</span>':'')+'</div>').join('')+'</div>':'');
  }
  // Admin: choose which crew accounts use the church computer view.
  window.kioskSetup=function(){
    if(!isAdmin()){ toast('Admins only','error'); return; }
    let m=document.getElementById('m-kioskSetup');
    if(!m){ m=document.createElement('div'); m.id='m-kioskSetup'; m.className='mover'; m.style.display='none'; m.setAttribute('onclick',"mOut(event,'kioskSetup')"); document.body.appendChild(m); }
    const on=new Set(ids());
    m.innerHTML='<div class="modal"><div class="mh"><span class="mt">Church computer view</span><button class="xb" onclick="closeM(\'kioskSetup\')">✕</button></div><div class="mb">'+
      '<div class="dim" style="margin-bottom:10px">Tick the account that signs in on the church computer. It gets a big simple home screen with no menus. Use a Regular User account, never an admin.</div>'+
      '<div style="max-height:320px;overflow-y:auto">'+(db.technicians||[]).filter(t=>t.active!==false).map(t=>'<label style="display:flex;gap:10px;align-items:center;padding:6px 0;text-transform:none;letter-spacing:0"><input type="checkbox" class="kk-pick" value="'+E(t.id)+'"'+(on.has(t.id)?' checked':'')+'><span>'+E(t.name)+' <span class="dim">'+((t.userRole==='master'||t.userRole==='admin')?'(admin: not recommended)':'')+'</span></span></label>').join('')+'</div>'+
      '</div><div class="mf"><button class="btn bgh" onclick="closeM(\'kioskSetup\')">Cancel</button><button class="btn ba" onclick="kioskSave()">Save</button></div></div>';
    openM('kioskSetup');
  };
  window.kioskSave=function(){
    if(!isAdmin()) return;
    const picked=[...document.querySelectorAll('#m-kioskSetup .kk-pick:checked')].map(i=>i.value);
    if(picked.includes(_techId)&&!confirm('You ticked your own account. You will see the simple view next time you open the app. Continue?')) return;
    db.settings=db.settings||{}; db.settings.kioskIds=picked; try{ logAudit('Church computer view changed',picked.length+' account(s)'); }catch(e){} save(); closeM('kioskSetup'); toast(picked.length?'Church computer view saved':'Church computer view turned off','success');
  };
  window.addEventListener('DOMContentLoaded',()=>{
    css();
    const oh=homePage; homePage=function(){ return isKiosk()?'kiosk':oh.apply(this,arguments); };
    const og=go; go=function(page){
      css(); ensurePage(); applyKiosk();
      const kp=document.getElementById('pg-kiosk');
      if(isKiosk()){
        if(!ALLOW.includes(page)) page='kiosk';
        document.body.classList.toggle('kiosk-sub',page!=='kiosk');
        if(page==='kiosk'){ const r=og.call(this,'sunday'); const tt=document.getElementById('topbarTitle'); if(tt) tt.textContent='Tech desk'; const sd=document.getElementById('pg-sunday'); if(sd) sd.style.display='none'; if(kp) kp.style.display=''; renderKiosk(); return r; }
        if(kp) kp.style.display='none';
        return og.call(this,page);
      }
      document.body.classList.remove('kiosk-sub'); if(kp) kp.style.display='none';
      return og.apply(this,arguments);
    };
    setInterval(()=>{ const kp=document.getElementById('pg-kiosk'); if(kp&&kp.style.display!=='none'&&isKiosk()){ const c=document.getElementById('kk-clock'); if(c) c.textContent=new Date().toLocaleTimeString('en-CA',{hour:'numeric',minute:'2-digit'}); } },20000);
  });
})();
