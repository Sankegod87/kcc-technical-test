// Special events: "Email the crew" when an event is saved. Reminders 48 hours before are sent by the server (index.js, eventReminders).
function eventEmailRows(ev,t){
  const when=new Date(ev.date).toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'});
  const time=ev.time?ev.time+(ev.endTime?' to '+ev.endTime:''):'';
  const role=(ev.roles&&ev.roles[t.id])||'';
  return [['Event',ev.title],['Date',when],['Time',time],['Where',ev.location||''],['Your role',role]].filter(r=>r[1]);
}
async function emailEventCrew(ev,isUpdate){
  if(typeof emailjs==='undefined'||typeof EJSID==='undefined'){ toast('Email is not set up on this device','error'); return; }
  const all=(db.technicians||[]).filter(t=>t.active!==false&&t.email);
  const crew=(ev.crew||[]).length?all.filter(t=>ev.crew.includes(t.id)):all;
  if(!crew.length){ toast('No crew with an email to notify','info'); return; }
  let ok=0,bad=0;
  for(const t of crew){
    try{
      await emailjs.send(EJSID,EJTPL,kccNoticeParams(t,(isUpdate?'Updated: ':'Special event: ')+ev.title,{
        tone:'blue',badge:isUpdate?'Event updated':'Special event',headline:ev.title,rows:eventEmailRows(ev,t),
        body:[ev.notes,ev.rundown?'Rundown:\n'+ev.rundown:''].filter(Boolean).join('\n\n')}));
      ok++;
    }catch(e){ bad++; }
  }
  logAudit('Special Event Emailed',ev.title+' ('+ok+' sent'+(bad?', '+bad+' failed':'')+')');
  toast(ok+' email'+(ok===1?'':'s')+' sent'+(bad?', '+bad+' failed':''),bad?'error':'success');
}
