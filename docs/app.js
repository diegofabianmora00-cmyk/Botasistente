const DEFAULTS = {
  timezone: "America/Santo_Domingo",
  reminder_windows: "24h,3h",
  quiet_hours: "",
  notify_new_tasks: true,
  notify_due_changes: true,
  ignore_courses: [],
  ignore_keywords: [],
  course_mappings: { "ING-003": "ingles7-9" },
  state_keep_days: 45
};

const $ = (id) => document.getElementById(id);
const TOKEN_KEY = "botasistente_gh_token";
const REPO = detectRepo();
let detectedCourses = [];
let saveTimer = null;
let saving = false;

function detectRepo() {
  const host = location.hostname;
  const parts = location.pathname.split("/").filter(Boolean);
  if (host.endsWith(".github.io")) {
    const owner = host.replace(".github.io", "");
    const repo = parts[0] || `${owner}.github.io`;
    return { owner, repo };
  }
  return { owner: "", repo: "" };
}

function setStatus(id, msg, kind = "info") {
  const el = $(id); if (!el) return;
  el.textContent = msg || "";
  el.style.color = kind === "error" ? "#ff9b9b" : kind === "ok" ? "#7ee2b8" : "#a8b3c7";
}

function hasToken() { return !!localStorage.getItem(TOKEN_KEY); }
function ghHeaders() {
  return { "Accept": "application/vnd.github+json", "Authorization": `Bearer ${localStorage.getItem(TOKEN_KEY)}`, "X-GitHub-Api-Version": "2022-11-28" };
}
async function ghFetch(path, opts = {}) {
  const res = await fetch(`https://api.github.com${path}`, { ...opts, headers: { ...(opts.headers || {}), ...ghHeaders() } });
  const text = await res.text(); let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) { const err = new Error(data?.message || `HTTP ${res.status}`); err.status = res.status; throw err; }
  return data;
}

function updateGhUI() {
  const connected = hasToken();
  $("connectBox").classList.toggle("hidden", connected);
  $("disconnectBox").classList.toggle("hidden", !connected);
  $("connectedBox").classList.toggle("hidden", !connected);
  $("connBadge").textContent = connected ? "Conectado" : "Sin conectar";
  $("connBadge").classList.toggle("ok", connected);
  const url = (REPO.owner && REPO.repo)
    ? `https://github.com/settings/tokens/new?scopes=repo,workflow&description=BotAsistente+${encodeURIComponent(REPO.repo)}`
    : "https://github.com/settings/tokens/new?scopes=repo,workflow&description=BotAsistente";
  $("btnCreateToken").href = url;
}

function getMappingsFromDOM() {
  const mappings = {};
  document.querySelectorAll("#mappingsBody tr").forEach(tr => {
    const k = tr.querySelector(".map-code")?.value?.trim();
    const v = tr.querySelector(".map-name")?.value?.trim();
    if (k && v) mappings[k] = v;
  });
  return mappings;
}
function allCourseOptions() {
  const set = new Set([...detectedCourses, ...Object.keys(getMappingsFromDOM())].filter(Boolean));
  return Array.from(set).sort((a,b)=>a.localeCompare(b,'es'));
}
function renderCourseSelect(selected = "") {
  const select = document.createElement("select");
  select.className = "map-code";
  const add = (v,l)=>{ const o=document.createElement("option"); o.value=v; o.textContent=l; select.appendChild(o); };
  add("", "Selecciona materia...");
  const opts = allCourseOptions();
  opts.forEach(c => add(c,c));
  if (selected && !opts.includes(selected)) add(selected, `${selected}`);
  select.value = selected || "";
  select.addEventListener("change", () => { renderIgnoreCourses(); queueAutoSave(); refreshPreview(); });
  return select;
}
function addMappingRow(code="", name="") {
  const tr = document.createElement("tr");
  const td1=document.createElement("td"), td2=document.createElement("td"), td3=document.createElement("td");
  const sel = renderCourseSelect(code);
  const inp = document.createElement("input"); inp.type="text"; inp.className="map-name"; inp.placeholder="Apodo, ej: Inglés"; inp.value=name;
  inp.addEventListener("input", ()=>{ queueAutoSave(); refreshPreview(); });
  const del = document.createElement("button"); del.className="icon-btn"; del.textContent="✕";
  del.onclick = ()=>{ tr.remove(); renderIgnoreCourses(); queueAutoSave(); refreshPreview(); };
  td1.appendChild(sel); td2.appendChild(inp); td3.appendChild(del); tr.append(td1,td2,td3);
  $("mappingsBody").appendChild(tr);
}
function setMappings(obj) {
  $("mappingsBody").innerHTML = "";
  const entries = obj && typeof obj === "object" ? Object.entries(obj) : [];
  if (!entries.length) addMappingRow("","");
  else entries.forEach(([k,v])=>addMappingRow(k,v));
  renderIgnoreCourses();
}

