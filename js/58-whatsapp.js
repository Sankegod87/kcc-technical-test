// WhatsApp links: open WhatsApp with the message already written. Nothing is sent until the person presses Send in WhatsApp.
(function(){
  window.waNum=function(raw){
    let d=String(raw||'').replace(/[^\d]/g,'');
    if(d.length===10) d='1'+d;
    return d.length>=11&&d.length<=15?d:'';
  };
  window.waOpen=function(text,phone){
    const n=phone?waNum(phone):'';
    if(phone&&!n){ toast('That phone number does not look right','error'); return; }
    const url='https://wa.me/'+n+'?text='+encodeURIComponent(text);
    const w=window.open(url,'_blank','noopener'); if(!w) toast('Allow pop-ups to open WhatsApp','error');
  };
  // Text message (SMS): opens the phone's messages app with the text ready.
  window.smsOpen=function(text,phone){
    const n=waNum(phone); if(!n){ toast('That phone number does not look right','error'); return; }
    location.href='sms:+'+n+'?&body='+encodeURIComponent(text);
  };
  // Sunday schedule post for the crew group
  window.waSundayText=function(){
    const sun=sdNextSunday(), entry=(db.schedules||{})[schedKey(sun)]||{crew:[],roles:{}}, tm=sdTimes(sun);
    const f=d=>d.toLocaleTimeString('en-CA',{hour:'numeric',minute:'2-digit'});
    const lines=(entry.crew||[]).map(id=>{ const t=(db.technicians||[]).find(x=>x.id===id); return t?((entry.roles&&entry.roles[id])||'Crew')+': '+t.name:''; }).filter(Boolean);
    if(!lines.length) return '';
    return 'KCC tech schedule: '+sun.toLocaleDateString('en-CA',{weekday:'long',month:'long',day:'numeric'})+'\nCall time: '+f(tm.call)+'\nService: '+f(tm.svc)+'\n\n'+lines.join('\n')+'\n\nReply here if you can\'t make it.';
  };
  window.waPostSunday=function(){
    const t=waSundayText(); if(!t){ toast('Nobody is scheduled for Sunday yet','error'); return; }
    waOpen(t);
  };
  // Message a person who made a tech request
  window.waRequestText=function(r){
    const name=String(r.requesterName||'there').split(' ')[0], ref=r.ref?(' '+r.ref):'';
    const what=(r.eventType||r.title||'your event')+(r.neededBy?' on '+(typeof fmtDate==='function'?fmtDate(r.neededBy):r.neededBy):'');
    const up=(r.uploadFolder&&/^https:\/\/(drive|docs)\.google\.com\//i.test(r.uploadFolder.url||'')&&r.uploadFolder.shared!==false)?'\n\nYou can add your files here: '+r.uploadFolder.url:'';
    if(r.status==='approved'||r.status==='progress') return 'Hi '+name+', this is the KCC tech team. Your request'+ref+' for '+what+' is approved. We will be in touch with the details.'+up;
    if(r.status==='declined') return 'Hi '+name+', this is the KCC tech team about your request'+ref+' for '+what+'. We are not able to cover it. Please reply and we can talk through options.';
    if(r.status==='done') return 'Hi '+name+', this is the KCC tech team. Your request'+ref+' for '+what+' is complete. Thank you!';
    return 'Hi '+name+', this is the KCC tech team. We got your request'+ref+' for '+what+'. We will confirm the details shortly.'+up;
  };
  window.reqText=function(id){
    const r=(db.techRequests||[]).find(x=>x.id===id); if(!r) return;
    smsOpen(waRequestText(r),r.requesterContact);
  };
  window.reqWhatsApp=function(id){
    const r=(db.techRequests||[]).find(x=>x.id===id); if(!r) return;
    waOpen(waRequestText(r),r.requesterContact);
  };
  window.addEventListener('DOMContentLoaded',()=>{
    const o=renderSunday; renderSunday=function(){
      const r=o.apply(this,arguments);
      const top=document.querySelector('#sundayRoot .sd-top');
      if(top&&isAdmin()&&!top.querySelector('.wa-post')){
        const b=document.createElement('button'); b.className='btn bgh wa-post'; b.style.cssText='background:#25D366;border-color:#25D366;color:#073B1B;font-weight:600;align-self:flex-start';
        b.textContent='💬 Post to crew group'; b.setAttribute('onclick','waPostSunday()'); top.appendChild(b);
      }
      return r; };
  });
})();
