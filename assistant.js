import { session as s } from "./session.js";
import { $, play, stop, seek, draw, update, clock } from "./app.js";
import { fx, palettes } from "./engine.js";
import { remember, stepHistory } from "./timeline.js";
import { context, plan, commands, brief } from "./planner.js";

export function setupAssistant(){
  const panel=document.createElement("dialog");
  panel.id="luma";
  panel.setAttribute("aria-label","Luma AI");
  panel.innerHTML=`
  <div class="aiTop"><strong><span>✦</span> Luma AI</strong><small>VERSION 3</small><div class="grow"></div>
  <button id="aiExit" aria-label="Close assistant">✕</button></div>
  <div class="aiGrid"><div class="aiStage">
    <div class="aiLine"><strong id="aiNow">Original</strong><button id="aiCompare" disabled>Compare original</button></div>
    <canvas id="aiCanvas"></canvas>
    <div class="aiLine"><button id="aiPlay">▶ Play</button><input type="range" min="0" step="0.025" id="aiTime" aria-label="Preview time"><output id="aiClock"></output></div>
    <div class="aiLine"><b id="aiCount">Your edit plan</b><button hidden id="aiUndo">Undo last edit</button></div>
    <div id="aiRows"></div>
  </div><div class="aiRight">
    <div id="aiTabs"><button data-m="free">Free</button><button data-m="local">Local AI</button><button data-m="cloud">Cloud AI</button></div>
    <p id="aiPrivacy"></p>
    <label id="aiProvider">Model<input id="aiModel" autocomplete="off"></label>
    <label id="aiSecret">API key<input id="aiKey" type="password" autocomplete="off" placeholder="Cleared after each request"></label>
    <div class="aiFields"><label>Target<select id="aiTarget"></select></label><label>Section<select id="aiSection"></select></label></div>
    <label for="aiText">What should change?</label>
    <textarea rows="4" maxlength="900" id="aiText" placeholder="Add slow gold ribbons to the trees…"></textarea>
    <div class="aiLine"><button id="aiVoice">Voice typing</button><span>Ctrl + Enter to preview</span></div>
    <div id="aiExamples"></div>
    <div id="aiStatus" role="status"></div>
    <button id="aiPreview">✦ Preview changes</button>
    <div id="aiActions" hidden><button id="aiDiscard">Discard</button><button id="aiApply" class="primary">Apply to timeline</button></div>
  </div></div>`;
  document.body.append(panel);
  let mode="free",ctx,draft,old,request,undoRef;
  const prompt=$("aiText"),status=$("aiStatus"),config=$("aiModel");
  const examples=["Make the trees a spinning galaxy","Gold ribbons on the roof with smooth fades","Create a rave show","Add explosions on bass hits"];
  const settings={
    free:["","Built-in commands · No network. Add an effect or theme, or adjust existing overlay layers."],
    local:["llama3.2","Ollama on this computer · Requires a downloaded local model. Add or adjust overlays."],
    cloud:["gpt-4o-mini","OpenAI · Paid API. Preview sends your text, section timings, anonymous target IDs and overlay settings. No audio or layout files."]
  };
  function mirror(){
    $("aiTime").value=s.cursor;
    $("aiClock").textContent=clock(s.cursor)+" / "+clock(s.track.duration);
    $("aiPlay").textContent=s.playing?"Ⅱ Pause":"▶ Play";
  }
  function compare(on){
    s.audition=on?draft.programs:null;
    $("aiCompare").textContent=on?"Compare original":"Show proposal";
    $("aiNow").textContent=on?"Proposed edit":"Original";
    draw();
  }
  function clear(){
    request?.abort();request=null;
    $("aiPreview").disabled=false;
    draft=null;
    $("aiActions").hidden=true;
    $("aiCompare").disabled=true;
    $("aiCount").textContent="Your edit plan";
    $("aiRows").textContent="Preview a request to see its layers here. Your timeline stays unchanged until you apply.";
    status.textContent="";
    if(panel.open)compare(false);
  }
  function selectMode(next){
    clear();mode=next;
    for(const b of $("aiTabs").children)b.setAttribute("aria-pressed",b.dataset.m===mode);
    $("aiProvider").hidden=mode==="free";
    $("aiSecret").hidden=mode!=="cloud";
    $("aiKey").value="";
    [config.value,$("aiPrivacy").textContent]=settings[mode];
    $("aiPreview").textContent=mode==="cloud"?"Send to OpenAI & preview":mode==="local"?"Ask Ollama & preview":"✦ Preview changes";
  }
  function present(result){
    draft=result;
    $("aiRows").replaceChildren();
    $("aiCount").textContent=result.rows.length+(result.rows.length===1?" proposed layer edit":" proposed layer edits");
    for(const {clip:c,target,add} of result.rows){
      const row=document.createElement("div"),dots=document.createElement("div");
      const title=document.createElement("strong"),sub=document.createElement("span");
      title.textContent=(add?"+ ":"Edit · ")+fx[c.effect]+"  ·  "+target;
      sub.textContent=clock(c.start/40)+"–"+clock(c.end/40)+"   /   "+c.speed+"×   /   "+c.opacity+"%"+
        (c.fades?.rise?"   /   "+c.fades.rise/40+"s fade":"")+(c.hitMix?.some(Boolean)?"   /   music accents":"");
      for(const color of c.custom||palettes[c.pick]||s.cfg.tones?.[c.effect]||s.cfg.colors){
        const dot=document.createElement("i");dot.style.backgroundColor=color;dots.append(dot);
      }
      const jump=document.createElement("button");jump.textContent="▶";jump.title="Play this edit";
      jump.onclick=()=>{stop();compare(true);seek(c.start/40);play()};
      row.append(jump,title,dots,sub);$("aiRows").append(row);
    }
    $("aiCompare").disabled=false;$("aiActions").hidden=false;
    status.textContent="Preview only · Locked props are excluded.";
    stop();compare(true);
    const first=result.rows[0].clip;
    seek(Math.min(first.start+24,Math.floor((first.start+first.end)/2))/40);
  }
  async function preview(){
    clear();
    const text=prompt.value.trim(),target=$("aiTarget").value,when=$("aiSection").value;
    if(!text){status.textContent="Type a request or pick an example.";return}
    const pending=new AbortController();request=pending;
    try{
      let actions;
      if(mode==="free")actions=commands(text,ctx,target,when);
      else {
        const job=brief(text,ctx,target,when);
        if(mode==="cloud"&&!$("aiKey").value.trim())throw Error("Enter an API key to send this request.");
        status.textContent="Waiting for a lighting plan…";
        $("aiPreview").disabled=true;
        const body=JSON.stringify({mode,model:config.value.trim(),key:mode==="cloud"?$("aiKey").value.trim():"",brief:job.data});
        $("aiKey").value="";
        const response=await fetch("/assistant",{method:"POST",headers:{"X-Luma":"1"},body,signal:pending.signal});
        const data=await response.json();
        if(!response.ok)throw Error(data.error||"Could not create a plan.");
        actions=job.decode(data.actions);
      }
      if(request===pending)present(plan(actions,ctx));
    }catch(e){
      if(request===pending){clear();status.textContent=e.message;}
    }finally{if(request===pending){request=null;$("aiPreview").disabled=false;}}
  }
  $("askLuma").onclick=()=>{
    if(s.rendering||s.video)return;
    const playing=s.playing;stop();
    old={cursor:s.cursor,range:s.range,playing,solo:s.soloMode};
    s.range=null;s.soloMode=false;
    ctx=context();
    const target=$("aiTarget"),section=$("aiSection");
    target.replaceChildren(new Option("From request","auto"));
    for(const [id,name] of ctx.targets)target.add(new Option(name,id));
    if(s.selected)target.value=ctx.focus;
    section.replaceChildren(new Option("From request","auto"),new Option("Full track","all"));
    for(const c of ctx.sections)section.add(new Option(c.name+" · "+clock(c.start/40),c.id));
    $("aiTime").max=s.track.duration;
    $("aiUndo").hidden=!undoRef||s.historyStack.at(-1)!==undoRef;
    panel.showModal();s.mirror=mirror;
    selectMode("free");
    if($("briefBox").value.trim()){prompt.value=$("briefBox").value;prompt.dispatchEvent(new Event("input"))}
    prompt.focus();
  };
  panel.onclose=()=>{
    request?.abort();request=null;
    stop();s.audition=null;s.mirror=null;s.range=old.range;s.soloMode=old.solo;
    $("aiKey").value="";draft=null;seek(old.cursor);
    if(old.playing)play();
  };
  panel.onkeydown=e=>{
    e.stopPropagation();
    if((e.ctrlKey||e.metaKey)&&e.key==="Enter"){e.preventDefault();if(!request)preview()}
  };
  $("aiExit").onclick=()=>panel.close();
  $("aiTime").oninput=e=>seek(+e.target.value);
  $("aiPlay").onclick=()=>{play();draw()};
  $("aiCompare").onclick=()=>compare(!s.audition);
  $("aiPreview").onclick=preview;
  $("aiDiscard").onclick=()=>{stop();clear();seek(old.cursor);status.textContent="Discarded. No changes were saved."};
  $("aiApply").onclick=()=>{
    if(!draft)return;
    stop();s.audition=null;
    remember();undoRef=s.historyStack.at(-1);
    s.cfg.clips=draft.clips;
    update();clear();
    $("aiNow").textContent="Applied";
    $("aiUndo").hidden=false;
    status.textContent="Applied. Use Undo last edit or Ctrl+Z on the timeline.";
    prompt.value="";
  };
  $("aiUndo").onclick=()=>{
    if(undoRef&&s.historyStack.at(-1)===undoRef){
      stop();clear();stepHistory(true);status.textContent="Restored the previous timeline.";
    }
    undoRef=null;$("aiUndo").hidden=true;
  };
  for(const b of $("aiTabs").children)b.onclick=()=>selectMode(b.dataset.m);
  for(const el of [prompt,config,$("aiTarget"),$("aiSection")])el.oninput=()=>{if(request||draft)clear()};
  $("aiVoice").onclick=()=>{
    prompt.focus();status.textContent="Use your device’s dictation in the text box. Windows: Win + H. Mac: use your Dictation shortcut. Your device handles voice privacy.";
  };
  for(const example of examples){
    const b=document.createElement("button");b.textContent=example;
    b.onclick=()=>{clear();prompt.value=example;prompt.focus();if(mode==="free")preview()};
    $("aiExamples").append(b);
  }
  if(location.hash==="#ai"&&s.demo){
    $("askLuma").click();
    $("aiExamples").firstElementChild.click();
  }
}
