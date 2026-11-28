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
  const el = $(id);
  if (!el) return;
  el.textContent = msg;
  el.style.color = kind === "error" ? "#ff9b9b" : kind === "ok" ? "#7ee2b8" : "#a8b3c7";
}

function ghHeaders() {
  const token = localStorage.getItem(TOKEN_KEY);
  return {
    "Accept": "application/vnd.github+json",
    "Authorization": `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28"
  };
}

async function ghFetch(path, opts = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...opts,
    headers: { ...(opts.headers || {}), ...ghHeaders() }
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = data?.message || `HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function hasToken() { return !!localStorage.getItem(TOKEN_KEY); }

function updateGhUI() {
  const connected = hasToken();
  $("ghForm").classList.toggle("hidden", connected);
  $("ghDisconnectRow").classList.toggle("hidden", !connected);
  $("ghConnected").classList.toggle("hidden", !connected);
  if (REPO.owner && REPO.repo) {
    $("repoBadge").textContent = `Repo: ${REPO.owner}/${REPO.repo}`;
    $("repoBadge").classList.remove("hidden");
    $("btnCreateToken").href = `https://github.com/settings/tokens/new?scopes=repo,workflow&description=BotAsistente+${encodeURIComponent(REPO.repo)}`;
  } else {
    $("repoBadge").textContent = "Abre esta página desde GitHub Pages para guardar automáticamente";
    $("repoBadge").classList.remove("hidden");
    $("btnCreateToken").href = "https://github.com/settings/tokens/new?scopes=repo,workflow&description=BotAsistente";
  }
}

function allCourseOptions() {
  const fromMappings = Object.keys(getMappingsFromDOM());
  const set = new Set([...detectedCourses, ...fromMappings].filter(Boolean));
  return Array.from(set).sort((a,b)=>a.localeCompare(b,'es'));
}

function renderCourseSelect(selected = "") {
  const select = document.createElement("select");
  select.className = "map-code";
  const opts = allCourseOptions();
  const addOpt = (val, label) => {
    const o = document.createElement("option");
    o.value = val; o.textContent = label; select.appendChild(o);
  };
  addOpt("", "-- Selecciona una materia --");
  opts.forEach(c => addOpt(c, c));
  if (selected && !opts.includes(selected)) addOpt(selected, `${selected} (actual)`);
  select.value = selected || "";
  select.addEventListener("change", () => { refreshPreview(); renderIgnoreCourses(); });
  return select;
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

function addMappingRow(code = "", name = "") {
  const tr = document.createElement("tr");
  const tdCode = document.createElement("td");
  const tdName = document.createElement("td");
  const tdDel = document.createElement("td");
  const select = renderCourseSelect(code);
  const input = document.createElement("input");
  input.type = "text"; input.className = "map-name"; input.placeholder = "Ej: ingles7-9"; input.value = name;
  input.addEventListener("input", refreshPreview);
  const del = document.createElement("button");
  del.className = "icon-btn del"; del.title = "Quitar"; del.textContent = "✕";
  del.onclick = () => { tr.remove(); refreshPreview(); renderIgnoreCourses(); };
  tdCode.appendChild(select); tdName.appendChild(input); tdDel.appendChild(del);
  tr.append(tdCode, tdName, tdDel);
  $("mappingsBody").appendChild(tr);
}

function setMappings(obj) {
  $("mappingsBody").innerHTML = "";
  const entries = obj && typeof obj === "object" ? Object.entries(obj) : [];
  if (!entries.length) addMappingRow("", "");
  else entries.forEach(([k, v]) => addMappingRow(k, v));
  renderIgnoreCourses();
}

function getReminderWindows() {
  const vals = Array.from(document.querySelectorAll('#reminderChecks input[type=checkbox]:checked')).map(i => i.value);
  return vals.length ? vals.join(",") : DEFAULTS.reminder_windows;
}

function setReminderWindows(val) {
  const parts = Array.isArray(val) ? val : String(val || "").split(",");
  const set = new Set(parts.map(s => s.trim().toLowerCase()).filter(Boolean));
  document.querySelectorAll('#reminderChecks input[type=checkbox]').forEach(i => i.checked = set.has(i.value));
  if (![...document.querySelectorAll('#reminderChecks input')].some(i=>i.checked)) {
    document.querySelector('#reminderChecks input[value="24h"]').checked = true;
    document.querySelector('#reminderChecks input[value="3h"]').checked = true;
  }
}

function getQuietHours() {
  if (!$("quietEnabled").checked) return "";
  return `${$("quietStart").value || "23:00"}-${$("quietEnd").value || "07:00"}`;
}
function setQuietHours(val) {
  const m = String(val || "").match(/^(\d{2}:\d{2})-(\d{2}:\d{2})$/);
  if (m) { $("quietEnabled").checked = true; $("quietStart").value = m[1]; $("quietEnd").value = m[2]; }
  else { $("quietEnabled").checked = false; }
}

function getIgnoreKeywords() {
  const vals = [];
  document.querySelectorAll('#ignoreKeywordChecks input[type=checkbox]:checked').forEach(i => vals.push(i.value));
  document.querySelectorAll('#customIgnoreList .chip').forEach(c => vals.push(c.dataset.value));
  return [...new Set(vals.filter(Boolean))];
}
function renderCustomIgnoreKeywords(words) {
  const wrap = $("customIgnoreList"); wrap.innerHTML = "";
  words.forEach(w => {
    const chip = document.createElement("span"); chip.className = "chip"; chip.dataset.value = w;
    chip.innerHTML = `<span>${w}</span>`;
    const b = document.createElement("button"); b.type="button"; b.textContent="✕";
    b.onclick=()=>{ chip.remove(); refreshPreview(); };
    chip.appendChild(b); wrap.appendChild(chip);
  });
}
function setIgnoreKeywords(arr) {
  const set = new Set((arr||[]).map(s=>String(s).toLowerCase().trim()).filter(Boolean));
  document.querySelectorAll('#ignoreKeywordChecks input[type=checkbox]').forEach(i => { i.checked = set.has(i.value.toLowerCase()); if(i.checked) set.delete(i.value.toLowerCase()); });
  renderCustomIgnoreKeywords([...set]);
}

function renderIgnoreCourses() {
  const container = $("ignoreCoursesChecks");
  const prev = new Set(getIgnoreCourses());
  const courses = allCourseOptions();
  container.innerHTML = "";
  if (!courses.length) { container.innerHTML = `<span class="muted">Aún no hay materias detectadas. Se mostrarán aquí cuando lleguen del calendario.</span>`; return; }
  courses.forEach(c => {
    const id = "ig_" + btoa(unescape(encodeURIComponent(c))).replace(/[^a-zA-Z0-9]/g,'').slice(0,16);
    const label = document.createElement("label");
    label.innerHTML = `<input type="checkbox" id="${id}" value="${c.replace(/"/g,'&quot;')}"> <span></span>`;
    label.querySelector("span").textContent = c;
    label.querySelector("input").checked = prev.has(c);
    label.querySelector("input").addEventListener("change", refreshPreview);
    container.appendChild(label);
  });
}
function getIgnoreCourses() {
  return Array.from(document.querySelectorAll('#ignoreCoursesChecks input[type=checkbox]:checked')).map(i=>i.value);
}
function setIgnoreCourses(arr) {
  renderIgnoreCourses();
  const set = new Set(arr||[]);
  document.querySelectorAll('#ignoreCoursesChecks input[type=checkbox]').forEach(i=>i.checked=set.has(i.value));
}

function formToConfig() {
  return {
    timezone: $("timezone").value || DEFAULTS.timezone,
    reminder_windows: getReminderWindows(),
    quiet_hours: getQuietHours(),
    notify_new_tasks: $("notifyNew").checked,
    notify_due_changes: $("notifyDueChanges").checked,
    ignore_courses: getIgnoreCourses(),
    ignore_keywords: getIgnoreKeywords(),
    course_mappings: getMappingsFromDOM(),
    state_keep_days: Math.max(1, parseInt($("stateKeepDays").value || "45", 10))
  };
}

function applyConfig(cfg) {
  const c = { ...DEFAULTS, ...(cfg || {}) };
  $("timezone").value = c.timezone || DEFAULTS.timezone;
  setReminderWindows(c.reminder_windows);
  setQuietHours(c.quiet_hours || "");
  $("notifyNew").checked = !!c.notify_new_tasks;
  $("notifyDueChanges").checked = !!c.notify_due_changes;
  $("stateKeepDays").value = c.state_keep_days || 45;
  setMappings(c.course_mappings || {});
  setIgnoreKeywords(c.ignore_keywords || []);
  setIgnoreCourses(c.ignore_courses || []);
  refreshPreview();
}

function refreshPreview() { $("jsonPreview").value = JSON.stringify(formToConfig(), null, 2); }

async function loadDetectedCourses() {
  if (!REPO.owner) return;
  try {
    const r = await fetch(`https://raw.githubusercontent.com/${REPO.owner}/${REPO.repo}/main/docs/courses.json?ts=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) throw new Error("no courses");
    const data = await r.json();
    if (Array.isArray(data)) detectedCourses = data.map(s=>String(s)).filter(Boolean);
    setStatus("coursesStatus", detectedCourses.length ? `${detectedCourses.length} materias detectadas.` : "Aún no hay materias detectadas. Ejecuta una prueba cuando ya tengas el calendario conectado.", detectedCourses.length?"ok":"info");
  } catch {
    setStatus("coursesStatus", "Aún no se pudo cargar la lista de materias detectadas.", "info");
  }
  const current = getMappingsFromDOM();
  setMappings(current);
  setIgnoreCourses(getIgnoreCourses());
}

async function loadConfigFromRepo() {
  if (!REPO.owner) { applyConfig(DEFAULTS); return; }
  try {
    const data = await fetch(`https://raw.githubusercontent.com/${REPO.owner}/${REPO.repo}/main/docs/config.json?ts=${Date.now()}`, { cache: "no-store" });
    if (data.ok) { applyConfig(await data.json()); return; }
  } catch {}
  try { const local = await fetch("config.json", { cache: "no-store" }); if (local.ok) { applyConfig(await local.json()); return; } } catch {}
  applyConfig(DEFAULTS);
}

async function getFileSha(path) {
  try { const data = await ghFetch(`/repos/${REPO.owner}/${REPO.repo}/contents/${path}?ref=main`); return data.sha; }
  catch (e) { if (e.status === 404) return null; throw e; }
}
function toBase64Utf8(str) { return btoa(unescape(encodeURIComponent(str))); }
async function saveFileToRepo(path, content, message) {
  const sha = await getFileSha(path);
  const body = { message, content: toBase64Utf8(content), branch: "main" };
  if (sha) body.sha = sha;
  const safePath = path.split("/").map(encodeURIComponent).join("/");
  return ghFetch(`/repos/${REPO.owner}/${REPO.repo}/contents/${safePath}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
  });
}

async function upsertSecret(name, value) {
  if (!window.sodium) throw new Error("No se pudo cargar la librería de cifrado. Recarga la página.");
  await sodium.ready;
  const keyData = await ghFetch(`/repos/${REPO.owner}/${REPO.repo}/actions/secrets/public-key`);
  const binKey = sodium.from_base64(keyData.key, sodium.base64_variants.ORIGINAL);
  const binVal = sodium.from_string(value);
  const enc = sodium.crypto_box_seal(binVal, binKey);
  const encrypted_value = sodium.to_base64(enc, sodium.base64_variants.ORIGINAL);
  await ghFetch(`/repos/${REPO.owner}/${REPO.repo}/actions/secrets/${name}`, {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ encrypted_value, key_id: keyData.key_id })
  });
}

function addStep(msg, cls = "") { const d = document.createElement("div"); d.className = `step ${cls}`.trim(); d.textContent = msg; $("setupSteps").appendChild(d); return d; }

async function connectGitHub() {
  const token = $("ghToken").value.trim();
  if (!token) return setStatus("ghStatus", "Pega tu llave de GitHub primero.", "error");
  if (!REPO.owner) return setStatus("ghStatus", "Abre esta página desde tu GitHub Pages para conectarla con tu repo.", "error");
  localStorage.setItem(TOKEN_KEY, token);
  try {
    const user = await ghFetch("/user");
    await ghFetch(`/repos/${REPO.owner}/${REPO.repo}`);
    setStatus("ghStatus", `Conectado como ${user.login}.`, "ok");
    $("ghToken").value = ""; updateGhUI();
  } catch (e) {
    localStorage.removeItem(TOKEN_KEY); updateGhUI();
    setStatus("ghStatus", `No se pudo conectar: ${e.message}. Revisa que la llave tenga permisos repo y workflow.`, "error");
  }
}
function disconnectGitHub() { localStorage.removeItem(TOKEN_KEY); updateGhUI(); setStatus("ghStatus", "Llave desconectada de este navegador.", "info"); }
async function ensureGhReady() {
  if (!hasToken()) throw new Error("Primero conecta tu GitHub en el Paso 1.");
  if (!REPO.owner) throw new Error("Abre esta página desde GitHub Pages (tu repo) para guardar automático.");
}

async function saveSecretsAndActivate() {
  $("setupSteps").innerHTML = "";
  try {
    await ensureGhReady();
    const ics = $("icsUrl").value.trim(), tg = $("tgToken").value.trim(), chat = $("chatId").value.trim();
    if (!ics || !tg || !chat) throw new Error("Completa el enlace del calendario, el token del bot y el chat ID.");
    if (!/^https?:\/\//i.test(ics)) throw new Error("El enlace del calendario debe empezar con http:// o https://");
    let s = addStep("Guardando enlace del calendario...", "run"); await upsertSecret("ICS_URL", ics); s.textContent="✅ Enlace del calendario guardado"; s.className="step ok";
    s = addStep("Guardando token de Telegram...", "run"); await upsertSecret("TELEGRAM_TOKEN", tg); s.textContent="✅ Token de Telegram guardado"; s.className="step ok";
    s = addStep("Guardando chat ID...", "run"); await upsertSecret("CHAT_ID", chat); s.textContent="✅ Chat ID guardado"; s.className="step ok";
    s = addStep("Activando workflow...", "run");
    try { await ghFetch(`/repos/${REPO.owner}/${REPO.repo}/actions/workflows/check_deadlines.yml/enable`, { method: "PUT" }); s.textContent="✅ Workflow activado"; s.className="step ok"; }
    catch (e) { s.textContent=`⚠️ No pude activar el workflow automáticamente (${e.message}). Actívalo manualmente en Actions.`; s.className="step err"; }
    setStatus("setupStatus", "Listo. Ve a “Materias y avisos”, ajusta nombres y pulsa “Probar ahora”.", "ok");
  } catch (e) { addStep(`❌ ${e.message}`, "err"); setStatus("setupStatus", e.message, "error"); }
}

async function saveConfig() {
  try {
    await ensureGhReady();
    setStatus("configStatus", "Guardando configuración en GitHub...", "info");
    const content = JSON.stringify(formToConfig(), null, 2) + "\n";
    await saveFileToRepo("docs/config.json", content, "chore: actualizar config desde interfaz web");
    try { await saveFileToRepo("config.json", content, "chore: sincronizar config.json desde interfaz web"); } catch {}
    setStatus("configStatus", "✅ Configuración guardada. El bot la usará en la próxima ejecución (cada ~5 min).", "ok");
  } catch (e) { setStatus("configStatus", `No se pudo guardar: ${e.message}`, "error"); }
}

async function testRun() {
  try {
    await ensureGhReady();
    setStatus("setupStatus", "Ejecutando prueba en GitHub Actions...", "info");
    await ghFetch(`/repos/${REPO.owner}/${REPO.repo}/actions/workflows/check_deadlines.yml/dispatches`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ref: "main" })
    });
    setStatus("setupStatus", "✅ Prueba iniciada. Revisa tu Telegram y Actions en 1-2 minutos; luego pulsa “Actualizar lista de materias”.", "ok");
  } catch (e) { setStatus("setupStatus", `No se pudo iniciar la prueba: ${e.message}. Puedes ejecutarla manualmente en Actions.`, "error"); }
}

function setupTabs() {
  document.querySelectorAll(".tab").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach(b => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
      btn.classList.add("active");
      $(`tab-${btn.dataset.tab}`).classList.add("active");
    });
  });
}

function bindUI() {
  $("btnConnect").onclick = connectGitHub;
  $("btnDisconnect").onclick = disconnectGitHub;
  $("btnSaveSecrets").onclick = saveSecretsAndActivate;
  $("btnSaveConfig").onclick = saveConfig;
  $("btnTestRun").onclick = testRun;
  $("btnReloadConfig").onclick = async () => { await loadConfigFromRepo(); await loadDetectedCourses(); setStatus("configStatus", "Configuración recargada.", "ok"); };
  $("btnRefreshCourses").onclick = loadDetectedCourses;
  $("addMapping").onclick = () => { addMappingRow(); refreshPreview(); renderIgnoreCourses(); };
  $("showIcs").onchange = (e) => $("icsUrl").type = e.target.checked ? "text" : "password";
  $("showTg").onchange = (e) => { const t = e.target.checked ? "text" : "password"; $("tgToken").type = t; $("chatId").type = t; };
  $("quietEnabled").onchange = refreshPreview;
  $("quietStart").onchange = refreshPreview;
  $("quietEnd").onchange = refreshPreview;
  $("addIgnoreKeyword").onclick = () => {
    const v = $("customIgnoreKeyword").value.trim().toLowerCase();
    if (!v) return;
    const existing = new Set(getIgnoreKeywords());
    if (!existing.has(v)) { renderCustomIgnoreKeywords([...document.querySelectorAll('#customIgnoreList .chip')].map(c=>c.dataset.value).concat(v)); refreshPreview(); }
    $("customIgnoreKeyword").value = "";
  };
  $("downloadBtn").onclick = () => { const blob = new Blob([$("jsonPreview").value], { type: "application/json" }); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "config.json"; a.click(); URL.revokeObjectURL(a.href); };
  $("copyBtn").onclick = async () => { try { await navigator.clipboard.writeText($("jsonPreview").value); setStatus("configStatus","JSON copiado.","ok"); } catch { setStatus("configStatus","No se pudo copiar automáticamente.","error"); } };
  $("importFile").addEventListener("change", async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    try { applyConfig(JSON.parse(await f.text())); setStatus("configStatus", `Importado: ${f.name}. Pulsa "Guardar cambios" para aplicarlo.`, "ok"); }
    catch (err) { setStatus("configStatus", "JSON inválido: " + err.message, "error"); }
    e.target.value = "";
  });
  ["timezone","stateKeepDays"].forEach(id => $(id).addEventListener("change", refreshPreview));
  ["notifyNew","notifyDueChanges"].forEach(id => $(id).addEventListener("change", refreshPreview));
  document.querySelectorAll('#reminderChecks input, #ignoreKeywordChecks input').forEach(i=>i.addEventListener('change', refreshPreview));
}

async function init() {
  setupTabs(); bindUI(); updateGhUI(); applyConfig(DEFAULTS);
  await loadConfigFromRepo();
  await loadDetectedCourses();
  if (hasToken() && REPO.owner) {
    try { const u = await ghFetch("/user"); setStatus("ghStatus", `Conectado como ${u.login}.`, "ok"); }
    catch { localStorage.removeItem(TOKEN_KEY); updateGhUI(); }
  }
}

init();
