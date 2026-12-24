// Verify this URL is the CURRENT production deployment before publishing.
// For staging, replace it with your separate test deployment's /exec URL.
const API_URL = "https://script.google.com/macros/s/AKfycbzb9jXloA1kFxAHJHIYbJ-fHt8aMxFmXVTQo9_EsTSgWe42-ydRHQDAVEtRMpRQOPFt2g/exec";
const $ = id => document.getElementById(id);
const categories=["Lecture notes","Slides","Assignment","Lab manual","Reference","Past examination","Other"];
async function api(action,data={}){
  const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),120000);
  try{
    const response=await fetch(API_URL,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({action,...data}),signal:controller.signal,cache:"no-store"});
    if(!response.ok)throw new Error("Server request failed ("+response.status+").");
    let result;
    try{result=await response.json();}catch(e){throw new Error("Invalid server response. Check your Web App deployment.");}
    if(!result||typeof result!=="object")throw new Error("Invalid server response.");
    return result;
  }catch(e){if(e.name==="AbortError")throw new Error("Request timed out. Refresh before retrying an upload or review.");throw e;}
  finally{clearTimeout(timeout);}
}
function message(id,text,type="danger"){
  const box=$(id);if(!box)return;
  const alert=document.createElement("div");alert.className="alert alert-"+type;alert.textContent=String(text);box.replaceChildren(alert);
}
function clear(id){$(id)?.replaceChildren();}
function node(tag,cls,content){const e=document.createElement(tag);if(cls)e.className=cls;if(content!==undefined)e.textContent=String(content);return e;}
function button(text,cls,fn){const b=node("button","btn "+cls,text);b.type="button";b.addEventListener("click",fn);return b;}
function show(el,yes){el.classList.toggle("d-none",!yes);}
function loading(b,yes,label){if(yes){b.dataset.oldLabel=b.textContent;b.textContent=label;b.disabled=true;}else{b.textContent=b.dataset.oldLabel||b.textContent;b.disabled=false;delete b.dataset.oldLabel;}}
function assertSuccess(data){if(data.error)throw new Error(data.error);return data;}
function formatDate(value){const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleDateString(undefined,{year:"numeric",month:"short",day:"numeric"}):"Date unavailable";}
function sizeLabel(n){n=Number(n)||0;return n>=1048576?(n/1048576).toFixed(1)+" MiB":Math.max(1,Math.ceil(n/1024))+" KiB";}
function fileExtension(name){return String(name||"").split(".").pop().slice(0,5).toUpperCase();}
function downloadFile(data){
  if(typeof data.base64!=="string"||data.base64.length>Math.ceil(10*1024*1024/3)*4||!data.fileName)throw new Error("Invalid download response.");
  const raw=atob(data.base64);if(raw.length>10*1024*1024)throw new Error("File exceeds download limit.");
  const bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  const url=URL.createObjectURL(new Blob([bytes],{type:"application/octet-stream"}));
  const a=document.createElement("a");a.href=url;a.download=String(data.fileName).replace(/[\\\/\x00-\x1f]/g,"_");document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}

