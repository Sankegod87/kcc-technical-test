// Search bar for Asset Checkout: filters the cards on every tab (name, asset ID, category, notes, who has it).
(function(){
  function apply(){
    const inp=document.getElementById('co-search'), list=document.getElementById('co-list'); if(!inp||!list) return;
    const q=(inp.value||'').toLowerCase().trim(), clr=document.getElementById('co-search-x');
    if(clr) clr.style.display=q?'':'none';
    const old=document.getElementById('co-nomatch'); if(old) old.remove();
    const cards=[...list.querySelectorAll('.co-card')]; let shown=0;
    cards.forEach(c=>{ const hit=!q||c.textContent.toLowerCase().includes(q); c.style.display=hit?'':'none'; if(hit) shown++; });
    if(q&&cards.length&&!shown){ const d=document.createElement('p'); d.id='co-nomatch'; d.className='dim'; d.style.padding='16px'; d.textContent='Nothing matches "'+inp.value.trim()+'".'; list.appendChild(d); }
  }
  window.coSearch=apply;
  window.coSearchClear=function(){ const i=document.getElementById('co-search'); if(i){ i.value=''; apply(); i.focus(); } };
  window.addEventListener('DOMContentLoaded',()=>{
    const o=renderCheckout; renderCheckout=function(){ const r=o.apply(this,arguments); apply(); return r; };
  });
})();
