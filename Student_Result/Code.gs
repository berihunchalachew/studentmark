/**
 * STUDENT RESULT PORTAL — Google Apps Script backend
 * Deploy as Web App: Execute as Me; access Anyone.
 * IMPORTANT: configure Script Properties before deployment:
 * SPREADSHEET_ID, TELEGRAM_BOT_TOKEN, DRIVE_FOLDER_ID, WEB_APP_URL
 *
 * Existing course sheets: row 1 headers; Student ID in column A;
 * password column header exactly "password". Existing SHA-256 passwords
 * are supported and upgraded to salted iterative hashes after successful login.
 */

const CFG = {
  SHARED: {
    Courses: ["CourseSheet","DisplayName","IsActive","SortOrder"],
    TelegramVerification: ["RequestID","StudentID","CourseSheet","TelegramChatID","PhotoFileID","Status","SubmittedAt","ReviewedBy","ReviewedAt","ReviewNotes","RowVersion"],
    StudentTelegramLinks: ["StudentKey","StudentID","CourseSheet","TelegramChatID","VerifiedAt","VerifiedBy","IsActive"],
    OTP: ["OTPId","StudentKey","Purpose","OTPHash","ExpiresAt","Attempts","IsUsed","CreatedAt","UsedAt"],
    Sessions: ["TokenHash","StudentKey","StudentID","CourseSheet","CreatedAt","ExpiresAt","IsRevoked"],
    AdminUsers: ["AdminID","Username","PasswordHash","Salt","Role","Status","CreatedAt","CreatedBy"],
    AdminSessions: ["TokenHash","AdminID","Role","CreatedAt","ExpiresAt","IsRevoked"],
    AuditLog: ["LogID","ActorID","ActorRole","Action","TargetID","Details","CreatedAt"],
    BotState: ["ChatID","Step","StudentID","CourseSheet","UpdatedAt"]
  },
  OTP_MINUTES: 5,
  STUDENT_SESSION_HOURS: 12,
  ADMIN_SESSION_HOURS: 8,
  OTP_MAX_ATTEMPTS: 5,
  OTP_COOLDOWN_SECONDS: 60,
  PASSWORD_ITERATIONS: 12000,
  DEFAULT_PASSWORD: "123456"
};

function doGet() {
  return out({ok:true, service:"Student Result Portal API", version:"1.0"});
}

function doPost(e) {
  try {
    const body = e && e.postData && e.postData.contents ? JSON.parse(e.postData.contents) : {};
    // Telegram webhook updates have update_id and message/callback_query.
    if (body.update_id !== undefined) {
      const expectedHook = PropertiesService.getScriptProperties().getProperty("TELEGRAM_WEBHOOK_SECRET");
      const suppliedHook = e && e.parameter ? String(e.parameter.hookSecret || "") : "";
      if (!expectedHook || suppliedHook !== expectedHook) return out({error:"Unauthorized webhook"});
      handleTelegramUpdate_(body);
      return out({ok:true});
    }
    const action = String(body.action || "");
    switch (action) {
      case "getCourses": return out(getCourses_());
      case "requestOtp": return out(requestOtp_(body));
      case "passwordLogin": return out(passwordLogin_(body));
      case "verifyOtp": return out(verifyOtp_(body));
      case "getStudent": return out(getStudent_(body));
      case "changePassword": return out(changePassword_(body));
      case "adminLogin": return out(adminLogin_(body));
      case "adminMe": return out(adminMe_(body));
      case "adminListRequests": return out(adminListRequests_(body));
      case "adminGetPhoto": return out(adminGetPhoto_(body));
      case "adminReviewRequest": return out(adminReviewRequest_(body));
      case "adminCreateUser": return out(adminCreateUser_(body));
      case "adminListUsers": return out(adminListUsers_(body));
      case "adminChangeUserStatus": return out(adminChangeUserStatus_(body));
      case "adminLogout": return out(adminLogout_(body));
      case "logout": return out(logout_(body));
      default: return out({error:"Unknown action"});
    }
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    return out({error:"Server error. Check Apps Script Executions for details."});
  }
}