let adminToken="",role="",selected=null,requests=[],photoVersion=0,requestVersion=0,photoReady=false,reviewBusy=false,requestsLoading=false;
let usersVersion=0,materialsVersion=0,coursesLoaded=false,materialsBusy=false,activePage="verification";
let courseLoadPromise=null;
const authorize=()=>({adminToken});
function setNav(page){
  if(page==="accounts"&&role!=="SUPER_ADMIN")return;
  if(activePage==="verification"&&page!=="verification"&&!reviewBusy)resetReview();
  activePage=page;
  show($("verificationPage"),page==="verification");show($("materialsPage"),page==="materials");show($("superPanel"),page==="accounts"&&role==="SUPER_ADMIN");
  document.querySelectorAll(".nav-link").forEach(b=>{b.classList.toggle("active",b.dataset.page===page);if(b.dataset.page===page)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");});
  if(page==="materials")openMaterials();if(page==="accounts")loadUsers();
}
document.querySelectorAll(".nav-link").forEach(b=>b.addEventListener("click",()=>setNav(b.dataset.page)));
async function handleLogin(){
  const username=$("username").value.trim(),password=$("password").value,b=$("loginBtn");
  if(!username||!password||b.disabled)return;
  loading(b,true,"Signing in…");clear("loginMsg");
  try{
    const data=assertSuccess(await api("adminLogin",{username,password}));
    if(!data.token||!["ADMIN","SUPER_ADMIN"].includes(data.role))throw new Error("Invalid login response.");
    adminToken=data.token;role=data.role;$("password").value="";
    $("adminName").textContent=data.username||username;$("adminAvatar").textContent=(data.username||username).charAt(0).toUpperCase();
    $("adminRole").textContent=role==="SUPER_ADMIN"?"Super Administrator":"Administrator / Instructor";
    show($("login"),false);show($("dashboard"),true);show($("adminNav"),role==="SUPER_ADMIN");
    setNav("verification");loadRequests();
  }catch(e){message("loginMsg",e.message||"Unable to sign in.");}
  finally{loading(b,false);}
}
function statusBadge(status){const val=String(status||"").toUpperCase();return node("span","badge "+({PENDING:"pending",APPROVED:"approved",REJECTED:"rejected",ACTIVE:"active",DISABLED:"disabled"}[val]||""),val||"Unknown");}
function requestPlaceholder(text){const tr=node("tr"),td=node("td","empty",text);td.colSpan=4;tr.append(td);$("requests").replaceChildren(tr);}
function renderRequests(){
  const search=$("requestSearch").value.trim().toLowerCase(),filter=$("requestStatus").value;
  const visible=requests.filter(r=>(!filter||r.status===filter)&&(!search||[r.studentId,r.courseSheet,r.requestId].some(v=>String(v||"").toLowerCase().includes(search))));
  $("countAll").textContent=requests.length;$("countPending").textContent=requests.filter(r=>r.status==="PENDING").length;$("countRejected").textContent=requests.filter(r=>r.status==="REJECTED").length;
  if(!visible.length){requestPlaceholder(requests.length?"No matching requests.":"No pending or rejected verification requests.");return;}
  const fragment=document.createDocumentFragment();
  visible.forEach(r=>{
    const tr=node("tr",selected?.requestId===r.requestId?"chosen":"");
    const a=node("td","",r.studentId??""),b=node("td","",r.courseSheet??""),c=node("td"),d=node("td");
    c.append(statusBadge(r.status));
    const review=button("Review","btn-sm btn-outline-primary",()=>selectRequest(r));review.disabled=reviewBusy||requestsLoading;d.append(review);tr.append(a,b,c,d);fragment.append(tr);
  });
  $("requests").replaceChildren(fragment);
}
async function loadRequests(){
  if(!adminToken||reviewBusy||requestsLoading)return;
  const token=adminToken,version=++requestVersion,b=$("refresh");requestsLoading=true;resetReview(false);if(!b.disabled)loading(b,true,"Refreshing…");
  if(!requests.length)requestPlaceholder("Loading requests…");else renderRequests();
  try{
    const data=assertSuccess(await api("adminListRequests",{adminToken:token}));
    if(token!==adminToken||version!==requestVersion)return;
    requests=Array.isArray(data.requests)?data.requests:[];
    resetReview(false);renderRequests();
  }catch(e){if(token===adminToken&&version===requestVersion){message("msg",e.message);if(!requests.length)requestPlaceholder("Could not load requests. Select Refresh to try again.");}}
  finally{if(token===adminToken&&version===requestVersion){requestsLoading=false;loading(b,false);if(requests.length)renderRequests();}}
}
function clearPhoto(){photoReady=false;show($("photo"),false);$("photo").removeAttribute("src");show($("photoState"),true);}
function reviewButtons(){const can=!!selected&&photoReady&&selected.status==="PENDING"&&!reviewBusy&&!requestsLoading;$("approve").disabled=!can;$("reject").disabled=!can;}
function resetReview(redraw=true){
  ++photoVersion;selected=null;clearPhoto();$("photoState").textContent="ID-card preview";$("selectedInfo").textContent="Select a request from the list.";$("notes").value="";reviewButtons();if(redraw&&requests.length)renderRequests();
}
async function selectRequest(r){
  if(reviewBusy||requestsLoading||!adminToken)return;
  const token=adminToken,version=++photoVersion;selected=r;clearPhoto();reviewButtons();$("notes").value="";clear("msg");
  const details=node("dl","detail-list");
  [["Student",r.studentId],["Course",r.courseSheet],["Status",r.status],["Request",r.requestId]].forEach(([key,val])=>{details.append(node("dt","",key),node("dd","",val??""));});
  $("selectedInfo").replaceChildren(details);$("photoState").textContent="Loading ID card…";renderRequests();
  try{
    const data=assertSuccess(await api("adminGetPhoto",{adminToken:token,requestId:r.requestId}));
    if(token!==adminToken||version!==photoVersion)return;
    if(!["image/jpeg","image/png","image/webp"].includes(data.mimeType)||typeof data.base64!=="string"||!data.base64)throw new Error("Unsupported or missing ID-card image.");
    const photo=$("photo");
    // Decode first, then ensure this is still the selected request.
    const src="data:"+data.mimeType+";base64,"+data.base64;
    const decoded=new Image();decoded.src=src;await decoded.decode();
    if(token!==adminToken||version!==photoVersion)return;
    photo.src=src;show(photo,true);show($("photoState"),false);photoReady=true;reviewButtons();
  }catch(e){if(token===adminToken&&version===photoVersion){clearPhoto();$("photoState").textContent="Unable to load photo. Select the request again.";message("msg",e.message);reviewButtons();}}
}
async function reviewRequest(decision){
  if(!selected||!photoReady||selected.status!=="PENDING"||reviewBusy)return;
  const token=adminToken,r=selected;
  reviewBusy=true;reviewButtons();renderRequests();$("refresh").disabled=true;clear("msg");
  try{
    const data=assertSuccess(await api("adminReviewRequest",{adminToken:token,requestId:r.requestId,rowVersion:r.rowVersion,decision,notes:$("notes").value.trim()}));
    if(token!==adminToken)return;
    resetReview(false);
    // Remove stale pending item before refresh so it cannot be approved twice in the UI.
    requests=requests.filter(x=>x.requestId!==r.requestId);renderRequests();
    message("msg",data.warning||"Request updated successfully.",data.warning?"warning":"success");
    reviewBusy=false;$("refresh").disabled=false;await loadRequests();
  }catch(e){
    if(token===adminToken){message("msg",e.message+" If the decision may have been saved, refresh before retrying.");}
  }finally{if(token===adminToken){reviewBusy=false;reviewButtons();renderRequests();$("refresh").disabled=false;}}
}
async function loadUsers(){
  if(role!=="SUPER_ADMIN"||!adminToken)return;
  const token=adminToken,version=++usersVersion,b=$("refreshUsers");if(!b.disabled)loading(b,true,"Loading…");
  $("users").replaceChildren(node("p","muted","Loading administrator accounts…"));
  try{
    const data=assertSuccess(await api("adminListUsers",{adminToken:token}));
    if(token!==adminToken||version!==usersVersion)return;
    const f=document.createDocumentFragment();
    for(const u of data.users||[]){
      const item=node("div","user-item"),info=node("div");
      info.append(node("div","material-title",u.username),node("div","material-meta",u.role==="SUPER_ADMIN"?"Super Administrator":"Administrator / instructor"),statusBadge(u.status));
      const b=button(u.status==="ACTIVE"?"Disable":"Enable",u.status==="ACTIVE"?"btn-sm btn-outline-danger":"btn-sm btn-outline-success",()=>changeUserStatus(u,b));
      item.append(info,b);f.append(item);
    }
    if(!f.childNodes.length)f.append(node("p","muted","No administrator accounts."));
    $("users").replaceChildren(f);
  }catch(e){if(token===adminToken&&version===usersVersion){message("msg",e.message);$("users").replaceChildren(node("p","muted","Could not load accounts."));}}
  finally{if(token===adminToken&&version===usersVersion)loading(b,false);}
}
async function changeUserStatus(u,b){
  if(b.disabled||role!=="SUPER_ADMIN")return;
  const status=u.status==="ACTIVE"?"DISABLED":"ACTIVE";
  if(!confirm((status==="DISABLED"?"Disable ":"Enable ")+u.username+"?"))return;
  const token=adminToken;loading(b,true,"Updating…");
  try{assertSuccess(await api("adminChangeUserStatus",{adminToken:token,adminId:u.adminId,status}));if(token!==adminToken)return;message("msg","Administrator account updated.","success");await loadUsers();}
  catch(e){if(token===adminToken)message("msg",e.message);}
  finally{loading(b,false);}
}
async function createAdmin(){
  const b=$("createAdmin"),username=$("newUser").value.trim(),password=$("newUserPw").value,newRole=$("newRole").value;
  if(b.disabled||role!=="SUPER_ADMIN")return;
  const token=adminToken;loading(b,true,"Creating…");
  try{
    assertSuccess(await api("adminCreateUser",{adminToken:token,username,password,role:newRole}));
    if(token!==adminToken)return;
    $("newUser").value="";$("newUserPw").value="";message("msg","Administrator account created.","success");await loadUsers();
  }catch(e){if(token===adminToken)message("msg",e.message);}
  finally{loading(b,false);}
}
function fillCategories(select,selectedValue){
  select.replaceChildren(...categories.map(c=>{const o=node("option","",c);o.value=c;o.selected=c===selectedValue;return o;}));
}
fillCategories($("materialCategory"),categories[0]);
async function loadMaterialCourses(force=false){
  if(coursesLoaded&&!force)return true;
  if(courseLoadPromise)return courseLoadPromise;
  const token=adminToken;
  courseLoadPromise=(async()=>{
    const old=$("materialCourse").value;
    try{
      const data=assertSuccess(await api("getCourses"));if(token!==adminToken)return false;
      const first=node("option","","Select active course");first.value="";
      const options=(data.courses||[]).map(c=>{const o=node("option","",c.name||c.sheet);o.value=c.sheet;return o;});
      $("materialCourse").replaceChildren(first,...options);
      if(options.some(o=>o.value===old))$("materialCourse").value=old;
      coursesLoaded=true;return true;
    }catch(e){if(token===adminToken)message("materialsMsg",e.message);return false;}
    finally{if(token===adminToken)courseLoadPromise=null;}
  })();
  return courseLoadPromise;
}
async function openMaterials(){if(await loadMaterialCourses())await loadMaterials();}
function materialEmpty(text){$("adminMaterials").replaceChildren(node("p","muted small",text));}
async function loadMaterials(){
  if(!adminToken)return;
  const token=adminToken,course=$("materialCourse").value,v=++materialsVersion;
  if(!course){$("materialsSub").textContent="Select a course to view its uploaded files.";materialEmpty("No course selected.");return;}
  materialEmpty("Loading course materials…");$("materialsSub").textContent=course;
  try{
    const data=assertSuccess(await api("adminListMaterials",{adminToken:token,courseSheet:course}));
    if(token!==adminToken||v!==materialsVersion||course!==$("materialCourse").value)return;
    const records=data.materials||[];$("materialsSub").textContent=records.length+" file"+(records.length===1?"":"s")+" · "+course;
    if(!records.length){materialEmpty("No materials uploaded for this course yet.");return;}
    const f=document.createDocumentFragment();
    records.forEach(m=>{
      const item=node("article","material-item"),head=node("div","item-header"),info=node("div");
      info.append(node("div","material-title",m.title),node("div","material-meta",m.fileName+" · "+sizeLabel(m.sizeBytes)),node("div","material-meta",formatDate(m.uploadedAt)));
      head.append(info,node("span","badge "+(m.isActive?"active":"hidden-state"),m.isActive?"Published":"Hidden"));
      const edits=node("div","edit-fields");
      const l1=node("label","","Title"),title=node("input");title.value=m.title;title.maxLength=150;l1.append(title);
      const l2=node("label","","Category"),cat=node("select");fillCategories(cat,m.category);l2.append(cat);edits.append(l1,l2);
      const actions=node("div","item-actions");
      const save=button("Save changes","btn-sm btn-outline-primary",()=>updateMaterial(m,title,cat,m.isActive,item,save));
      const publish=button(m.isActive?"Hide":"Publish",m.isActive?"btn-sm btn-outline-danger":"btn-sm btn-outline-success",()=>updateMaterial(m,title,cat,!m.isActive,item,publish));
      const download=button("Download","btn-sm btn-outline-secondary",()=>adminDownload(m,download));
      actions.append(save,publish,download);item.append(head,edits,actions);f.append(item);
    });
    $("adminMaterials").replaceChildren(f);
  }catch(e){if(token===adminToken&&v===materialsVersion){message("materialsMsg",e.message);materialEmpty("Could not load materials. Refresh to try again.");}}
}
async function refreshMaterials(){if(materialsBusy)return;clear("materialsMsg");const b=$("refreshMaterials");loading(b,true,"Refreshing…");try{if(await loadMaterialCourses(true))await loadMaterials();}finally{loading(b,false);}}
function readFile(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error("Could not read file."));reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.readAsDataURL(file);});}
async function uploadMaterial(){
  if(materialsBusy||!adminToken)return;
  const file=$("materialFile").files[0],courseSheet=$("materialCourse").value,title=$("materialTitle").value.trim(),category=$("materialCategory").value;
  if(!file||!file.size||file.size>10*1024*1024){message("materialsMsg","Select a non-empty file no larger than 10 MiB.");return;}
  const token=adminToken,b=$("uploadBtn");materialsBusy=true;loading(b,true,"Uploading…");$("materialCourse").disabled=true;clear("materialsMsg");
  try{
    const base64=await readFile(file);if(token!==adminToken)return;
    const uploaded=assertSuccess(await api("adminUploadMaterial",{adminToken:token,courseSheet,title,category,fileName:file.name,base64}));if(!uploaded.success)throw new Error("Upload confirmation missing.");
    if(token!==adminToken)return;
    $("materialTitle").value="";$("materialFile").value="";message("materialsMsg","Material uploaded and published.","success");await loadMaterials();
  }catch(e){if(token===adminToken)message("materialsMsg",e.message+" Refresh the list before retrying if the upload might have succeeded.");}
  finally{if(token===adminToken){materialsBusy=false;loading(b,false);$("materialCourse").disabled=false;}}
}
async function updateMaterial(m,title,cat,isActive,item,b){
  if(materialsBusy||!adminToken||b.disabled)return;
  const token=adminToken,controls=[...item.querySelectorAll("button,input,select")];materialsBusy=true;controls.forEach(c=>c.disabled=true);clear("materialsMsg");
  try{
    assertSuccess(await api("adminUpdateMaterial",{adminToken:token,materialId:m.materialId,rowVersion:m.rowVersion,title:title.value.trim(),category:cat.value,isActive}));
    if(token!==adminToken)return;
    message("materialsMsg","Material updated.","success");await loadMaterials();
  }catch(e){if(token===adminToken)message("materialsMsg",e.message);}
  finally{if(token===adminToken){materialsBusy=false;controls.forEach(c=>c.disabled=false);}}
}
async function adminDownload(m,b){
  const token=adminToken;loading(b,true,"Preparing…");
  try{const data=assertSuccess(await api("adminDownloadMaterial",{adminToken:token,materialId:m.materialId}));if(token===adminToken)downloadFile(data);}
  catch(e){if(token===adminToken)message("materialsMsg",e.message);}
  finally{loading(b,false);}
}
async function handleLogout(){
  const token=adminToken;adminToken="";role="";requests=[];selected=null;++requestVersion;++usersVersion;++materialsVersion;resetReview(false);requestPlaceholder("Sign in to load requests.");
  $("adminMaterials").replaceChildren();$("users").replaceChildren();$("materialTitle").value="";$("materialFile").value="";$("materialCourse").replaceChildren(node("option","","Select course"));$("newUser").value="";$("newUserPw").value="";$("password").value="";$("requestSearch").value="";$("requestStatus").value="";["countAll","countPending","countRejected"].forEach(id=>$(id).textContent="—");
  reviewBusy=false;requestsLoading=false;materialsBusy=false;coursesLoaded=false;courseLoadPromise=null;["refresh","refreshUsers","refreshMaterials","uploadBtn","materialCourse"].forEach(id=>{$(id).disabled=false;if($(id).dataset.oldLabel)loading($(id),false);});
  clear("msg");clear("materialsMsg");show($("dashboard"),false);show($("login"),true);$("username").focus();
  try{if(token)assertSuccess(await api("adminLogout",{adminToken:token}));}
  catch(e){if(!adminToken)message("loginMsg","Signed out locally, but server logout could not be confirmed. Close this tab.","warning");}
}
$("loginForm").addEventListener("submit",e=>{e.preventDefault();handleLogin();});
$("refresh").addEventListener("click",loadRequests);
$("requestSearch").addEventListener("input",renderRequests);$("requestStatus").addEventListener("change",renderRequests);
$("approve").addEventListener("click",()=>reviewRequest("APPROVE"));$("reject").addEventListener("click",()=>reviewRequest("REJECT"));
$("createForm").addEventListener("submit",e=>{e.preventDefault();createAdmin();});$("refreshUsers").addEventListener("click",loadUsers);
$("refreshMaterials").addEventListener("click",refreshMaterials);$("materialCourse").addEventListener("change",()=>{clear("materialsMsg");loadMaterials();});$("uploadForm").addEventListener("submit",e=>{e.preventDefault();uploadMaterial();});
$("logout").addEventListener("click",handleLogout);