function getReminderWindows() {
  const vals = Array.from(document.querySelectorAll('#reminderChecks input:checked')).map(i=>i.value);
  return vals.length ? vals.join(",") : DEFAULTS.reminder_windows;
}
function setReminderWindows(val) {
  const set = new Set((Array.isArray(val)?val:String(val||"").split(",")).map(s=>s.trim().toLowerCase()).filter(Boolean));
  document.querySelectorAll('#reminderChecks input').forEach(i=>i.checked=set.has(i.value));
  if (![...document.querySelectorAll('#reminderChecks input')].some(i=>i.checked)) {
    document.querySelector('#reminderChecks input[value="24h"]').checked=true;
    document.querySelector('#reminderChecks input[value="3h"]').checked=true;
  }
}
function getQuietHours(){ return $("quietEnabled").checked ? `${$("quietStart").value||"23:00"}-${$("quietEnd").value||"07:00"}` : ""; }
function setQuietHours(val){ const m=String(val||"").match(/^(\d{2}:\d{2})-(\d{2}:\d{2})$/); $("quietEnabled").checked=!!m; if(m){$("quietStart").value=m[1];$("quietEnd").value=m[2];} }

function getIgnoreKeywords(){
  const vals=[...document.querySelectorAll('#ignoreKeywordChecks input:checked')].map(i=>i.value);
  document.querySelectorAll('#customIgnoreList .chip').forEach(c=>vals.push(c.dataset.value));
  return [...new Set(vals.filter(Boolean))];
}
function renderCustomIgnoreKeywords(words){
  const wrap=$("customIgnoreList"); wrap.innerHTML="";
  words.forEach(w=>{ const c=document.createElement("span"); c.className="chip"; c.dataset.value=w; c.innerHTML=`<span></span>`; c.querySelector("span").textContent=w; const b=document.createElement("button"); b.type="button"; b.textContent="✕"; b.onclick=()=>{c.remove(); queueAutoSave(); refreshPreview();}; c.appendChild(b); wrap.appendChild(c); });
}
function setIgnoreKeywords(arr){
  const set=new Set((arr||[]).map(s=>String(s).toLowerCase().trim()).filter(Boolean));
  document.querySelectorAll('#ignoreKeywordChecks input').forEach(i=>{ const on=set.has(i.value.toLowerCase()); i.checked=on; if(on) set.delete(i.value.toLowerCase()); });
  renderCustomIgnoreKeywords([...set]);
}
function getIgnoreCourses(){ return [...document.querySelectorAll('#ignoreCoursesChecks input:checked')].map(i=>i.value); }
function renderIgnoreCourses(){
  const prev=new Set(getIgnoreCourses()); const courses=allCourseOptions(); const box=$("ignoreCoursesChecks"); box.innerHTML="";
  if(!courses.length){ box.innerHTML='<span class="muted small">Las materias aparecerán aquí cuando se detecten.</span>'; return; }
  courses.forEach(c=>{ const l=document.createElement("label"); const cb=document.createElement("input"); cb.type="checkbox"; cb.value=c; cb.checked=prev.has(c); cb.addEventListener("change",()=>{queueAutoSave(); refreshPreview();}); const sp=document.createElement("span"); sp.textContent=c; l.append(cb,sp); box.appendChild(l); });
}
function setIgnoreCourses(arr){ renderIgnoreCourses(); const set=new Set(arr||[]); document.querySelectorAll('#ignoreCoursesChecks input').forEach(i=>i.checked=set.has(i.value)); }

function formToConfig(){
  return {
    timezone: $("timezone").value || DEFAULTS.timezone,
    reminder_windows: getReminderWindows(),
    quiet_hours: getQuietHours(),
    notify_new_tasks: $("notifyNew").checked,
    notify_due_changes: $("notifyDueChanges").checked,
    ignore_courses: getIgnoreCourses(),
    ignore_keywords: getIgnoreKeywords(),
    course_mappings: getMappingsFromDOM(),
    state_keep_days: Math.max(1, parseInt($("stateKeepDays").value||"45",10))
  };
}
function applyConfig(cfg){
  const c={...DEFAULTS,...(cfg||{})};
  $("timezone").value=c.timezone||DEFAULTS.timezone;
  setReminderWindows(c.reminder_windows);
  setQuietHours(c.quiet_hours||"");
  $("notifyNew").checked=!!c.notify_new_tasks;
  $("notifyDueChanges").checked=!!c.notify_due_changes;
  $("stateKeepDays").value=c.state_keep_days||45;
  setMappings(c.course_mappings||{});
  setIgnoreKeywords(c.ignore_keywords||[]);
  setIgnoreCourses(c.ignore_courses||[]);
  refreshPreview();
}
function refreshPreview(){ $("jsonPreview").value = JSON.stringify(formToConfig(), null, 2); }

