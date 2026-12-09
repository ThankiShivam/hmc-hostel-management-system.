const $ = id => document.getElementById(id);
let user, csrfToken, selected, offset=0, staff=[];
async function api(path,method='GET',body) {
  const response=await fetch(path,{method,headers:{'Content-Type':'application/json',...(csrfToken?{'X-CSRF-Token':csrfToken}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const result=response.status===204?null:await response.json();
  if(!response.ok) {
    if(response.status===401) signedOut();
    throw new Error(result.error||'Request failed.');
  }
  return result;
}
function message(value){$('message').textContent=value;}
function signedOut(){user=null;csrfToken=null;selected=null;$('workspace').hidden=true;$('identity').hidden=true;$('login-panel').hidden=false;$('complaints').replaceChildren();$('events').replaceChildren();$('detail').hidden=true;}
async function session(){
  user=await api('/api/auth/me');csrfToken=user.csrfToken;
  $('login-panel').hidden=true;$('workspace').hidden=false;$('identity').hidden=false;
  $('user-label').textContent=`${user.username} · ${user.role}`;
  $('create-panel').hidden=user.role!=='student';$('reports-link').hidden=user.role!=='admin';
  $('scope-label').textContent=user.role==='student'?'Your reports and their progress.':user.role==='warden'?'Complaints in your assigned wing.':'All hostel complaints.';
  if(user.role!=='student')staff=await api('/api/portal/staff');
  offset=0;await list();
}
async function list(){
  const page=await api(`/api/portal/complaints?limit=10&offset=${offset}`);
  $('complaints').replaceChildren();
  for(const row of page.items){const li=document.createElement('li'),button=document.createElement('button');button.textContent=`#${row.comp_id} · ${row.type} — ${row.status}`;button.addEventListener('click',()=>run(()=>detail(row.comp_id)));li.append(button);$('complaints').append(li);}
  if(!page.items.length){const li=document.createElement('li');li.textContent='No complaints on this page.';$('complaints').append(li);}
  $('previous').disabled=offset===0;$('next').disabled=!page.hasMore;$('page-label').textContent=`Page ${offset/10+1}`;
}
async function detail(id){
  const data=await api(`/api/portal/complaints/${id}`);selected=data.complaint;
  $('detail').hidden=false;$('detail-title').textContent=`Complaint #${id} · ${selected.type}`;
  $('detail-description').textContent=selected.description;$('detail-status').textContent=`${selected.status} · Revision ${selected.version}`;
  $('events').replaceChildren();
  for(const item of data.events){const li=document.createElement('li');li.textContent=`${item.actor} · ${item.action} → ${item.to_status} · ${new Date(item.occurred_at).toLocaleString()} — ${item.note}`;$('events').append(li);}
  if(!data.events.length){const li=document.createElement('li');li.textContent='Imported complaint; no historical audit events.';$('events').append(li);}
  const manager=user.role!=='student',actions=[];
  if(manager&&['Open','In Progress'].includes(selected.status))actions.push('assign');
  if(manager&&selected.status==='In Progress')actions.push('resolve');
  if(user.role!=='warden'&&selected.status==='Resolved')actions.push('close');
  if(user.role!=='warden'&&['Resolved','Closed'].includes(selected.status))actions.push('reopen');
  $('actions').replaceChildren(...actions.map(action=>new Option(action,action)));
  $('staff').replaceChildren(...staff.map(person=>new Option(`${person.name} · ${person.role}`,person.staff_id)));
  $('action-form').hidden=!actions.length;$('staff-label').hidden=$('actions').value!=='assign';
  $('action-form').elements.note.value='';
}
async function run(work){try{message('');await work();}catch(error){message(error.message);}}
$('login').addEventListener('submit',event=>{event.preventDefault();run(async()=>{const form=event.target;await api('/api/auth/login','POST',Object.fromEntries(new FormData(form)));form.elements.password.value='';await session();});});
$('logout').addEventListener('click',()=>run(async()=>{await api('/api/auth/logout','POST',{});signedOut();message('Signed out.');}));
$('create').addEventListener('submit',event=>{event.preventDefault();run(async()=>{const result=await api('/api/portal/complaints','POST',Object.fromEntries(new FormData(event.target)));event.target.reset();offset=0;await list();await detail(result.comp_id);message('Complaint submitted.');});});
$('actions').addEventListener('change',()=>{$('staff-label').hidden=$('actions').value!=='assign';});
$('action-form').addEventListener('submit',event=>{event.preventDefault();run(async()=>{const id=selected.comp_id;await api(`/api/portal/complaints/${id}/actions`,'POST',{...Object.fromEntries(new FormData(event.target)),version:selected.version});await list();await detail(id);message('Update saved.');});});
$('refresh').addEventListener('click',()=>run(async()=>{await list();if(selected)await detail(selected.comp_id);}));
$('previous').addEventListener('click',()=>run(async()=>{offset=Math.max(0,offset-10);await list();}));
$('next').addEventListener('click',()=>run(async()=>{offset+=10;await list();}));
session().catch(error=>{signedOut();if(error.message!=='Sign in to continue.')message(error.message);});
