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
let currentConfigSha = null;

function detectRepo() {
  const host = location.hostname;
  const parts = location.pathname.split("/").filter(Boolean);
  // *.github.io/user-or-org-site? usually repo at root, but for project pages: owner.github.io/repo
  if (host.endsWith(".github.io")) {
    const owner = host.replace(".github.io", "");
    const repo = parts[0] || `${owner}.github.io`;
    return { owner, repo };
  }
  return { owner: "", repo: "" };
}

function setStatus(id, msg, kind = "info") {
  const el = $(id);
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

function parseListInput(v) { return v.split(",").map(s => s.trim()).filter(Boolean); }
function listToInput(v) { return Array.isArray(v) ? v.join(", ") : (v || ""); }

function addMappingRow(code = "", name = "") {
  const tr = document.createElement("tr");
  tr.innerHTML = `<td><input type="text" class="map-code" placeholder="ING-003"></td>
  <td><input type="text" class="map-name" placeholder="ingles7-9"></td>
  <td><button class="icon-btn del" title="Quitar">✕</button></td>`;
  tr.querySelector(".map-code").value = code;
  tr.querySelector(".map-name").value = name;
  tr.querySelector(".del").onclick = () => { tr.remove(); refreshPreview(); };
  tr.querySelectorAll("input").forEach(i => i.addEventListener("input", refreshPreview));
  $("mappingsBody").appendChild(tr);
}

function getMappings() {
  const mappings = {};
  document.querySelectorAll("#mappingsBody tr").forEach(tr => {
    const k = tr.querySelector(".map-code").value.trim();
    const v = tr.querySelector(".map-name").value.trim();
    if (k && v) mappings[k] = v;
  });
  return mappings;
}

function setMappings(obj) {
  $("mappingsBody").innerHTML = "";
  const entries = obj && typeof obj === "object" ? Object.entries(obj) : [];
  if (!entries.length) addMappingRow("ING-003", "ingles7-9");
  else entries.forEach(([k, v]) => addMappingRow(k, v));
}

function formToConfig() {
  return {
    timezone: $("timezone").value.trim() || DEFAULTS.timezone,
    reminder_windows: $("reminderWindows").value.trim() || DEFAULTS.reminder_windows,
    quiet_hours: $("quietHours").value.trim(),
    notify_new_tasks: $("notifyNew").checked,
    notify_due_changes: $("notifyDueChanges").checked,
    ignore_courses: parseListInput($("ignoreCourses").value),
    ignore_keywords: parseListInput($("ignoreKeywords").value),
    course_mappings: getMappings(),
    state_keep_days: Math.max(1, parseInt($("stateKeepDays").value || "45", 10))
  };
}

function applyConfig(cfg) {
  const c = { ...DEFAULTS, ...(cfg || {}) };
  $("timezone").value = c.timezone || DEFAULTS.timezone;
  $("reminderWindows").value = Array.isArray(c.reminder_windows) ? c.reminder_windows.join(",") : (c.reminder_windows || DEFAULTS.reminder_windows);
  $("quietHours").value = c.quiet_hours || "";
  $("notifyNew").checked = !!c.notify_new_tasks;
  $("notifyDueChanges").checked = !!c.notify_due_changes;
  $("ignoreCourses").value = listToInput(c.ignore_courses);
  $("ignoreKeywords").value = listToInput(c.ignore_keywords);
  $("stateKeepDays").value = c.state_keep_days || 45;
  setMappings(c.course_mappings || {});
  refreshPreview();
}

function refreshPreview() { $("jsonPreview").value = JSON.stringify(formToConfig(), null, 2); }

async function loadConfigFromRepo() {
  if (!REPO.owner) { applyConfig(DEFAULTS); return; }
  try {
    const data = await fetch(`https://raw.githubusercontent.com/${REPO.owner}/${REPO.repo}/main/docs/config.json?ts=${Date.now()}`, { cache: "no-store" });
    if (data.ok) { applyConfig(await data.json()); return; }
  } catch {}
  try {
    const local = await fetch("config.json", { cache: "no-store" });
    if (local.ok) { applyConfig(await local.json()); return; }
  } catch {}
  applyConfig(DEFAULTS);
}

async function getFileSha(path) {
  try {
    const data = await ghFetch(`/repos/${REPO.owner}/${REPO.repo}/contents/${path}?ref=main`);
    return data.sha;
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

function toBase64Utf8(str) {
  return btoa(unescape(encodeURIComponent(str)));
}

async function saveFileToRepo(path, content, message) {
  const sha = await getFileSha(path);
  const body = { message, content: toBase64Utf8(content), branch: "main" };
  if (sha) body.sha = sha;
  const safePath = path.split("/").map(encodeURIComponent).join("/");
  return ghFetch(`/repos/${REPO.owner}/${REPO.repo}/contents/${safePath}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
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
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ encrypted_value, key_id: keyData.key_id })
  });
}

function addStep(msg, cls = "") {
  const d = document.createElement("div");
  d.className = `step ${cls}`.trim();
  d.textContent = msg;
  $("setupSteps").appendChild(d);
  return d;
}

async function connectGitHub() {
  const token = $("ghToken").value.trim();
  if (!token) return setStatus("ghStatus", "Pega tu llave de GitHub primero.", "error");
  if (!REPO.owner) return setStatus("ghStatus", "Abre esta página desde tu GitHub Pages para conectarla con tu repo.", "error");
  localStorage.setItem(TOKEN_KEY, token);
  try {
    const user = await ghFetch("/user");
    await ghFetch(`/repos/${REPO.owner}/${REPO.repo}`);
    setStatus("ghStatus", `Conectado como ${user.login}.`, "ok");
    $("ghToken").value = "";
    updateGhUI();
  } catch (e) {
    localStorage.removeItem(TOKEN_KEY);
    updateGhUI();
    setStatus("ghStatus", `No se pudo conectar: ${e.message}. Revisa que la llave tenga permisos repo y workflow.`, "error");
  }
}

function disconnectGitHub() {
  localStorage.removeItem(TOKEN_KEY);
  updateGhUI();
  setStatus("ghStatus", "Llave desconectada de este navegador.", "info");
}

async function ensureGhReady() {
  if (!hasToken()) throw new Error("Primero conecta tu GitHub en el Paso 1.");
  if (!REPO.owner) throw new Error("Abre esta página desde GitHub Pages (tu repo) para guardar automático.");
}

async function saveSecretsAndActivate() {
  $("setupSteps").innerHTML = "";
  try {
    await ensureGhReady();
    const ics = $("icsUrl").value.trim();
    const tg = $("tgToken").value.trim();
    const chat = $("chatId").value.trim();
    if (!ics || !tg || !chat) throw new Error("Completa el enlace del calendario, el token del bot y el chat ID.");
    if (!/^https?:\/\//i.test(ics)) throw new Error("El enlace del calendario debe empezar con http:// o https://");

    const s1 = addStep("Guardando enlace del calendario...", "run");
    await upsertSecret("ICS_URL", ics); s1.textContent = "✅ Enlace del calendario guardado"; s1.className = "step ok";
    const s2 = addStep("Guardando token de Telegram...", "run");
    await upsertSecret("TELEGRAM_TOKEN", tg); s2.textContent = "✅ Token de Telegram guardado"; s2.className = "step ok";
    const s3 = addStep("Guardando chat ID...", "run");
    await upsertSecret("CHAT_ID", chat); s3.textContent = "✅ Chat ID guardado"; s3.className = "step ok";

    const s4 = addStep("Activando workflow...", "run");
    try {
      await ghFetch(`/repos/${REPO.owner}/${REPO.repo}/actions/workflows/check_deadlines.yml/enable`, { method: "PUT" });
      s4.textContent = "✅ Workflow activado"; s4.className = "step ok";
    } catch (e) {
      s4.textContent = `⚠️ No pude activar el workflow automáticamente (${e.message}). Actívalo manualmente en Actions.`; s4.className = "step err";
    }

    setStatus("setupStatus", "Listo. Ya puedes ir a “Materias y avisos”, ajustar nombres y pulsar “Probar ahora”.", "ok");
  } catch (e) {
    addStep(`❌ ${e.message}`, "err");
    setStatus("setupStatus", e.message, "error");
  }
}

async function saveConfig() {
  try {
    await ensureGhReady();
    setStatus("configStatus", "Guardando configuración en GitHub...", "info");
    const content = JSON.stringify(formToConfig(), null, 2) + "\n";
    await saveFileToRepo("docs/config.json", content, "chore: actualizar config desde interfaz web");
    // keep root config for compatibility
    try { await saveFileToRepo("config.json", content, "chore: sincronizar config.json desde interfaz web"); } catch {}
    setStatus("configStatus", "✅ Configuración guardada. El bot la usará en la próxima ejecución (cada ~5 min).", "ok");
  } catch (e) {
    setStatus("configStatus", `No se pudo guardar: ${e.message}`, "error");
  }
}

async function testRun() {
  try {
    await ensureGhReady();
    setStatus("setupStatus", "Ejecutando prueba en GitHub Actions...", "info");
    await ghFetch(`/repos/${REPO.owner}/${REPO.repo}/actions/workflows/check_deadlines.yml/dispatches`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "main" })
    });
    setStatus("setupStatus", "✅ Prueba iniciada. Revisa tu Telegram y la pestaña Actions en GitHub en 1-2 minutos.", "ok");
  } catch (e) {
    setStatus("setupStatus", `No se pudo iniciar la prueba: ${e.message}. Puedes ejecutarla manualmente en Actions > Run workflow.`, "error");
  }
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
  $("btnReloadConfig").onclick = async () => { await loadConfigFromRepo(); setStatus("configStatus", "Configuración recargada.", "ok"); };
  $("addMapping").onclick = () => { addMappingRow(); refreshPreview(); };
  $("showIcs").onchange = (e) => $("icsUrl").type = e.target.checked ? "text" : "password";
  $("showTg").onchange = (e) => { const t = e.target.checked ? "text" : "password"; $("tgToken").type = t; $("chatId").type = t; };
  $("downloadBtn").onclick = () => {
    const blob = new Blob([$("jsonPreview").value], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "config.json"; a.click(); URL.revokeObjectURL(a.href);
  };
  $("copyBtn").onclick = async () => { try { await navigator.clipboard.writeText($("jsonPreview").value); setStatus("configStatus","JSON copiado.","ok"); } catch { setStatus("configStatus","No se pudo copiar automáticamente.","error"); } };
  $("importFile").addEventListener("change", async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    try { applyConfig(JSON.parse(await f.text())); setStatus("configStatus", `Importado: ${f.name}. Pulsa "Guardar cambios" para aplicarlo.`, "ok"); }
    catch (err) { setStatus("configStatus", "JSON inválido: " + err.message, "error"); }
    e.target.value = "";
  });
  ["timezone","reminderWindows","quietHours","stateKeepDays","ignoreCourses","ignoreKeywords"].forEach(id => $(id).addEventListener("input", refreshPreview));
  ["notifyNew","notifyDueChanges"].forEach(id => $(id).addEventListener("change", refreshPreview));
}

async function init() {
  setupTabs();
  bindUI();
  updateGhUI();
  applyConfig(DEFAULTS);
  await loadConfigFromRepo();
  if (hasToken() && REPO.owner) {
    try { const u = await ghFetch("/user"); setStatus("ghStatus", `Conectado como ${u.login}.`, "ok"); }
    catch { localStorage.removeItem(TOKEN_KEY); updateGhUI(); }
  }
}

init();