async function loadDetectedCourses(){
  if(!REPO.owner) return;
  try{
    const r=await fetch(`https://raw.githubusercontent.com/${REPO.owner}/${REPO.repo}/main/docs/courses.json?ts=${Date.now()}`,{cache:"no-store"});
    if(r.ok){ const data=await r.json(); if(Array.isArray(data)) detectedCourses=data.map(String).filter(Boolean); }
  }catch{}
  setStatus("coursesStatus", detectedCourses.length ? `${detectedCourses.length} materias detectadas.` : "Aún no hay materias detectadas. Pulsa “Probar ahora” después de guardar tus datos.", detectedCourses.length?"ok":"info");
  setMappings(getMappingsFromDOM()); setIgnoreCourses(getIgnoreCourses());
}
async function loadConfigFromRepo(){
  if(!REPO.owner){ applyConfig(DEFAULTS); return; }
  try{ const r=await fetch(`https://raw.githubusercontent.com/${REPO.owner}/${REPO.repo}/main/docs/config.json?ts=${Date.now()}`,{cache:"no-store"}); if(r.ok){ applyConfig(await r.json()); return; } }catch{}
  try{ const r=await fetch("config.json",{cache:"no-store"}); if(r.ok){ applyConfig(await r.json()); return; } }catch{}
  applyConfig(DEFAULTS);
}

function toBase64Utf8(str){ return btoa(unescape(encodeURIComponent(str))); }
async function getFileSha(path){ try{ const d=await ghFetch(`/repos/${REPO.owner}/${REPO.repo}/contents/${path}?ref=main`); return d.sha; }catch(e){ if(e.status===404) return null; throw e; } }
async function saveFileToRepo(path, content, message){
  const sha = await getFileSha(path);
  const body = { message, content: toBase64Utf8(content), branch:"main" }; if(sha) body.sha=sha;
  const safePath = path.split("/").map(encodeURIComponent).join("/");
  return ghFetch(`/repos/${REPO.owner}/${REPO.repo}/contents/${safePath}`, { method:"PUT", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)});
}

async function upsertSecret(name, value){
  if(!window.sodium) throw new Error("No se pudo cargar el cifrado. Recarga la página.");
  await sodium.ready;
  const keyData = await ghFetch(`/repos/${REPO.owner}/${REPO.repo}/actions/secrets/public-key`);
  const binKey = sodium.from_base64(keyData.key, sodium.base64_variants.ORIGINAL);
  const enc = sodium.crypto_box_seal(sodium.from_string(value), binKey);
  const encrypted_value = sodium.to_base64(enc, sodium.base64_variants.ORIGINAL);
  await ghFetch(`/repos/${REPO.owner}/${REPO.repo}/actions/secrets/${name}`, { method:"PUT", headers:{"Content-Type":"application/json"}, body:JSON.stringify({encrypted_value, key_id:keyData.key_id}) });
}

async function ensureReady(){
  if(!REPO.owner) throw new Error("Abre esta página desde tu enlace de GitHub Pages.");
  if(!hasToken()) throw new Error("Conecta tu llave de GitHub primero.");
}

async function ensurePagesAndActions(){
  try{ await ghFetch(`/repos/${REPO.owner}/${REPO.repo}/actions/workflows/check_deadlines.yml/enable`,{method:"PUT"}); }catch{}
  try{
    await ghFetch(`/repos/${REPO.owner}/${REPO.repo}/pages`,{method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({source:{branch:"main",path:"/docs"}})});
  }catch(e){
    try{ await ghFetch(`/repos/${REPO.owner}/${REPO.repo}/pages`,{method:"PUT", headers:{"Content-Type":"application/json"}, body:JSON.stringify({source:{branch:"main",path:"/docs"}})}); }catch{}
  }
}

