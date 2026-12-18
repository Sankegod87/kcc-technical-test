// Split an item that has a quantity (e.g. 7 mics) into separate items, each with its own asset ID and QR label.
(function(){
  const MAX=50;
  const used=()=>new Set((db.gearItems||[]).map(g=>String(g.assetId||'').toUpperCase()).filter(Boolean));
  function prefixFor(g){
    const m=/^([A-Za-z]+)[-_ ]?\d+$/.exec(String(g.assetId||'').trim());
    return (m?m[1]:(String(g.category||'GEAR').replace(/[^A-Za-z]/g,'').slice(0,4)||'GEAR')).toUpperCase();
  }
  function plan(g){
    const n=Math.min(MAX,Math.max(2,parseInt(g.qty)||1)), pre=prefixFor(g), u=used(), ids=[];
    let k=1; const next=()=>{ let c; do{ c=pre+'-'+String(k++).padStart(3,'0'); }while(u.has(c)); u.add(c); return c; };
    for(let i=0;i<n;i++) ids.push(i===0&&g.assetId?String(g.assetId):next());
    return ids;
  }
  window.splitUnits=function(id){
    if(!isAdmin()){ toast('Admin required','error'); return; }
    const g=(db.gearItems||[]).find(x=>x.id===id); if(!g) return;
    if((parseInt(g.qty)||1)<2){ toast('This item has a quantity of 1','error'); return; }
    if(activeCheckout(g.id)){ toast('Return it first, then split it','error'); return; }
    if(g.missing){ toast('Mark it found first, then split it','error'); return; }
    if((parseInt(g.qty)||1)>MAX){ toast('Split up to '+MAX+' at a time. Lower the quantity first.','error'); return; }
    const ids=plan(g), base=String(g.name||'Item').replace(/\s+\d+$/,'');
    if(!confirm('Split "'+g.name+'" (quantity '+ids.length+') into '+ids.length+' separate items?\n\n'+base+' 1 … '+base+' '+ids.length+'\nAsset IDs: '+ids[0]+(ids.length>1?' … '+ids[ids.length-1]:'')+'\n\nThe first one keeps this item\'s history. You can print the new labels next.')) return;
    const units=[];
    ids.forEach((aid,i)=>{
      let u;
      if(i===0) u=g;
      else { u=JSON.parse(JSON.stringify(g)); u.id='gear_'+Date.now()+'_'+i; delete u.missing; delete u.missingLog; u.hoursUsed=0; (db.gearItems).push(u); }
      u.name=base+' '+(i+1); u.assetId=aid; u.qty=1; units.push(u);
    });
    try{ logAudit('Gear split into units',base+' x'+ids.length); }catch(e){}
    save(); closeM('gearDetail'); if(typeof renderCheckout==='function') renderCheckout();
    toast('Split into '+ids.length+' items','success');
    if(typeof qrLabelSheet==='function'&&confirm('Print the '+ids.length+' labels now?')){
      const code=x=>String(x.assetId||x.id); qrLabelSheet('Unit labels',units,3,110,code,x=>x.name,code);
    }
  };
  window.addEventListener('DOMContentLoaded',()=>{
    const o=renderGearDetail; renderGearDetail=function(){
      const r=o.apply(this,arguments);
      const g=(db.gearItems||[]).find(x=>x.id===window._gdId), acts=document.querySelector('#gd-body .gd-acts');
      if(g&&acts&&isAdmin()&&(parseInt(g.qty)||1)>1&&!acts.querySelector('.gd-split')){
        const b=document.createElement('button'); b.className='btn bgh gd-split'; b.textContent='Split into '+Math.min(MAX,parseInt(g.qty))+' units'; b.setAttribute('onclick',"splitUnits('"+String(g.id).replace(/'/g,'')+"')"); acts.appendChild(b);
      }
      return r; };
  });
})();
