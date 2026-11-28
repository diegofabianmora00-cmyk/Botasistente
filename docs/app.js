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
const status = (id, msg, err=false) => { const el=$(id); el.textContent=msg; el.style.color=err?"#ff8a8a":"#a8b3c7"; };

function parseListInput(v){ return v.split(",").map(s=>s.trim()).filter(Boolean); }
function listToInput(v){ return Array.isArray(v)?v.join(", "):(v||""); }

function addMappingRow(code="", name=""){
  const tr=document.createElement("tr");
  tr.innerHTML=`<td><input type="text" class="map-code" placeholder="ING-003"></td>
  <td><input type="text" class="map-name" placeholder="ingles7-9"></td>
  <td><button class="icon-btn del">Quitar</button></td>`;
  tr.querySelector(".map-code").value=code;
  tr.querySelector(".map-name").value=name;
  tr.querySelector(".del").onclick=()=>{ tr.remove(); refreshPreview(); };
  tr.querySelectorAll("input").forEach(i=>i.addEventListener("input", refreshPreview));
  $("mappingsBody").appendChild(tr);
}

function getMappings(){
  const mappings={};
  document.querySelectorAll("#mappingsBody tr").forEach(tr=>{
    const k=tr.querySelector(".map-code").value.trim();
    const v=tr.querySelector(".map-name").value.trim();
    if(k && v) mappings[k]=v;
  });
  return mappings;
}

function setMappings(obj){
  $("mappingsBody").innerHTML="";
  const entries = obj && typeof obj==="object" ? Object.entries(obj) : [];
  if(!entries.length) addMappingRow("ING-003","ingles7-9");
  else entries.forEach(([k,v])=>addMappingRow(k,v));
}

function formToConfig(){
  const cfg={
    timezone: $("timezone").value.trim() || DEFAULTS.timezone,
    reminder_windows: $("reminderWindows").value.trim() || DEFAULTS.reminder_windows,
    quiet_hours: $("quietHours").value.trim(),
    notify_new_tasks: $("notifyNew").checked,
    notify_due_changes: $("notifyDueChanges").checked,
    ignore_courses: parseListInput($("ignoreCourses").value),
    ignore_keywords: parseListInput($("ignoreKeywords").value),
    course_mappings: getMappings(),
    state_keep_days: Math.max(1, parseInt($("stateKeepDays").value||"45",10))
  };
  return cfg;
}

function applyConfig(cfg){
  const c={...DEFAULTS, ...(cfg||{})};
  $("timezone").value=c.timezone||DEFAULTS.timezone;
  $("reminderWindows").value=Array.isArray(c.reminder_windows)?c.reminder_windows.join(","): (c.reminder_windows||DEFAULTS.reminder_windows);
  $("quietHours").value=c.quiet_hours||"";
  $("notifyNew").checked=!!c.notify_new_tasks;
  $("notifyDueChanges").checked=!!c.notify_due_changes;
  $("ignoreCourses").value=listToInput(c.ignore_courses);
  $("ignoreKeywords").value=listToInput(c.ignore_keywords);
  $("stateKeepDays").value=c.state_keep_days||45;
  setMappings(c.course_mappings||{});
  refreshPreview();
}

function refreshPreview(){
  const cfg=formToConfig();
  $("jsonPreview").value=JSON.stringify(cfg, null, 2);
}

async function loadDefault(){
  try{
    const r=await fetch("config.json", {cache:"no-store"});
    if(!r.ok) throw new Error("HTTP "+r.status);
    applyConfig(await r.json());
    status("loadStatus","config.json cargado.");
  }catch(e){
    applyConfig(DEFAULTS);
    status("loadStatus","No se pudo cargar config.json local ("+e.message+"). Se cargaron valores por defecto.", true);
  }
}

$("importFile").addEventListener("change", async (e)=>{
  const f=e.target.files?.[0]; if(!f) return;
  try{
    const text=await f.text();
    applyConfig(JSON.parse(text));
    status("loadStatus","Archivo importado: "+f.name);
  }catch(err){ status("loadStatus","JSON inválido: "+err.message,true); }
  e.target.value="";
});

$("addMapping").onclick=()=>{ addMappingRow(); refreshPreview(); };
$("downloadBtn").onclick=()=>{
  const blob=new Blob([$("jsonPreview").value], {type:"application/json"});
  const a=document.createElement("a");
  a.href=URL.createObjectURL(blob); a.download="config.json"; a.click();
  URL.revokeObjectURL(a.href);
  status("saveStatus","Descargado config.json. Súbelo al repo para aplicar cambios.");
};
$("copyBtn").onclick=async ()=>{
  try{ await navigator.clipboard.writeText($("jsonPreview").value); status("saveStatus","JSON copiado al portapapeles."); }
  catch{ status("saveStatus","No se pudo copiar automáticamente. Copia manualmente desde la vista previa.",true); }
};

["timezone","reminderWindows","quietHours","stateKeepDays","ignoreCourses","ignoreKeywords"].forEach(id=>$(id).addEventListener("input", refreshPreview));
["notifyNew","notifyDueChanges"].forEach(id=>$(id).addEventListener("change", refreshPreview));
$("loadDefault").onclick=loadDefault;

applyConfig(DEFAULTS);
loadDefault();