/** Run once after setting SPREADSHEET_ID and DRIVE_FOLDER_ID. Creates shared tabs. */
function setupSystem() {
  const ss = spreadsheet_();
  Object.keys(CFG.SHARED).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const headers = CFG.SHARED[name];
    if (sh.getLastRow() === 0) sh.getRange(1,1,1,headers.length).setValues([headers]);
    else {
      const existing = sh.getRange(1,1,1,Math.max(sh.getLastColumn(),1)).getValues()[0].map(String);
      if (existing.filter(String).length === 0) sh.getRange(1,1,1,headers.length).setValues([headers]);
      else if (headers.some((h,i)=>existing[i] !== h)) {
        throw new Error("Header mismatch in "+name+". Expected: "+headers.join(", "));
      }
    }
    sh.setFrozenRows(1);
  });
  return "Shared sheets created/checked. Add course sheet names to Courses tab.";
}

/** Run once manually after setupSystem. Creates the first Super Admin. */
function bootstrapSuperAdmin(username, password) {
  if (!username || !password || String(password).length < 10) throw new Error("Use a username and password of at least 10 characters.");
  const sh = tab_("AdminUsers");
  if (sh.getLastRow() > 1) throw new Error("AdminUsers is not empty. Bootstrap is allowed only when no admin exists.");
  const salt = randomHex_(16);
  const id = uuid_();
  sh.appendRow([id,String(username).trim().toLowerCase(),passwordHash_(password,salt),salt,"SUPER_ADMIN","ACTIVE",new Date(),"SYSTEM"]);
  return "Super Admin created. Delete or rename this setup function after use.";
}

function spreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");
  if (!id) throw new Error("Missing Script Property SPREADSHEET_ID");
  return SpreadsheetApp.openById(id);
}
function tab_(name) {
  const sh = spreadsheet_().getSheetByName(name);
  if (!sh) throw new Error("Missing sheet: "+name+"; run setupSystem()");
  return sh;
}
function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function uuid_(){ return Utilities.getUuid(); }
function now_(){ return new Date(); }
function randomHex_(bytes) {
  const a = [];
  for (let i=0;i<bytes;i++) a.push(Math.floor(Math.random()*256).toString(16).padStart(2,"0"));
  return a.join("");
}
function sha256_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(s),Utilities.Charset.UTF_8)
    .map(b=>(b&255).toString(16).padStart(2,"0")).join("");
}
function passwordHash_(password,salt) {
  let v = sha256_(salt+"|"+password);
  for (let i=1;i<CFG.PASSWORD_ITERATIONS;i++) v = sha256_(salt+"|"+v);
  return v;
}
function legacyHash_(password){ return sha256_(password); }
function studentKey_(sheet,id){ return String(sheet)+"::"+String(id).trim(); }
function headers_(sh){ return sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0].map(v=>String(v).trim()); }
function rows_(sh){
  if (sh.getLastRow()<2) return [];
  return sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues();
}
function index_(headers,name){ return headers.findIndex(h=>String(h).trim().toLowerCase()===name.toLowerCase()); }
function findRowBy_(sh, col, value) {
  if (sh.getLastRow()<2) return -1;
  const vals=sh.getRange(2,col,sh.getLastRow()-1,1).getDisplayValues();
  const target=String(value).trim().toLowerCase();
  for(let i=0;i<vals.length;i++) if(String(vals[i][0]).trim().toLowerCase()===target) return i+2;
  return -1;
}
function activeCourse_(name) {
  const sh=tab_("Courses"), h=headers_(sh), r=rows_(sh);
  const ci=index_(h,"CourseSheet"), ai=index_(h,"IsActive");
  for(const row of r) if(String(row[ci])===String(name) && String(row[ai]).toUpperCase()==="TRUE") return true;
  return false;
}
function getCourses_(){
  const sh=tab_("Courses"),h=headers_(sh),r=rows_(sh);
  const si=index_(h,"CourseSheet"),di=index_(h,"DisplayName"),ai=index_(h,"IsActive"),oi=index_(h,"SortOrder");
  return {courses:r.filter(x=>String(x[ai]).toUpperCase()==="TRUE")
    .sort((a,b)=>(Number(a[oi])||0)-(Number(b[oi])||0))
    .map(x=>({sheet:String(x[si]),name:String(x[di]||x[si])}))};
}
function studentRecord_(sheet,id) {
  if(!activeCourse_(sheet)) return null;
  const sh=spreadsheet_().getSheetByName(sheet);
  if(!sh || sh.getLastRow()<2 || sh.getLastColumn()<1) return null;
  const h=headers_(sh);
  const idCol=0; // Student ID is always column A.
  if(String(h[idCol]).trim().toLowerCase()!=="student id") throw new Error("Column A header must be Student ID in "+sheet);
  const row=findRowBy_(sh,1,id);
  if(row<2) return null;
  const vals=sh.getRange(row,1,1,h.length).getValues()[0];
  const pass=index_(h,"password");
  if(pass<0) throw new Error("Missing password column in "+sheet);
  return {sh,row,headers:h,values:vals,passwordIndex:pass};
}
function publicStudent_(rec) {
  const profile={}, assessments=[];
  rec.headers.forEach((head,i)=>{
    if(i===rec.passwordIndex || !head) return;
    const value=rec.values[i];
    const item={label:head,value:value instanceof Date?value.toISOString():value};
    if(i<=4) profile[head]=item.value;
    else assessments.push(item);
  });
  return {profile,assessments};
}
function linkFor_(key) {
  const sh=tab_("StudentTelegramLinks"),h=headers_(sh),r=rows_(sh);
  const ki=index_(h,"StudentKey"),ai=index_(h,"IsActive");
  for(const x of r) if(String(x[ki])===key && String(x[ai]).toUpperCase()==="TRUE") return x;
  return null;
}
function requestOtp_(p) {
  const id=String(p.studentId||"").trim(), sheet=String(p.courseSheet||"");
  if(!id||!sheet) return {error:"Enter Student ID and course."};
  const rec=studentRecord_(sheet,id);
  if(!rec) return {error:"Student ID or course is not valid."};
  const key=studentKey_(sheet,id), link=linkFor_(key);
  if(!link) return {error:"Telegram is not verified for this student. Contact the department/admin."};
  const otpSh=tab_("OTP"), oh=headers_(otpSh), all=rows_(otpSh);
  const k=index_(oh,"StudentKey"),t=index_(oh,"CreatedAt"),purpose=index_(oh,"Purpose");
  const cutoff=Date.now()-CFG.OTP_COOLDOWN_SECONDS*1000;
  for(let i=all.length-1;i>=0;i--) if(String(all[i][k])===key && String(all[i][purpose])==="LOGIN" && new Date(all[i][t]).getTime()>cutoff) return {error:"Please wait one minute before requesting another OTP."};
  const code=String(Math.floor(100000+Math.random()*900000));
  const salt=randomHex_(16);
  otpSh.appendRow([uuid_(),key,"LOGIN",sha256_(salt+"|"+code),new Date(Date.now()+CFG.OTP_MINUTES*60000),0,false,now_(),""]);
  // Salt is embedded as prefix in OTPHash for verification.
  const last=otpSh.getLastRow(); otpSh.getRange(last,index_(oh,"OTPHash")+1).setValue(salt+":"+sha256_(salt+"|"+code));
  const chat=String(link[index_(headers_(tab_("StudentTelegramLinks")),"TelegramChatID")]);
  sendTelegram_(chat,"Your Student Result Portal verification code is: "+code+"\nIt expires in 5 minutes. Do not share it.");
  return {success:true,message:"OTP sent to your verified Telegram account."};
}

