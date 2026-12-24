// Verify this URL is the CURRENT production deployment before publishing.
// For staging, replace it with your separate test deployment's /exec URL.
const API_URL = "https://script.google.com/macros/s/AKfycbxCRMsPFfV--CR_gVbng_1_9imZuVAP9vc9ZaDt1Xk7qgIGjFimo2smjdkLPBHHTJ2q7A/exec";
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

const SESSION_KEY="ddu.student.session.v3";
let sessionToken="",courseSheet="",courseLabel="",studentId="",passwordSetupToken="",passwordSetupPurpose="",otpContext=null;
let page="results",accountBusy=false,materialsVersion=0,resultsVersion=0,courseVersion=0;
function writeSession(){
  try{sessionStorage.setItem(SESSION_KEY,JSON.stringify({token:sessionToken,courseSheet,courseLabel}));}catch(e){}
}
function readSession(){
  try{const s=JSON.parse(sessionStorage.getItem(SESSION_KEY)||"null");return s&&/^[a-f0-9]{64}$/.test(s.token)?s:null;}catch(e){return null;}
}
function deleteSession(){try{sessionStorage.removeItem(SESSION_KEY);}catch(e){}}
function clearOtp(){
  otpContext=null;passwordSetupToken="";passwordSetupPurpose="";$("otp").value="";show($("otpArea"),false);
}
function loginInputChanged(){if(!accountBusy)clearOtp();}
$("course").addEventListener("change",loginInputChanged);$("studentId").addEventListener("input",loginInputChanged);
function setAccountBusy(yes,buttonId,label){
  accountBusy=yes;
  for(const id of ["passwordLogin","sendOtp","verifyOtp","completePasswordSetup","cancelSetup","course","studentId","password","otp","setupNewPassword","confirmPassword"])$(id).disabled=yes;
  if(buttonId)loading($(buttonId),yes,label);
}
async function loadCourses(){
  const v=++courseVersion;
  try{
    const data=assertSuccess(await api("getCourses"));if(v!==courseVersion||sessionToken)return;
    const first=node("option","","Select course / section");first.value="";
    const options=(data.courses||[]).map(c=>{const o=node("option","",c.name||c.sheet);o.value=c.sheet;return o;});
    $("course").replaceChildren(first,...options);
    if(options.some(o=>o.value===courseSheet))$("course").value=courseSheet;
    if(!options.length)message("loginAlert","No active courses are currently available.","warning");
  }catch(e){if(v===courseVersion&&!sessionToken){$("course").replaceChildren(node("option","","Could not load courses"));$("course").firstChild.value="";message("loginAlert",e.message+" Reload to retry.");}}
}
function captureIdentity(){
  courseSheet=$("course").value;courseLabel=$("course").selectedOptions[0]?.textContent||courseSheet;studentId=$("studentId").value.trim();
  return !!courseSheet&&!!studentId;
}
function setPage(next){
  page=next;
  show($("resultsPage"),next==="results");show($("materialsPage"),next==="materials");show($("passwordPage"),next==="password");
  document.querySelectorAll(".nav-link").forEach(b=>{b.classList.toggle("active",b.dataset.page===next);if(b.dataset.page===next)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");});
  if(next==="materials")loadMaterials();
}
document.querySelectorAll(".nav-link").forEach(b=>b.addEventListener("click",()=>setPage(b.dataset.page)));
function enterPortal(data){
  if(!data||!data.sessionToken||!data.student)throw new Error("The server did not return a valid student session.");
  sessionToken=data.sessionToken;writeSession();clearOtp();$("password").value="";$("setupNewPassword").value="";$("confirmPassword").value="";
  clear("loginAlert");clear("setupAlert");clear("pwAlert");clear("portalMsg");
  show($("signinShell"),false);show($("resultPanel"),true);
  renderStudent(data.student);setPage("results");
}
async function handlePasswordLogin(){
  if(accountBusy||!captureIdentity())return message("loginAlert","Select a course and enter Student ID and password.");
  const password=$("password").value;if(!password)return message("loginAlert","Enter your password.");
  setAccountBusy(true,"passwordLogin","Signing in…");clear("loginAlert");
  try{
    const data=await api("passwordLogin",{courseSheet,studentId,password});
    if(data.error){
      message("loginAlert",data.passwordSetupRequired?"Use Telegram OTP to create your private password.":data.error,data.passwordSetupRequired?"warning":"danger");
      return;
    }
    enterPortal(data);
  }catch(e){message("loginAlert",e.message);}
  finally{setAccountBusy(false,"passwordLogin");}
}
async function handleSendOtp(){
  if(accountBusy)return;
  if(!captureIdentity())return message("loginAlert","Select a course and enter Student ID.");
  setAccountBusy(true,"sendOtp","Sending OTP…");clear("loginAlert");clearOtp();
  const context={courseSheet,studentId};
  try{
    const data=assertSuccess(await api("requestOtp",context));
    passwordSetupPurpose=data.purpose||"";otpContext={...context,purpose:passwordSetupPurpose};show($("otpArea"),true);
    message("loginAlert",data.message||"OTP sent to your verified Telegram account.","success");
  }catch(e){message("loginAlert",e.message);}
  finally{setAccountBusy(false,"sendOtp");if(otpContext)$("otp").focus();}
}
async function handleVerifyOtp(){
  if(accountBusy)return;
  const code=$("otp").value.trim();
  if(!otpContext||!/^\d{6}$/.test(code))return message("loginAlert","Request an OTP and enter the six-digit code.");
  setAccountBusy(true,"verifyOtp","Verifying…");
  try{
    const data=assertSuccess(await api("verifyOtp",{...otpContext,otp:code}));
    if(!data.passwordSetupRequired||!data.passwordSetupToken)throw new Error("Password setup token was not returned.");
    passwordSetupToken=data.passwordSetupToken;passwordSetupPurpose=data.purpose||otpContext.purpose;
    const reset=passwordSetupPurpose==="RESET";$("passwordSetupTitle").textContent=reset?"Reset your password":"Create your password";
    $("passwordSetupMessage").textContent=reset?"Your identity is verified. Set a new password.":"Your identity is verified. Create a private password.";
    $("password").value="";$("otp").value="";$("setupNewPassword").value="";$("confirmPassword").value="";
    clear("setupAlert");show($("loginPanel"),false);show($("passwordSetupPanel"),true);
  }catch(e){message("loginAlert",e.message);}
  finally{setAccountBusy(false,"verifyOtp");if(passwordSetupToken)$("setupNewPassword").focus();}
}
async function handleCompletePasswordSetup(){
  if(accountBusy)return;
  const newPassword=$("setupNewPassword").value;
  if(!passwordSetupToken)return message("setupAlert","Request a new OTP to continue.");
  if(newPassword.length<8||newPassword!==$("confirmPassword").value)return message("setupAlert","Enter matching passwords of at least 8 characters.");
  setAccountBusy(true,"completePasswordSetup","Saving password…");clear("setupAlert");
  try{enterPortal(assertSuccess(await api("completePasswordSetup",{passwordSetupToken,newPassword})));}
  catch(e){message("setupAlert",e.message);}
  finally{setAccountBusy(false,"completePasswordSetup");}
}
function cancelSetup(){
  if(accountBusy)return;
  clearOtp();$("setupNewPassword").value="";$("confirmPassword").value="";
  show($("passwordSetupPanel"),false);show($("loginPanel"),true);clear("setupAlert");
}
function renderStudent(student){
  const p=student.profile||{},name=[p["First Name"],p["Father Name"],p["GFather Name"]].filter(Boolean).join(" ")||p["Student ID"]||studentId||"Student";
  $("studentName").textContent=name;$("studentAvatar").textContent=String(name).slice(0,1).toUpperCase();$("studentCourse").textContent=courseLabel||courseSheet||"Current course";
  $("welcomeStudent").textContent="Welcome, "+(p["First Name"]||name);$("welcomeCourse").textContent=courseLabel||courseSheet||"Your academic records";
  const info=document.createDocumentFragment(),table=document.createDocumentFragment();
  for(const [key,val] of Object.entries(p)){
    if(String(key).trim().toLowerCase()==="password")continue;
    const field=node("div","profile-field");field.append(node("span","label",key),node("span","value",val==null||val===""?"—":val));info.append(field);
  }
  for(const a of student.assessments||[]){
    if(String(a.label||"").trim().toLowerCase()==="password")continue;
    const row=node("tr");row.append(node("td","",a.label??""),node("td","",a.value==null||a.value===""?"—":a.value));table.append(row);
  }
  if(!table.childNodes.length){const tr=node("tr"),td=node("td","empty","No assessment results available.");td.colSpan=2;tr.append(td);table.append(tr);}
  if(!info.childNodes.length)info.append(node("p","muted","No profile fields available."));
  $("profile").replaceChildren(info);$("assessmentRows").replaceChildren(table);
  $("resultUpdated").textContent="Updated "+new Date().toLocaleTimeString(undefined,{hour:"2-digit",minute:"2-digit"});
}
async function refreshResults(){
  const token=sessionToken,v=++resultsVersion,b=$("refreshResults");if(!token||b.disabled)return;
  loading(b,true,"Refreshing…");clear("portalMsg");
  try{
    const data=assertSuccess(await api("getStudent",{sessionToken:token}));
    if(token!==sessionToken||v!==resultsVersion)return;
    if(!data.student)throw new Error("Results were not returned.");
    renderStudent(data.student);
  }catch(e){if(token===sessionToken&&v===resultsVersion){if(/session expired|student record not found|unauthorized/i.test(e.message)){resetLocal("Your session has expired. Please sign in again.");}else message("portalMsg",e.message+" Displayed results have not been refreshed.","warning");}}
  finally{if(token===sessionToken&&v===resultsVersion)loading(b,false);}
}
function resetLocal(notice=""){
  sessionToken="";deleteSession();++materialsVersion;++resultsVersion;clearOtp();studentId="";
  $("profile").replaceChildren();$("assessmentRows").replaceChildren();$("studentMaterials").replaceChildren();$("resultUpdated").textContent="";$("studentName").textContent="";$("welcomeStudent").textContent="Welcome";$("welcomeCourse").textContent="";$("newPassword").value="";$("changeConfirm").value="";$("password").value="";
  clear("portalMsg");clear("materialsMsg");clear("pwAlert");clear("loginAlert");clear("setupAlert");
  show($("resultPanel"),false);show($("signinShell"),true);show($("passwordSetupPanel"),false);show($("loginPanel"),true);
  for(const id of ["refreshResults","refreshMaterials","changePassword"]){if($(id).dataset.oldLabel)loading($(id),false);}
  if(notice)message("loginAlert",notice,"warning");
  loadCourses();
}
async function handleChangePassword(){
  const token=sessionToken,b=$("changePassword"),newPassword=$("newPassword").value;
  if(!token||b.disabled)return;
  if(newPassword.length<8||newPassword!==$("changeConfirm").value)return message("pwAlert","Enter matching passwords of at least 8 characters.");
  loading(b,true,"Updating…");clear("pwAlert");
  try{
    const data=assertSuccess(await api("changePassword",{sessionToken:token,newPassword}));
    if(token!==sessionToken)return;
    $("newPassword").value="";$("changeConfirm").value="";
    if(data.reauthenticate){resetLocal("Password changed. Please sign in with your new password.");}
    else message("pwAlert",data.message||"Password changed successfully.","success");
  }catch(e){if(token===sessionToken)message("pwAlert",e.message);}
  finally{if(token===sessionToken)loading(b,false);}
}
async function handleLogout(){
  const token=sessionToken;resetLocal();
  try{if(token)assertSuccess(await api("logout",{sessionToken:token}));}
  catch(e){if(!sessionToken)message("loginAlert","Signed out locally, but server logout could not be confirmed. Close this tab.","warning");}
}
async function loadMaterials(){
  const token=sessionToken;if(!token)return;const v=++materialsVersion,b=$("refreshMaterials");
  if(!b.disabled)loading(b,true,"Loading…");
  clear("materialsMsg");$("studentMaterials").replaceChildren(node("p","muted","Loading course materials…"));$("materialCount").textContent="";
  try{
    const data=assertSuccess(await api("studentListMaterials",{sessionToken:token}));
    if(token!==sessionToken||v!==materialsVersion)return;
    const materials=data.materials||[];$("materialCount").textContent=materials.length+" resource"+(materials.length===1?"":"s");
    if(!materials.length){$("studentMaterials").replaceChildren(node("p","muted","Your instructor has not published materials for this course yet."));return;}
    const f=document.createDocumentFragment();
    materials.forEach(m=>{
      const item=node("article","material-item"),resource=node("div","resource"),info=node("div");
      info.append(node("div","material-title",m.title),node("div","material-meta",m.category+" · "+sizeLabel(m.sizeBytes)),node("div","material-meta",m.fileName),node("div","material-meta","Published "+formatDate(m.uploadedAt)));
      resource.append(node("span","file-icon",fileExtension(m.fileName)),info);
      const actions=node("div","item-actions");
      const download=button("Download file","btn-sm btn-outline-primary",async()=>{
        if(download.disabled||token!==sessionToken)return;
        loading(download,true,"Preparing…");
        try{const response=assertSuccess(await api("studentDownloadMaterial",{sessionToken:token,materialId:m.materialId}));if(token===sessionToken)downloadFile(response);}
        catch(e){if(token===sessionToken)message("materialsMsg",e.message);}
        finally{loading(download,false);}
      });
      actions.append(download);item.append(resource,actions);f.append(item);
    });
    $("studentMaterials").replaceChildren(f);
  }catch(e){if(token===sessionToken&&v===materialsVersion){
    if(/session expired|unauthorized/i.test(e.message))resetLocal("Session expired. Please sign in again.");
    else{message("materialsMsg",e.message);$("studentMaterials").replaceChildren(node("p","muted","Could not load materials. Refresh to try again."));}
  }}finally{if(token===sessionToken&&v===materialsVersion)loading(b,false);}
}
async function init(){
  const s=readSession();
  if(s){
    setAccountBusy(true,"passwordLogin","Restoring session…");
    try{
      const data=assertSuccess(await api("getStudent",{sessionToken:s.token}));
      if(!data.student)throw new Error("No student record returned.");
      courseSheet=String(s.courseSheet||"");courseLabel=String(s.courseLabel||"");enterPortal({...data,sessionToken:s.token});return;
    }catch(e){deleteSession();message("loginAlert","Please sign in again to access current results.","warning");}
    finally{setAccountBusy(false,"passwordLogin");}
  }
  await loadCourses();
}
$("loginForm").addEventListener("submit",e=>{e.preventDefault();handlePasswordLogin();});
$("sendOtp").addEventListener("click",handleSendOtp);$("otpForm").addEventListener("submit",e=>{e.preventDefault();handleVerifyOtp();});
$("setupForm").addEventListener("submit",e=>{e.preventDefault();handleCompletePasswordSetup();});$("cancelSetup").addEventListener("click",cancelSetup);
$("changeForm").addEventListener("submit",e=>{e.preventDefault();handleChangePassword();});
$("logout").addEventListener("click",handleLogout);$("refreshResults").addEventListener("click",refreshResults);$("refreshMaterials").addEventListener("click",loadMaterials);
init();
