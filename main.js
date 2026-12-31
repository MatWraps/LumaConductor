import { startApp } from "./app.js";
import { setupBench, preference, prefs } from "./workbench.js";
import { setupArrange } from "./arrange.js";
import { setupProjects } from "./projects.js";
import { setupCinema } from "./cinema.js";
// Keep the local desktop helper alive while any editor tab is open.
if (location.hostname === "127.0.0.1") {
  const tab = crypto.randomUUID();
  const notify = state => fetch("/session/" + state, {
    method:"POST", headers:{"X-Luma":"1"}, body:tab, keepalive:true
  }).catch(() => {});
  let timer;
  function connect(){
    clearInterval(timer);
    notify("open");
    timer=setInterval(()=>notify("open"),30000);
  }
  connect();
  window.addEventListener("pageshow", e=>{if(e.persisted)connect()});
  window.addEventListener("pagehide", ()=>{
    clearInterval(timer);
    notify("close");
  });
}
setupReport();
await preference().catch(() => {});
startApp();
setupBench();
setupArrange();
setupProjects();
setupCinema();
import { setupAssistant } from "./assistant.js";
import { setupDeep } from "./deep.js";
import { setupRules } from "./rules.js";
import { setupSettings } from "./settings.js";
import { setupReport } from "./report.js";
import { setupCheck } from "./check-ui.js";
setupAssistant();
setupDeep();
setupSettings();
setupCheck();
await setupRules().catch(() => {});
setupWorkspaceModes();








import { $, button, draw } from "./app.js";
import { session } from "./session.js";
import { selectProp } from "./selection.js";
import { lanes } from "./timeline.js";
import { setupPicking } from "./arrange.js";

function setupWorkspaceModes(){
  const root=document.body;
  let ready=false,filled=null,sidebarBefore=null,scrolled=0;
  const read=key=>{try{return localStorage.getItem("luma."+key)??prefs.workspace?.[key]??null}catch{return prefs.workspace?.[key]??null}};
  const save=(key,v)=>{
    if(!ready)return;
    try{localStorage.setItem("luma."+key,v)}catch{}
    preference({action:"workspace",key,value:v}).catch(()=>{});
  };
  function panel(hide){
    $("sidePanel").hidden=hide;
    root.classList.toggle("wide",hide);
    for(const id of ["togglePanel","fullSidebar"]){
      $(id).textContent=hide?"Show sidebar":"Hide sidebar";
      $(id).setAttribute("aria-expanded",String(!hide));
    }
    // A view that fills the window opens without the sidebar. That is not the user's saved choice.
    if(sidebarBefore===null)save("collapsed",String(hide));
    requestAnimationFrame(draw);
  }
  // The timeline or the preview fills the browser window. The window itself keeps its size, and
  // dialogs and messages still work. The other one keeps drawing out of sight, because thumbnails,
  // recording and the timeline's own measurements need it.
  const views={timeline:["expandTimeline","timelineFull"],preview:["expand","previewFull"]};
  function fill(view){
    if(view===filled)return;
    const pane=$("scroll"),place=pane.scrollLeft/Math.max(1,$("tracks").clientWidth);
    if(view){
      sidebarBefore=$("sidePanel").hidden;
      scrolled=window.scrollY;
      root.classList.add(views[view][1]);
      panel(true);
    }else{
      const hide=sidebarBefore;
      root.classList.remove(views[filled][1]);
      panel(hide);
      sidebarBefore=null;
      window.scrollTo(0,scrolled);
    }
    filled=view;
    for(const [key,[id]] of Object.entries(views)){
      const b=$(id),open=key===view,name=open?"Exit full view":"Fill the window with the "+key;
      b.textContent=open?"⛶ Exit full view":"⛶";
      b.title=name;
      b.setAttribute("aria-label",name);
      b.setAttribute("aria-pressed",String(open));
    }
    $("fullSidebar").hidden=view!=="timeline";
    const settle=()=>{pane.scrollLeft=place*$("tracks").clientWidth;draw()};
    settle();
    requestAnimationFrame(settle);
  }
  function tracks(all){
    root.classList.toggle("seeAll",all);
    $("allTracks").setAttribute("aria-pressed",String(all));
    $("allTracks").textContent=all?"Focused view":"All props";
    save("rows."+ $("experience").value,String(all));
    lanes();
    $("scroll").scrollTop=0;
    if(all&&session.active.length){
      $("jumpProp").value=String(Math.max(0,session.active.indexOf(session.selected)));
      $("jumpProp").onchange();
    }
  }
  function mode(){
    const value=$("experience").value;
    save("mode",value);
    root.classList.toggle("beginner",value==="basic");
    const view=read("rows."+value);
    tracks(view===null?value==="full":view==="true");
    requestAnimationFrame(draw);
  }
  $("experience").value=read("mode")==="full"?"full":"basic";
  $("experience").onchange=mode;
  $("allTracks").onclick=()=>tracks(!root.classList.contains("seeAll"));
  $("togglePanel").onclick=$("fullSidebar").onclick=()=>panel(!$("sidePanel").hidden);
  for(const view in views)$(views[view][0]).onclick=()=>fill(filled?null:view);
  // Esc returns too, once it has nothing else to close or cancel.
  window.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&filled&&!session.selected&&
      !document.querySelector("dialog[open],.highlighting")){
      // In a box you can type in, Esc only leaves the box.
      if(e.target.matches?.("textarea,select,input:not([type=checkbox],[type=range])"))e.target.blur();
      else if(filled==="preview"||$("fixBar").hidden)fill(null);
      else $("fixDone").click();   // the first Esc finishes correcting
    }
  },true);
  $("showMaster").onclick=()=>selectProp(null);
  for(const [id,method] of [["directShow","director"],["phraseShow","phrase"]]){
    $(id).onclick=()=>{
      $("compose").click();
      $("method").value=method;
      $("method").dispatchEvent(new Event("change",{bubbles:true}));
      $("composer").dispatchEvent(new Event("showDirection"));
    };
  }
  for(const b of $("aiExamples").children){
    $("quickIdeas").append(button(b.textContent,()=>{$("briefBox").value=b.textContent;$("briefBox").focus()}));
  }
  setupPicking();
  mode();
  panel(read("collapsed")==="true");
  ready=true;
}