function passwordLogin_(p) {
  const id=String(p.studentId||"").trim(),sheet=String(p.courseSheet||""),pw=String(p.password||"");
  if(!id||!sheet||!pw)return {error:"Enter course, Student ID, and password."};
  const rec=studentRecord_(sheet,id);if(!rec)return {error:"Invalid Student ID, course, or password."};
  const stored=String(rec.values[rec.passwordIndex]||"");let valid=false;
  if(stored.indexOf("V2$")===0){const parts=stored.split("$");valid=parts.length===3&&passwordHash_(pw,parts[1])===parts[2];}
  else valid=legacyHash_(pw)===stored;
  if(!valid)return {error:"Invalid Student ID, course, or password."};
  // Upgrade legacy hashes after successful authentication.
  if(stored.indexOf("V2$")!==0){const salt=randomHex_(16);rec.sh.getRange(rec.row,rec.passwordIndex+1).setValue("V2$"+salt+"$"+passwordHash_(pw,salt));}
  const token=randomHex_(32),ss=tab_("Sessions");
  ss.appendRow([sha256_(token),studentKey_(sheet,id),id,sheet,now_(),new Date(Date.now()+CFG.STUDENT_SESSION_HOURS*3600000),false]);
  return {success:true,sessionToken:token,firstLogin:false,student:publicStudent_(rec)};
}

function verifyOtp_(p) {
  const id=String(p.studentId||"").trim(),sheet=String(p.courseSheet||""),code=String(p.otp||"").trim();
  if(!id||!sheet||!/^\d{6}$/.test(code)) return {error:"Invalid details or OTP format."};
  const key=studentKey_(sheet,id),sh=tab_("OTP"),h=headers_(sh),r=rows_(sh);
  const ki=index_(h,"StudentKey"),pi=index_(h,"Purpose"),ui=index_(h,"IsUsed"),ei=index_(h,"ExpiresAt"),ai=index_(h,"Attempts"),hi=index_(h,"OTPHash");
  let rowNum=-1,record=null;
  for(let i=r.length-1;i>=0;i--) if(String(r[i][ki])===key&&String(r[i][pi])==="LOGIN"&&String(r[i][ui]).toUpperCase()!=="TRUE"){rowNum=i+2;record=r[i];break;}
  if(!record) return {error:"OTP not found or already used. Request a new OTP."};
  if(new Date(record[ei]).getTime()<Date.now()) return {error:"OTP expired. Request a new one."};
  if(Number(record[ai])>=CFG.OTP_MAX_ATTEMPTS) return {error:"Too many attempts. Request a new OTP."};
  const stored=String(record[hi]).split(":"),salt=stored[0],expected=stored[1];
  if(sha256_(salt+"|"+code)!==expected){
    sh.getRange(rowNum,ai+1).setValue(Number(record[ai])+1);
    return {error:"Incorrect OTP."};
  }
  sh.getRange(rowNum,ui+1).setValue(true);
  sh.getRange(rowNum,index_(h,"UsedAt")+1).setValue(now_());
  const rec=studentRecord_(sheet,id);
  const isDefault=String(rec.values[rec.passwordIndex])===legacyHash_(CFG.DEFAULT_PASSWORD);
  const token=randomHex_(32),tokenHash=sha256_(token),ss=tab_("Sessions");
  ss.appendRow([tokenHash,key,id,sheet,now_(),new Date(Date.now()+CFG.STUDENT_SESSION_HOURS*3600000),false]);
  return {success:true,sessionToken:token,firstLogin:isDefault,student:publicStudent_(rec)};
}
function validateStudent_(token) {
  if(!token) return null;
  const sh=tab_("Sessions"),h=headers_(sh),r=rows_(sh),th=index_(h,"TokenHash");
  const hash=sha256_(token);
  for(let i=r.length-1;i>=0;i--){
    const x=r[i];
    if(String(x[th])===hash && String(x[index_(h,"IsRevoked")]).toUpperCase()!=="TRUE" && new Date(x[index_(h,"ExpiresAt")]).getTime()>Date.now())
      return {key:String(x[index_(h,"StudentKey")]),id:String(x[index_(h,"StudentID")]),sheet:String(x[index_(h,"CourseSheet")]),row:i+2,sh,h};
  }
  return null;
}
function getStudent_(p) {
  const s=validateStudent_(p.sessionToken);
  if(!s) return {error:"Session expired. Please log in again."};
  const rec=studentRecord_(s.sheet,s.id);
  if(!rec) return {error:"Student record not found."};
  return {success:true,student:publicStudent_(rec)};
}
function changePassword_(p) {
  const s=validateStudent_(p.sessionToken);
  if(!s) return {error:"Session expired. Please log in again."};
  const pw=String(p.newPassword||"");
  if(pw.length<8) return {error:"Password must be at least 8 characters."};
  const rec=studentRecord_(s.sheet,s.id);
  const salt=randomHex_(16);
  rec.sh.getRange(rec.row,rec.passwordIndex+1).setValue("V2$"+salt+"$"+passwordHash_(pw,salt));
  return {success:true,message:"Password changed successfully."};
}

