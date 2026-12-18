// Label center: one place to print QR + barcode labels, organised by group (category, department or where it is stored),
// sorted by asset ID, with a "not printed yet" filter so you only print what is new.
(function(){
  const E=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const S={type:'gear',group:'category',q:'',fresh:false,size:'3',newPage:true,sel:null};
  const storeName=g=>(typeof gearStoreName==='function'?gearStoreName(g):'')||'Not stored anywhere';
  const SRC={
    gear:()=>(db.gearItems||[]).map(g=>({o:g,code:String(g.assetId||g.id),name:g.name||'',sub:g.category||'',printed:g.labelAt,
      grp:{category:g.category||'Other',dept:g.dept||'No department',store:storeName(g)}[S.group]||g.category||'Other'})),
    fixtures:()=>(db.fixtures||[]).map(f=>({o:f,code:String(f.id),name:f.id,sub:f.name||f.type||'',printed:f.labelAt,grp:f.category||f.location||'Fixtures'})),
    storage:()=>(db.storageAreas||[]).map(a=>({o:a,code:String(a.id),name:a.name||a.id,sub:a.id,printed:a.labelAt,grp:'Storage areas',url:location.origin+location.pathname+'#storage='+a.id}))
  };
  const natural=(a,b)=>String(a).localeCompare(String(b),undefined,{numeric:true,sensitivity:'base'});
  function rows(){
    const q=S.q.toLowerCase().trim();
    return SRC[S.type]().filter(r=>(!S.fresh||!r.printed)&&(!q||(r.name+' '+r.code+' '+r.sub+' '+r.grp).toLowerCase().includes(q)))
      .sort((a,b)=>natural(a.grp,b.grp)||natural(a.code,b.code));
  }
  function ensure(){
    if(!document.getElementById('lc-css')){ const st=document.createElement('style'); st.id='lc-css'; st.textContent='#m-labelCenter input[type=checkbox]{width:18px;height:18px;flex:none;padding:0;margin:0}#m-labelCenter label{display:flex;gap:10px;align-items:center;text-transform:none;letter-spacing:0;width:auto}#m-labelCenter select{width:auto;flex:none}'; document.head.appendChild(st); }
    if(document.getElementById('m-labelCenter')) return;
    const d=document.createElement('div'); d.id='m-labelCenter'; d.className='mover'; d.style.display='none'; d.setAttribute('onclick',"mOut(event,'labelCenter')");
    document.body.appendChild(d);
  }
  function draw(){
    const m=document.getElementById('m-labelCenter'); if(!m) return;
    const all=rows(); if(!S.sel) S.sel=new Set();
    const groups=[]; all.forEach(r=>{ let g=groups.find(x=>x.n===r.grp); if(!g){ g={n:r.grp,l:[]}; groups.push(g); } g.l.push(r); });
    const n=all.filter(r=>S.sel.has(r.code)).length;
    const tab=(k,t)=>'<button class="btn '+(S.type===k?'ba':'bgh')+' bsm" onclick="lcType(\''+k+'\')">'+t+'</button>';
    m.innerHTML='<div class="modal" style="max-width:640px"><div class="mh"><span class="mt">Print labels</span><button class="xb" onclick="closeM(\'labelCenter\')">✕</button></div><div class="mb">'+
      '<div class="row gap6 mb8" style="flex-wrap:wrap">'+tab('gear','🎛️ Gear')+tab('fixtures','💡 Fixtures')+tab('storage','🗄️ Storage areas')+'</div>'+
      '<div class="row gap6 mb8" style="flex-wrap:wrap;align-items:center"><input id="lc-q" placeholder="Search…" value="'+E(S.q)+'" oninput="lcSet(\'q\',this.value)" style="flex:1;min-width:140px">'+
      (S.type==='gear'?'<select onchange="lcSet(\'group\',this.value)"><option value="category"'+(S.group==='category'?' selected':'')+'>Group by category</option><option value="dept"'+(S.group==='dept'?' selected':'')+'>Group by department</option><option value="store"'+(S.group==='store'?' selected':'')+'>Group by where stored</option></select>':'')+'</div>'+
      '<div class="row gap6 mb8" style="flex-wrap:wrap;align-items:center;font-size:13px"><label style="display:flex;gap:6px;align-items:center;text-transform:none;letter-spacing:0"><input type="checkbox" '+(S.fresh?'checked':'')+' onchange="lcSet(\'fresh\',this.checked)"> Only not printed yet</label>'+
      '<span style="flex:1"></span><button class="btn bgh bsm" onclick="lcAll(true)">Select all</button><button class="btn bgh bsm" onclick="lcAll(false)">None</button></div>'+
      '<div style="max-height:46vh;overflow-y:auto;border:1px solid var(--border,#2a3a35);border-radius:10px;padding:4px 10px">'+
      (groups.length?groups.map(g=>'<div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px"><div class="fw9 tu ls2" style="font-size:11px">'+E(g.n)+' ('+g.l.length+')</div><button class="btn bgh bsm" onclick="lcGroup(\''+E(g.n.replace(/\\/g,'\\\\').replace(/'/g,"\\'"))+'\')">Tick group</button></div>'+
        g.l.map(r=>'<label style="display:flex;gap:10px;align-items:center;padding:4px 0;text-transform:none;letter-spacing:0"><input type="checkbox" '+(S.sel.has(r.code)?'checked':'')+' onchange="lcTick(\''+E(r.code.replace(/'/g,''))+'\',this.checked)"><span style="flex:1"><b>'+E(r.name)+'</b> <span class="dim">'+E(r.code)+'</span></span>'+(r.printed?'<span class="dim" style="font-size:11px">printed '+(typeof fmtDateShort==='function'?fmtDateShort(r.printed):'')+'</span>':'<span class="badge" style="font-size:10px">NEW</span>')+'</label>').join('')).join(''):'<p class="dim" style="padding:14px">Nothing to show.</p>')+'</div>'+
      '<div class="row gap6" style="flex-wrap:wrap;align-items:center;margin-top:10px;font-size:13px"><span>Labels across:</span><select onchange="lcSet(\'size\',this.value)"><option value="4"'+(S.size==='4'?' selected':'')+'>4 (small)</option><option value="3"'+(S.size==='3'?' selected':'')+'>3 (medium)</option><option value="2"'+(S.size==='2'?' selected':'')+'>2 (large)</option></select>'+
      '<label style="display:flex;gap:6px;align-items:center;text-transform:none;letter-spacing:0"><input type="checkbox" '+(S.newPage?'checked':'')+' onchange="lcSet(\'newPage\',this.checked)"> New page for each group</label></div>'+
      '</div><div class="mf"><button class="btn bgh" onclick="closeM(\'labelCenter\')">Close</button><button class="btn ba" onclick="lcPrint()"'+(n?'':' disabled')+'>🖨️ Print '+n+' label'+(n===1?'':'s')+'</button></div></div>';
    const qi=document.getElementById('lc-q'); if(qi&&document.activeElement!==qi&&S._focusQ){ qi.focus(); qi.setSelectionRange(qi.value.length,qi.value.length); }
  }
  window.labelCenter=function(type){
    if(!isAdmin()){ toast('Admins only','error'); return; }
    ensure(); S.type=type||S.type; S.sel=new Set(); S.q=''; S._focusQ=false;
    const r=rows(); const fresh=r.filter(x=>!x.printed); (fresh.length&&fresh.length<r.length?fresh:[]).forEach(x=>S.sel.add(x.code));
    draw(); openM('labelCenter');
  };
  window.lcType=t=>{ S.type=t; S.sel=new Set(); S.q=''; draw(); };
  window.lcSet=(k,v)=>{ S[k]=v; S._focusQ=(k==='q'); draw(); };
  window.lcAll=on=>{ S.sel=new Set(on?rows().map(r=>r.code):[]); draw(); };
  window.lcTick=(c,on)=>{ on?S.sel.add(c):S.sel.delete(c); draw(); };
  window.lcGroup=g=>{ rows().filter(r=>r.grp===g).forEach(r=>S.sel.add(r.code)); draw(); };
  window.lcPrint=function(){
    if(typeof QRCode==='undefined'){ toast('QR library not loaded. Refresh the app and try again.','error'); return; }
    const list=rows().filter(r=>S.sel.has(r.code)); if(!list.length) return;
    const cols=parseInt(S.size)||3, size={2:150,3:110,4:90}[cols];
    const tmp=document.createElement('div'); tmp.style.cssText='position:fixed;left:-9999px;top:0'; document.body.appendChild(tmp);
    const img=r=>{ const d=document.createElement('div'); tmp.appendChild(d); try{ new QRCode(d,{text:r.url||r.code,width:size*2,height:size*2,colorDark:'#000',colorLight:'#fff',correctLevel:QRCode.CorrectLevel.M}); }catch(e){} const c=d.querySelector('canvas'), im=d.querySelector('img'); return c?c.toDataURL('image/png'):(im?im.src:''); };
    const imgs=list.map(img); tmp.remove();
    const w=window.open('','_blank'); if(!w){ toast('Allow pop-ups to print the labels','error'); return; }
    const groups=[]; list.forEach((r,k)=>{ let g=groups.find(x=>x.n===r.grp); if(!g){ g={n:r.grp,l:[]}; groups.push(g); } g.l.push({r,k}); });
    let html='<!doctype html><title>Labels</title><body style="font-family:Arial,sans-serif;margin:12px">';
    groups.forEach((g,gi)=>{
      html+='<section style="'+(gi&&S.newPage?'break-before:page;page-break-before:always;':'')+(gi&&!S.newPage?'margin-top:22px;':'')+'"><div style="font-weight:800;font-size:14px;letter-spacing:.08em;text-transform:uppercase;border-bottom:2px solid #000;padding:4px 0;margin-bottom:10px">'+E(g.n)+' · '+g.l.length+'</div><div style="display:grid;grid-template-columns:repeat('+cols+',1fr);gap:8px">';
      g.l.forEach(({r,k})=>{
        html+='<div style="border:1px dashed #999;padding:8px;text-align:center;break-inside:avoid"><img src="'+imgs[k]+'" width="'+size+'" height="'+size+'"><div style="font-weight:700;font-size:'+(cols===2?15:12)+'px;margin-top:4px">'+E(r.name)+'</div><div style="font-family:monospace;font-size:'+(cols===2?14:11)+'px;color:#333">'+E(r.code)+'</div>'+(r.sub&&r.sub!==r.code?'<div style="font-size:10px;color:#666">'+E(r.sub)+'</div>':'')+'<div style="margin-top:6px">'+(typeof kccBarcode==='function'?kccBarcode(r.code).replace('<svg ','<svg style="max-width:100%" '):'')+'</div></div>';
      });
      html+='</div></section>';
    });
    html+='<script>setTimeout(function(){print()},500)<\/script></body>'; w.document.write(html); w.document.close();
    const now=Date.now(); list.forEach(r=>{ r.o.labelAt=now; }); try{ logAudit('Labels printed',list.length+' '+S.type+' label'+(list.length===1?'':'s')); }catch(e){} try{ save(); }catch(e){}
    draw();
  };
  // Every existing "print labels" button now opens the label center.
  window.qrPrintLabels=()=>labelCenter('gear');
  window.qrPrintFixtures=()=>labelCenter('fixtures');
  window.stPrintLabels=()=>labelCenter('storage');
})();