async function connectGitHub(){
  const token=$("ghToken").value.trim();
  if(!token) return setStatus("ghStatus","Pega tu llave de GitHub.","error");
  if(!REPO.owner) return setStatus("ghStatus","Abre esta página desde tu GitHub Pages para conectarla.","error");
  localStorage.setItem(TOKEN_KEY, token);
  try{
    const u=await ghFetch("/user"); await ghFetch(`/repos/${REPO.owner}/${REPO.repo}`);
    setStatus("ghStatus",`Conectado como ${u.login}.`,"ok"); $("ghToken").value=""; updateGhUI();
    await ensurePagesAndActions();
  }
  catch(e){ localStorage.removeItem(TOKEN_KEY); updateGhUI(); setStatus("ghStatus",`No se pudo conectar: ${e.message}`,"error"); }
}
function disconnectGitHub(){ localStorage.removeItem(TOKEN_KEY); updateGhUI(); setStatus("ghStatus","Desconectado.","info"); }

async function saveSecretsAndActivate(){
  try{
    await ensureReady();
    const ics=$("icsUrl").value.trim(), tg=$("tgToken").value.trim(), chat=$("chatId").value.trim();
    if(!ics||!tg||!chat) throw new Error("Completa el enlace del calendario, token de Telegram y Chat ID.");
    if(!/^https?:\/\//i.test(ics)) throw new Error("El enlace del calendario debe empezar con http:// o https://");
    setStatus("setupStatus","Guardando...", "info");
    await upsertSecret("ICS_URL", ics);
    await upsertSecret("TELEGRAM_TOKEN", tg);
    await upsertSecret("CHAT_ID", chat);
    await ensurePagesAndActions();
    try{ await saveConfig(true); }catch{}
    setStatus("setupStatus","✅ Guardado y activado. Pulsa “Probar ahora” y revisa tu Telegram.", "ok");
  }catch(e){ setStatus("setupStatus", e.message, "error"); }
}

async function saveConfig(silent=false){
  try{
    await ensureReady();
    if(!silent) setStatus("configStatus","Guardando...","info");
    const content = JSON.stringify(formToConfig(), null, 2) + "\n";
    await saveFileToRepo("docs/config.json", content, "chore: actualizar config desde interfaz web");
    try{ await saveFileToRepo("config.json", content, "chore: sincronizar config.json"); }catch{}
    if(!silent) setStatus("configStatus","✅ Ajustes guardados.","ok");
    return true;
  }catch(e){ if(!silent) setStatus("configStatus", `No se pudo guardar: ${e.message}`, "error"); throw e; }
}

function queueAutoSave(){
  if(!hasToken() || !REPO.owner) return;
  clearTimeout(saveTimer);
  setStatus("configStatus","Guardando cambios...", "info");
  saveTimer = setTimeout(async ()=>{
    if(saving) return; saving=true;
    try{ await saveConfig(true); setStatus("configStatus","✅ Cambios guardados.","ok"); }
    catch(e){ setStatus("configStatus","No se pudo guardar automáticamente.","error"); }
    finally{ saving=false; }
  }, 900);
}

async function testRun(){
  try{
    await ensureReady();
    setStatus("setupStatus","Iniciando prueba...","info");
    await ghFetch(`/repos/${REPO.owner}/${REPO.repo}/actions/workflows/check_deadlines.yml/dispatches`, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ref:"main"})});
    setStatus("setupStatus","✅ Prueba iniciada. Revisa Telegram en 1-2 minutos.","ok");
    setTimeout(loadDetectedCourses, 70000);
  }catch(e){ setStatus("setupStatus", `No se pudo iniciar la prueba: ${e.message}`, "error"); }
}

function updateChatIdLink(){
  const raw = ($("botUsername")?.value || "").trim().replace(/^@/, "");
  const m = raw.match(/[A-Za-z0-9_]+bot\b/i) || raw.match(/[A-Za-z0-9_]{3,}/);
  const username = m ? m[0] : "";
  const btn = $("btnOpenChatId");
  const token = $("tgToken").value.trim();
  if(token){
    btn.href = `https://api.telegram.org/bot${encodeURIComponent(token)}/getUpdates`;
    btn.classList.remove("disabled");
  } else {
    btn.href = "#";
  }
  if(username) $("botUsername").dataset.username = username;
}

function updateChatIdLink(){
  const token = $("tgToken").value.trim();
  const btn = $("btnOpenChatId");
  if(!btn) return;
  btn.href = token ? `https://api.telegram.org/bot${encodeURIComponent(token)}/getUpdates` : "#";
}