/* ADMIN AUTH */
function adminLogin_(p) {
  const username=String(p.username||"").trim().toLowerCase(),pw=String(p.password||"");
  const sh=tab_("AdminUsers"),h=headers_(sh),r=rows_(sh);
  const ui=index_(h,"Username"),si=index_(h,"Salt"),hi=index_(h,"PasswordHash"),sti=index_(h,"Status");
  for(let i=0;i<r.length;i++){
    const x=r[i];
    if(String(x[ui]).toLowerCase()!==username) continue;
    if(String(x[sti])!=="ACTIVE") return {error:"Account is disabled."};
    if(passwordHash_(pw,String(x[si]))!==String(x[hi])) return {error:"Invalid username or password."};
    const token=randomHex_(32),salted=sha256_(token),role=String(x[index_(h,"Role")]),adminId=String(x[index_(h,"AdminID")]);
    tab_("AdminSessions").appendRow([salted,adminId,role,now_(),new Date(Date.now()+CFG.ADMIN_SESSION_HOURS*3600000),false]);
    audit_(adminId,role,"ADMIN_LOGIN",adminId,"");
    return {success:true,token,role,username};
  }
  return {error:"Invalid username or password."};
}
function validateAdmin_(token,minimum) {
  if(!token) return null;
  const sh=tab_("AdminSessions"),h=headers_(sh),r=rows_(sh),hash=sha256_(token);
  for(let i=r.length-1;i>=0;i--){
    const x=r[i];
    if(String(x[index_(h,"TokenHash")])===hash && String(x[index_(h,"IsRevoked")]).toUpperCase()!=="TRUE" && new Date(x[index_(h,"ExpiresAt")]).getTime()>Date.now()){
      const role=String(x[index_(h,"Role")]);
      if(minimum==="SUPER_ADMIN"&&role!=="SUPER_ADMIN") return null;
      return {id:String(x[index_(h,"AdminID")]),role,row:i+2,sh,h};
    }
  }
  return null;
}
function adminMe_(p){const a=validateAdmin_(p.adminToken);return a?{success:true,adminId:a.id,role:a.role}:{error:"Admin session expired."};}
function adminListRequests_(p) {
  const a=validateAdmin_(p.adminToken);if(!a)return {error:"Unauthorized."};
  const sh=tab_("TelegramVerification"),h=headers_(sh),r=rows_(sh);
  const outRows=r.map((x,i)=>({row:i+2,requestId:String(x[index_(h,"RequestID")]),studentId:String(x[index_(h,"StudentID")]),courseSheet:String(x[index_(h,"CourseSheet")]),status:String(x[index_(h,"Status")]),submittedAt:String(x[index_(h,"SubmittedAt")]),reviewNotes:String(x[index_(h,"ReviewNotes")]),rowVersion:Number(x[index_(h,"RowVersion")])}))
    .filter(x=>x.status==="PENDING"||x.status==="REJECTED").reverse();
  return {success:true,requests:outRows};
}
function adminGetPhoto_(p) {
  const a=validateAdmin_(p.adminToken);if(!a)return {error:"Unauthorized."};
  const sh=tab_("TelegramVerification"),h=headers_(sh),r=rows_(sh);
  const idx=r.findIndex(x=>String(x[index_(h,"RequestID")])===String(p.requestId));
  if(idx<0)return {error:"Request not found."};
  const fileId=String(r[idx][index_(h,"PhotoFileID")]);
  const file=DriveApp.getFileById(fileId),blob=file.getBlob();
  return {success:true,mimeType:blob.getContentType(),base64:Utilities.base64Encode(blob.getBytes())};
}
function adminReviewRequest_(p) {
  const a=validateAdmin_(p.adminToken);if(!a)return {error:"Unauthorized."};
  const decision=String(p.decision||"").toUpperCase();
  if(!["APPROVE","REJECT"].includes(decision))return {error:"Invalid decision."};
  const lock=LockService.getScriptLock();lock.waitLock(20000);
  try {
    const sh=tab_("TelegramVerification"),h=headers_(sh),r=rows_(sh);
    const i=r.findIndex(x=>String(x[index_(h,"RequestID")])===String(p.requestId));
    if(i<0)return {error:"Request not found."};
    const row=i+2,x=r[i],statusCol=index_(h,"Status"),versionCol=index_(h,"RowVersion");
    if(String(x[statusCol])!=="PENDING")return {error:"This request has already been reviewed. Refresh the list."};
    if(Number(x[versionCol])!==Number(p.rowVersion))return {error:"Record changed. Refresh and review again."};
    const id=String(x[index_(h,"StudentID")]),course=String(x[index_(h,"CourseSheet")]),chat=String(x[index_(h,"TelegramChatID")]);
    if(decision==="APPROVE"){
      if(!studentRecord_(course,id))return {error:"Student record does not exist in the selected course."};
      const linkSh=tab_("StudentTelegramLinks"),lh=headers_(linkSh),key=studentKey_(course,id);
      const all=rows_(linkSh),keyCol=index_(lh,"StudentKey"),activeCol=index_(lh,"IsActive");
      for(let j=0;j<all.length;j++)if(String(all[j][keyCol])===key&&String(all[j][activeCol]).toUpperCase()==="TRUE")return {error:"Student already has an active Telegram link."};
      linkSh.appendRow([key,id,course,chat,now_(),a.id,true]);
    }
    sh.getRange(row,statusCol+1).setValue(decision==="APPROVE"?"APPROVED":"REJECTED");
    sh.getRange(row,index_(h,"ReviewedBy")+1).setValue(a.id);
    sh.getRange(row,index_(h,"ReviewedAt")+1).setValue(now_());
    sh.getRange(row,index_(h,"ReviewNotes")+1).setValue(String(p.notes||""));
    sh.getRange(row,versionCol+1).setValue(Number(x[versionCol])+1);
    audit_(a.id,a.role,"TELEGRAM_"+decision,String(p.requestId),String(p.notes||""));
    sendTelegram_(chat,decision==="APPROVE"?"Your Telegram account has been verified. You can now request a portal OTP.":"Your Telegram verification was not approved. Please contact the department/admin.");
    return {success:true};
  } finally {lock.releaseLock();}
}
function adminCreateUser_(p) {
  const a=validateAdmin_(p.adminToken,"SUPER_ADMIN");if(!a)return {error:"Only Super Admin can create admins."};
  const username=String(p.username||"").trim().toLowerCase(),pw=String(p.password||""),role=String(p.role||"ADMIN");
  if(!/^[a-z0-9._-]{3,30}$/.test(username)||pw.length<10||!["ADMIN","SUPER_ADMIN"].includes(role))return {error:"Invalid username, password, or role."};
  const sh=tab_("AdminUsers"),h=headers_(sh),r=rows_(sh);
  if(r.some(x=>String(x[index_(h,"Username")]).toLowerCase()===username))return {error:"Username already exists."};
  const salt=randomHex_(16),id=uuid_();
  sh.appendRow([id,username,passwordHash_(pw,salt),salt,role,"ACTIVE",now_(),a.id]);
  audit_(a.id,a.role,"ADMIN_CREATED",id,username+" ("+role+")");
  return {success:true};
}
function adminListUsers_(p) {
  const a=validateAdmin_(p.adminToken,"SUPER_ADMIN");if(!a)return {error:"Only Super Admin can list admins."};
  const sh=tab_("AdminUsers"),h=headers_(sh),r=rows_(sh);
  return {success:true,users:r.map(x=>({adminId:String(x[index_(h,"AdminID")]),username:String(x[index_(h,"Username")]),role:String(x[index_(h,"Role")]),status:String(x[index_(h,"Status")])}))};
}
function adminChangeUserStatus_(p) {
  const a=validateAdmin_(p.adminToken,"SUPER_ADMIN");if(!a)return {error:"Only Super Admin can change admin status."};
  const sh=tab_("AdminUsers"),h=headers_(sh),r=rows_(sh),i=r.findIndex(x=>String(x[index_(h,"AdminID")])===String(p.adminId));
  if(i<0)return {error:"Admin not found."};
  if(String(p.adminId)===a.id)return {error:"You cannot disable your own account."};
  const status=String(p.status||"").toUpperCase();if(!["ACTIVE","DISABLED"].includes(status))return {error:"Invalid status."};
  sh.getRange(i+2,index_(h,"Status")+1).setValue(status);audit_(a.id,a.role,"ADMIN_STATUS_CHANGED",String(p.adminId),status);
  return {success:true};
}
function adminLogout_(p) {
  const a=validateAdmin_(p.adminToken);if(!a)return {success:true};
  a.sh.getRange(a.row,index_(a.h,"IsRevoked")+1).setValue(true);return {success:true};
}
function logout_(p) {
  const s=validateStudent_(p.sessionToken);if(!s)return {success:true};
  s.sh.getRange(s.row,index_(s.h,"IsRevoked")+1).setValue(true);return {success:true};
}
function audit_(id,role,action,target,details){tab_("AuditLog").appendRow([uuid_(),id,role,action,target,details,now_()]);}

/* TELEGRAM BOT: /start -> student ID -> exact CourseSheet -> ID-card photo */
function handleTelegramUpdate_(u) {
  const msg=u.message;if(!msg||!msg.chat||!msg.from)return;
  const chat=String(msg.chat.id),text=String(msg.text||"").trim();
  if(text==="/start"){
    setBotState_(chat,"STUDENT_ID","","");
    sendTelegram_(chat,"Welcome to Student Result Portal verification.\nPlease send your Student ID.");
    return;
  }
  const state=getBotState_(chat);
  if(!state){sendTelegram_(chat,"Send /start to begin Telegram verification.");return;}
  if(state.step==="STUDENT_ID"){
    if(!text||text.length>40){sendTelegram_(chat,"Please send a valid Student ID.");return;}
    setBotState_(chat,"COURSE",text,"");
    const courses=getCourses_().courses.map(c=>c.sheet).join("\n");
    sendTelegram_(chat,"Now send the exact CourseSheet name from this list:\n"+courses);
    return;
  }
  if(state.step==="COURSE"){
    if(!activeCourse_(text)){sendTelegram_(chat,"Course sheet not recognized. Send the exact sheet name from the list.");return;}
    if(!studentRecord_(text,state.studentId)){sendTelegram_(chat,"Student ID was not found in that course. Send /start and try again.");clearBotState_(chat);return;}
    setBotState_(chat,"PHOTO",state.studentId,text);
    sendTelegram_(chat,"Please upload a clear photo of your university ID card. It will be reviewed by an administrator.");
    return;
  }
  if(state.step==="PHOTO"){
    const photos=msg.photo||[];
    if(!photos.length){sendTelegram_(chat,"Please send the ID-card image as a photo, not as text or a document.");return;}
    const fileId=photos[photos.length-1].file_id;
    const saved=saveTelegramPhoto_(fileId);
    const lock=LockService.getScriptLock();lock.waitLock(20000);
    try {
      const sh=tab_("TelegramVerification"),h=headers_(sh),r=rows_(sh);
      const duplicate=r.some(x=>String(x[index_(h,"StudentID")])===state.studentId&&String(x[index_(h,"CourseSheet")])===state.courseSheet&&String(x[index_(h,"Status")])==="PENDING");
      if(duplicate){sendTelegram_(chat,"A verification request is already pending for this student. Please wait for admin review.");clearBotState_(chat);return;}
      sh.appendRow([uuid_(),state.studentId,state.courseSheet,chat,saved,"PENDING",now_(),"","","",1]);
    } finally {lock.releaseLock();}
    sendTelegram_(chat,"Your request has been submitted and is Pending admin review. You will receive a Telegram message after review.");
    clearBotState_(chat);
  }
}
function setBotState_(chat,step,id,course) {
  const sh=tab_("BotState"),h=headers_(sh),r=rows_(sh),i=r.findIndex(x=>String(x[index_(h,"ChatID")])===chat);
  const vals=[chat,step,id,course,now_()];
  if(i<0)sh.appendRow(vals);else sh.getRange(i+2,1,1,5).setValues([vals]);
}
function getBotState_(chat) {
  const sh=tab_("BotState"),h=headers_(sh),r=rows_(sh);
  for(let i=r.length-1;i>=0;i--)if(String(r[i][index_(h,"ChatID")])===chat)return {step:String(r[i][index_(h,"Step")]),studentId:String(r[i][index_(h,"StudentID")]),courseSheet:String(r[i][index_(h,"CourseSheet")])};
  return null;
}
function clearBotState_(chat){const sh=tab_("BotState"),h=headers_(sh),r=rows_(sh),i=r.findIndex(x=>String(x[index_(h,"ChatID")])===chat);if(i>=0)sh.deleteRow(i+2);}
function saveTelegramPhoto_(telegramFileId) {
  const token=PropertiesService.getScriptProperties().getProperty("TELEGRAM_BOT_TOKEN");
  const folderId=PropertiesService.getScriptProperties().getProperty("DRIVE_FOLDER_ID");
  if(!token||!folderId)throw new Error("Missing Telegram token or Drive folder ID.");
  const info=UrlFetchApp.fetch("https://api.telegram.org/bot"+token+"/getFile?file_id="+encodeURIComponent(telegramFileId));
  const data=JSON.parse(info.getContentText());if(!data.ok)throw new Error("Telegram getFile failed.");
  const fileUrl="https://api.telegram.org/file/bot"+token+"/"+data.result.file_path;
  const blob=UrlFetchApp.fetch(fileUrl).getBlob().setName("ID_"+uuid_()+".jpg");
  return DriveApp.getFolderById(folderId).createFile(blob).getId();
}
function sendTelegram_(chat,text) {
  const token=PropertiesService.getScriptProperties().getProperty("TELEGRAM_BOT_TOKEN");
  if(!token)throw new Error("Missing TELEGRAM_BOT_TOKEN");
  const response=UrlFetchApp.fetch("https://api.telegram.org/bot"+token+"/sendMessage",{
    method:"post",contentType:"application/json",payload:JSON.stringify({chat_id:chat,text}),
    muteHttpExceptions:true
  });
  if(response.getResponseCode()>=400)console.error(response.getContentText());
}

/** Run manually after deployment and setting WEB_APP_URL to the deployed /exec URL. */
function setTelegramWebhook() {
  const p=PropertiesService.getScriptProperties(),token=p.getProperty("TELEGRAM_BOT_TOKEN"),baseUrl=p.getProperty("WEB_APP_URL"),secret=p.getProperty("TELEGRAM_WEBHOOK_SECRET");
  if(!token||!baseUrl||!secret)throw new Error("Set TELEGRAM_BOT_TOKEN, WEB_APP_URL, and TELEGRAM_WEBHOOK_SECRET in Script Properties.");
  const url=baseUrl+(baseUrl.indexOf("?")>=0?"&":"?")+"hookSecret="+encodeURIComponent(secret);
  const r=UrlFetchApp.fetch("https://api.telegram.org/bot"+token+"/setWebhook",{method:"post",payload:{url},muteHttpExceptions:true});
  Logger.log(r.getContentText());
}