async function detectChatId(){
  try{
    await ensureReady();
    const token = $("tgToken").value.trim();
    if(!token) return setStatus("setupStatus","Pega primero el token del bot.","error");
    setStatus("setupStatus","Buscando tu Chat ID... envía 'hola' a tu bot si aún no lo hiciste.","info");
    await upsertSecret("TELEGRAM_TOKEN", token);
    try{
      const r = await fetch(`https://api.telegram.org/bot${token}/getUpdates`);
      const data = await r.json();
      const msgs = (data.result||[]).map(x=>x.message||x.edited_message||x.channel_post||x.callback_query?.message).filter(Boolean);
      const last = msgs[msgs.length-1];
      const id = last?.chat?.id;
      if(id){ $("chatId").value = String(id); setStatus("setupStatus","✅ Chat ID detectado. Pulsa Guardar y activar avisos.","ok"); return; }
    }catch{}
    setStatus("setupStatus","No pude detectarlo automáticamente. Pulsa 'Ver mi Chat ID', busca chat.id y cópialo.", "error");
  }catch(e){ setStatus("setupStatus", e.message, "error"); }
}

function bindUI(){
  $("btnConnect").onclick=connectGitHub;
  $("btnDisconnect").onclick=disconnectGitHub;
  $("btnSaveSecrets").onclick=saveSecretsAndActivate;
  $("btnTestRun").onclick=testRun;
  $("btnSaveConfig").onclick=()=>saveConfig(false);
  $("btnRefreshCourses").onclick=loadDetectedCourses;
  $("addMapping").onclick=()=>{ addMappingRow(); renderIgnoreCourses(); queueAutoSave(); refreshPreview(); };
  $("showIcs").onchange=e=>$("icsUrl").type=e.target.checked?"text":"password";
  $("showTg").onchange=e=>{ const t=e.target.checked?"text":"password"; $("tgToken").type=t; $("chatId").type=t; };
  $("tgToken").addEventListener("input", updateChatIdLink);
  if($("btnDetectChatId")) $("btnDetectChatId").onclick = detectChatId;
  if($("btnOpenChatId")) $("btnOpenChatId").onclick = (e)=>{ const token=$("tgToken").value.trim(); if(!token){ e.preventDefault(); setStatus("setupStatus","Pega primero el token del bot.","error"); } updateChatIdLink(); };
  $("addIgnoreKeyword").onclick=()=>{ const v=$("customIgnoreKeyword").value.trim().toLowerCase(); if(!v) return; const ex=new Set(getIgnoreKeywords()); if(!ex.has(v)){ const current=[...document.querySelectorAll('#customIgnoreList .chip')].map(c=>c.dataset.value); renderCustomIgnoreKeywords([...current, v]); queueAutoSave(); refreshPreview(); } $("customIgnoreKeyword").value=""; };
  $("downloadBtn").onclick=()=>{ const a=document.createElement("a"); const blob=new Blob([$("jsonPreview").value],{type:"application/json"}); a.href=URL.createObjectURL(blob); a.download="config.json"; a.click(); URL.revokeObjectURL(a.href); };
  $("copyBtn").onclick=async()=>{ try{ await navigator.clipboard.writeText($("jsonPreview").value); setStatus("configStatus","JSON copiado.","ok"); }catch{ setStatus("configStatus","No se pudo copiar.","error"); } };
  $("importFile").addEventListener("change", async e=>{ const f=e.target.files?.[0]; if(!f) return; try{ applyConfig(JSON.parse(await f.text())); setStatus("configStatus",`Importado. Guardando...`,"info"); await saveConfig(true); setStatus("configStatus","✅ Importado y guardado.","ok"); }catch(err){ setStatus("configStatus","JSON inválido.","error"); } e.target.value=""; });
  ["timezone","stateKeepDays","quietEnabled","quietStart","quietEnd","notifyNew","notifyDueChanges"].forEach(id=>$(id).addEventListener("change",()=>{queueAutoSave(); refreshPreview();}));
  document.querySelectorAll('#reminderChecks input, #ignoreKeywordChecks input').forEach(i=>i.addEventListener('change',()=>{queueAutoSave(); refreshPreview();}));
}

async function init(){
  bindUI(); updateGhUI(); applyConfig(DEFAULTS);
  updateChatIdLink();
  await loadConfigFromRepo();
  await loadDetectedCourses();
  if(hasToken() && REPO.owner){ try{ const u=await ghFetch("/user"); setStatus("ghStatus",`Conectado como ${u.login}.`,"ok"); await ensurePagesAndActions(); }catch{ localStorage.removeItem(TOKEN_KEY); updateGhUI(); } }
}
init();
