import { $, clock, hitMixers, previewColor } from "./app.js";
import { session as s } from "./session.js";
import { presets, palettes, timeline } from "./engine.js";
import { categories, categoryOf, profileLabel } from "./profiles.js";
import { score, paint } from "./motion.js";
import { openBand } from "./director.js";
import { prefs, preference } from "./workbench.js";
import { stopSample } from "./sound-cues.js";

const el=(tag,text,cls)=>{
  const n=document.createElement(tag);
  if(text!=null)n.textContent=text;
  if(cls)n.className=cls;
  return n;
};
const on=(id,fn)=>$(id).addEventListener("click",fn);
const notify=(node,event="change")=>node.dispatchEvent(new Event(event,{bubbles:true}));
const set=(id,value)=>{
  const item=$(id);
  if(!item)return;
  if(item.type==="checkbox")item.checked=!!value;
  else if(item.tagName!=="SELECT"||Array.from(item.options).some(o=>o.value===String(value)))item.value=value;
  else return;
  notify(item,item.type==="range"?"input":"change");
};
const levels=["Gentle","Balanced","Expressive","High energy"];
const groupNames=["Overview","Music","Show style","Colors","Sections","Instruments","AI Director","Show rules"];
import {setupStage,stageBrief,stageFields} from "./stage-ui.js";
const fields=[...stageFields,"autoStyle","method","power","variety","contrast","freedom","themes","anticipate","followMusic","finish","parts","autoReveal","cgShape","useSounds","paletteMode","styleGrid","myRotation","favColors","favEffects","bandActive","bandDensity","cgEnergy"];
const routes=["kick","snare","bass","melody","vocals","hats"];
function profileEnergy(style){
  if(["Christmas Eve","Classic","Midnight Snow","Winter","Orchestral","Glacier","Noir"].includes(style))return 0;
  if(["Afterburn","Trance Circuit","Rave","Laser show","Signal Break"].includes(style))return 3;
  return ["Main Stage","Rock","Christmas Rock","Disco","Carnival","Synthwave","Studio"].includes(style)?2:1;
}
function applyEnergy(level){
  $("cgEnergy").value=level;
  set("freedom",level);
  set("variety",[28,50,68,84][level]);
  set("contrast",[43,65,79,91][level]);
  set("bandDensity",[0,1,1,2][level]);
}
function styleChoice(key,auto=false){
  if(!categoryOf(key))return;
  if($("showCategory").value!==categoryOf(key))set("showCategory",categoryOf(key));
  set("autoStyle",key);
  if(auto){
    applyEnergy(profileEnergy(key));
    set("power",presets[key][1]);
  }
}

// Tiny stylized LED studies. The audition below uses the actual renderer.
function study(canvas,key,t){
  const ctx=canvas.getContext("2d"),colors=palettes[presets[key][0]],v=profileEnergy(key);
  const seed=Object.keys(presets).indexOf(key);
  const time=t*(.5+v*.38);
  ctx.clearRect(0,0,240,90);
  for(let i=0;i<42;i++)for(let j=0;j<15;j++){
    const x=i/41,y=j/14,dx=x-.5,dy=y-.5;
    let z;
    if(categoryOf(key)==="Christmas"){
      const tree=(x*3)%1-.5;
      if(Math.abs(tree)>.05+y*.42){
        if((i*47+j*13)%17!==0)continue;
        z=time+y*3+i;
      }else z=y*(2+seed%3)+tree*Math.sin(time+i*.03)*2-time*.8+Math.floor(x*3)*.5;
    }else switch(seed%5){
      case 0:z=Math.hypot(dx*2.1,dy)*4-time;break;
      case 1:z=dy*3+Math.sin(x*7+time)*.8-time;break;
      case 2:z=Math.abs(dx)*6+dy*2-time;break;
      case 3:z=Math.atan2(dx,dy)*.8+Math.hypot(dx,dy)*3-time;break;
      default:z=Math.max(Math.abs(dx)*1.8,Math.abs(dy))*5-time;
    }
    const light=.1+.9*Math.pow((1+Math.cos(z*Math.PI*2))/2,2);
    ctx.globalAlpha=light;
    ctx.fillStyle=colors[Math.abs(Math.floor(z+time+4*x))%4];
    ctx.fillRect(i*5.7+1,j*6+1,4,4);
  }
  ctx.globalAlpha=1;
}
function drawMap(rows){
  const c=$("cgWave"),ctx=c.getContext("2d"),env=s.analysis.env||[];
  const n=s.masterShow.frames;
  ctx.clearRect(0,0,c.width,c.height);
  const marks=$("cgMarks");marks.replaceChildren();
  for(const [i,r] of rows.entries()){
    const colors=palettes[$("paletteMode").value==="single"?$("fixedName").textContent:r.pick]||palettes[presets[r.style||$("autoStyle").value][0]];
    const x=r.start/n*c.width,w=(r.end-r.start)/n*c.width;
    const color=colors[1]||colors[0];
    ctx.fillStyle=color;ctx.globalAlpha=.15;ctx.fillRect(x,0,w-1,c.height);
    ctx.globalAlpha=.94;ctx.fillRect(x,86,w-1,8);
    const b=el("button");
    b.dataset.index=i;b.title=r.name+" · "+clock(r.start/40)+" – "+clock(r.end/40);
    b.setAttribute("aria-label",b.title);
    b.style.left=r.start/n*100+"%";b.style.width=(r.end-r.start)/n*100+"%";
    marks.append(b);
  }
  ctx.globalAlpha=1;ctx.fillStyle="#d9e7fa";
  for(let x=0;x<c.width;x+=5){
    let amp=0;
    for(let i=Math.floor(x*env.length/c.width);i<(x+5)*env.length/c.width;i++)amp=Math.max(amp,env[i]||0);
    const h=Math.min(39,2+amp*36);
    ctx.fillRect(x,43-h,3,h*2);
  }
}

let audio,source,raf,run=0;
function stopPreview(){
  run++;cancelAnimationFrame(raf);
  if(source){source.onended=null;source.stop();source.disconnect();source=null}
  if($("cgPlayer").open)$("cgPlayer").close();
}
async function preview(api){
  stopPreview();stopSample();
  const token=run;
  $("planError").textContent="";
  $("cgPlay").disabled=true;
  try{
    if(!s.silent){audio??=new AudioContext();await audio.resume()}
    const plan=await api.preview();
    if(token!==run||!$("composer").open)return;
    const build=cfg=>score(timeline(s.track.duration,cfg,s.analysis.env),s.analysis);
    const common=build(plan);
    const canvas=$("cgScreen"),ctx=canvas.getContext("2d"),W=canvas.width,H=canvas.height;
    const view=!s.fit&&s.layout.view,sw=view?view.width:s.stage.w,sh=view?view.height:s.stage.h;
    const scale=Math.min((W-32)/Math.max(1,sw),(H-30)/Math.max(1,sh));
    const halo=el("canvas");
    halo.width=W;halo.height=H;
    const glow=halo.getContext("2d");
    const solo=s.active.some(m=>m.listen);
    const players=s.active.map(m=>{
      const settings=plan.models.find(a=>a.name===m.name)?.settings;
      const show=settings&&Object.keys(settings).length?build({...plan,...settings,clips:plan.clips}):common;
      show.local=show!==common;
      const dots=m.points.map(p=>[Math.round(W/2+((view?p.camX:p.X*sw)-sw/2)*scale),
        Math.round(H/2-((view?p.camY:p.Y*sh)-sh/2)*scale)]);
      return {m,show,dots,rgb:new Uint8ClampedArray(dots.length*3)};
    });
    const start=+$("cgSeek").value,len=Math.min(15,s.track.duration-start);
    $("cgPlayer").showModal();
    if(!s.silent){
      source=audio.createBufferSource();source.buffer=s.track;source.connect(audio.destination);
      source.start(0,start,len);
    }
    const now=()=>s.silent?performance.now()/1000:audio.currentTime;
    const epoch=now();let last=-1;
    function tick(){
      if(run!==token)return;
      const pos=start+now()-epoch;
      if(pos>=start+len){stopPreview();return}
      const frame=Math.min(common.frames-1,Math.floor(pos*40));
      if(frame!==last){
        last=frame;
        glow.clearRect(0,0,W,H);
        ctx.fillStyle="#05060d";ctx.fillRect(0,0,W,H);
        for(const {m,show,dots,rgb} of players){
          if(m.mute||solo&&!m.listen)continue;
          paint(m,frame,show,rgb);
          for(let j=0;j<dots.length;j++){
            const i=3*j;
            if(!(rgb[i]||rgb[i+1]||rgb[i+2]))continue;
            ctx.fillStyle=previewColor(rgb[i],rgb[i+1],rgb[i+2]);
            ctx.fillRect(dots[j][0]-1,dots[j][1]-1,3,3);
            glow.fillStyle=ctx.fillStyle;glow.fillRect(dots[j][0]-3,dots[j][1]-3,6,6);
          }
        }
        ctx.save();ctx.filter="blur(5px)";ctx.globalAlpha=.43;
        ctx.drawImage(halo,0,0);ctx.restore();
        $("cgPosition").textContent=clock(pos)+" / "+clock(start+len)+"  ·  "+s.active.length+" props";
      }
      raf=requestAnimationFrame(tick);
    }
    tick();
  }catch(e){stopPreview();$("planError").textContent=e.message}
  finally{$("cgPlay").disabled=false}
}
function snapshot(api){
  const controls={};
  for(const id of fields.concat(routes.map(k=>"band-"+k))){
    const node=$(id);
    if(node)controls[id]=node.type==="checkbox"?node.checked:node.value;
  }
  return {controls,palette:api.fixed(),mix:hitMixers.autoHits.read(),rules:$("rulesQuick").value};
}
function restore(api,data,withRules=true){
  if(!data?.controls)return;
  const cfg=data.controls;
  if(cfg.autoStyle)styleChoice(cfg.autoStyle);
  api.setFixed(data.palette);
  for(const [key,value] of Object.entries(cfg)){
    if(key==="cgEnergy")$("cgEnergy").value=value;
    else if(fields.includes(key)||routes.includes(key.replace(/^band-/,""))&&key.startsWith("band-"))set(key,value);
  }
  if(data.mix?.length===3)hitMixers.autoHits.set(data.mix);
  if(withRules&&data.rules)set("rulesQuick",data.rules);
  api.refresh();
}
function interpret(api){
  const text=$("cgText").value.trim().toLowerCase(),applied=[];
  if(!text){$("cgParsed").textContent="Type a direction first.";return}
  stageBrief(text,set,applied,styleChoice);
  const options=[
    [/\b(rave|dance party|edm)\b/,"Rave"],[/\b(quiet christmas|slow christmas|christmas eve)\b/,"Christmas Eve"],
    [/\b(modern christmas|christmas pop)\b/,"Modern Christmas"],[/\b(christmas rock)\b/,"Christmas Rock"],
    [/\b(christmas|traditional|holiday)\b/,"Classic"],[/\b(space|cosmic)\b/,"Cosmic"],[/\borchestral\b/,"Orchestral"],
    [/\brock\b/,"Rock"],[/\bdisco\b/,"Disco"],[/\bpop\b/,"Pop"]];
  const style=options.find(([re])=>re.test(text));
  if(style&&!text.includes("main stage")){styleChoice(style[1],true);applied.push(profileLabel(style[1]))}
  const energy=[/gentle|slow|calm|quiet|relaxed/,/balanced/,/expressive|dynamic/,/high energy|explosive|intense/].findIndex(re=>re.test(text));
  if(energy>=0){applyEnergy(energy);applied.push(levels[energy])}
  const shape=["square","star","triangle","circle","hexagon","diamond"].findIndex(k=>text.includes(k+" reveal"));
  if(/no (?:shape )?reveals/.test(text)||shape>=0){
    set("autoReveal",shape>=0);
    if(shape>=0)set("cgShape",shape===5?"diamond":121+shape);
    applied.push(shape<0?"Reveals off":$("cgShape").selectedOptions[0].text+" reveal");
  }
  if(/no (?:special )?sound effects|no glitch/.test(text)){set("useSounds",false);applied.push("Sound cues off")}
  if(/repeat (the )?themes/.test(text)){set("themes",true);applied.push("Repeat themes")}
  const targets={tree:"Trees",trees:"Trees",matrix:"Matrix",outline:"Outline",props:"Props",house:"All"};
  const aliases={kick:"kick",drums:"kick",melody:"melody",synth:"melody",bass:"bass",snare:"snare",vocals:"vocals",hats:"hats"};
  const problems=[];
  if(shape>=0&&(["Christmas Eve","Midnight Snow","Classic","Winter","Glacier","Orchestral"].includes($("autoStyle").value)||+$("freedom").value===0))
    problems.push("Reveals require an energetic profile and at least Balanced freedom");
  for(const clause of text.split(/[,.;\n]|\band\b/)){
    const instrument=clause.match(/\b(kick|drums|melody|synth|bass|snare|vocals|hats)s?\b/)?.[1];
    const prop=clause.match(/\b(trees?|matrix|outline|props|house)\b/)?.[1];
    if(!instrument||!prop)continue;
    const id="band-"+aliases[instrument];
    if(!s.analysis.deep||!$(id)||!Array.from($(id).options).some(o=>o.value===targets[prop])){
      problems.push(instrument+" needs Deep Analysis and a matching prop");continue;
    }
    set("parts",true);set("bandActive",true);set(id,targets[prop]);
    applied.push(instrument+" → "+targets[prop]);
  }
  for(const [key,palette] of [["blue","Deep space"],["gold","Royal gold"],["purple","Blacklight"],["red","Cherry frost"],["green","Holly"],["icy","First snow"]]){
    if(!new RegExp("\\b"+key+"\\b").test(text))continue;
    if(text.includes(key+" intro")||text.includes("intro in "+key)){
      const row=api.rows().find(r=>r.label==="Intro")||api.rows()[0];
      if(row){set("paletteMode","vary");row.color=palette;api.refresh();applied.push("Opening · "+palette)}
    }else if(text.includes(key+" palette")||text.includes("all "+key)){
      api.setFixed(palette);set("paletteMode","single");applied.push(palette);
    }
  }
  if(applied.length)set("method","director");
  if($("myRotation").checked||$("favEffects").checked)problems.push("Instrument accents require turning off custom rotation and favorite effects");
  $("cgParsed").textContent=(applied.length?"Applied only these settings — "+applied.join(" · "):"No settings matched. Try “gentle Christmas, gold palette” or “dance party, circle reveal”.")+" "+problems.join(". ");
}

export function setupComposer(api){
  const stage=setupStage({s,$,set,styleChoice,prefs,preference,api});
  const dialog=$("composer"),body=$("cgBody"),pages=[...body.querySelectorAll("[data-page]")];
  let page="Overview",simple=true,tour=-1,scheduled=false,selected=0,cardKey="",ticker,original,track;
  const moveGroup=(selector,id)=>{
    const node=document.querySelector(selector),anchor=document.createComment(selector);
    node.before(anchor);
    return show=>show?$(id).append(node):anchor.after(node);
  };
  const analysis=moveGroup(".deepGroup","cgAnalysis"),rules=moveGroup(".rulesGroup","cgRuleSlot");
  function go(name,basic=false){
    simple=basic;page=name;
    dialog.classList.toggle("cgBasic",basic);
    $("cgSimple").setAttribute("aria-pressed",String(basic));
    $("cgAdvanced").setAttribute("aria-pressed",String(!basic));
    $("cgNav").hidden=basic;
    pages.forEach(p=>p.hidden=p.dataset.page!==name);
    Array.from($("cgNav").children).forEach(b=>b.setAttribute("aria-current",String(b.textContent===name)));
    $(name==="Overview"?"cgColorSlot":"cgColorsPanel").append($("cgColor"));
    $(name==="Overview"?"cgSimpleBrief":"cgDirectorBrief").append($("cgBrief"));
    body.scrollTop=0;body.parentElement.scrollTop=0;
    changed();
  }
  groupNames.forEach(name=>{
    const b=el("button",name);b.onclick=()=>go(name);$("cgNav").append(b);
  });
  const steps=[
    ["Overview","Choose a style and set the energy. A profile sets starting values for brightness, motion and accents."],
    ["Music","Check the timing. Deep Analysis is optional and unlocks individual instrument assignments."],
    ["Sections","Click a section in the waveform to edit its colors, style and brightness. Leave the others on automatic."],
    ["Instruments","Assign instruments to prop groups or individual props. Choose Off to skip an instrument."],
    ["AI Director","Add optional cues and pick a reveal. Preview a section, then generate three versions and compare them in the editor."]
  ];
  function step(i){
    tour=i;const item=steps[i];$("cgTour").hidden=!item;
    if(!item){tour=-1;go("Overview",true);return}
    go(item[0]);$("cgStep").textContent=(i+1)+" / "+steps.length+"  ·  "+item[0];
    $("cgInstruction").textContent=item[1];$("cgNext").textContent=i===steps.length-1?"Finish":"Next";
  }
  on("cgHelp",()=>step(0));on("cgNext",()=>step(tour+1));on("cgSkip",()=>step(-1));
  on("cgSimple",()=>step(-1));on("cgAdvanced",()=>{if(simple)go("Overview")});on("cgMoreStyles",()=>go("Show style"));
  on("cgTimeline",()=>dialog.close());on("cgAnalyze",()=>go("Music"));on("cgStatus",()=>go("Music"));
  on("cgInterpret",()=>interpret(api));on("cgPlay",()=>preview(api));on("cgStop",stopPreview);
  $("cgPlayer").addEventListener("cancel",e=>{e.preventDefault();stopPreview()});
  dialog.addEventListener("showDirection",()=>go("AI Director"));
  dialog.addEventListener("analysisApplied",()=>{
    if(!dialog.open)return;
    const overrides=api.rows().filter(r=>r.style||r.color||r.strength||r.accents===false);
    api.loadGrid();
    for(const r of api.rows()){
      const prior=overrides.find(o=>o.start===r.start&&o.end===r.end);
      if(prior)Object.assign(r,{style:prior.style,color:prior.color,strength:prior.strength,accents:prior.accents});
    }
    if(overrides.length)$("cgFeedback").textContent="Analysis updated. Check section edits where the timing changed.";
    openBand();api.refresh();changed();
  });
  function seek(f){
    $("cgSeek").value=Math.min(s.track.duration-.025,Math.max(0,f));
    const t=+$("cgSeek").value;
    $("cgFrom").textContent=clock(t);
    $("cgHead").style.left=t/s.track.duration*100+"%";
    selected=Math.max(0,api.rows().findIndex(r=>r.end>t*40));
    const node=$("sectionList").children[selected];
    for(const row of $("sectionList").children)row.classList.toggle("cgSelected",row===node);
    $("cgEdit").textContent="Edit "+(api.rows()[selected]?.name||"section");
    $("cgPlay").textContent="▶  Preview "+Math.ceil(Math.min(15,s.track.duration-t))+" sec";
  }
  function edit(i){
    const r=api.rows()[i];if(!r)return;
    go("Sections");seek(r.start/40);
    requestAnimationFrame(()=>$("sectionList").children[i]?.scrollIntoView({block:"nearest"}));
  }
  $("cgSeek").oninput=e=>seek(+e.target.value);
  $("cgMarks").onclick=e=>{if(e.target.dataset.index!=null)edit(+e.target.dataset.index)};
  on("cgEdit",()=>edit(selected));
  $("cgEnergy").oninput=e=>{applyEnergy(+e.target.value);changed()};
  $("cgFollow").onchange=e=>{
    if(s.analysis.deep){if(e.target.checked)set("parts",true);set("bandActive",e.target.checked)}
    else set("parts",e.target.checked);
  };
  $("cgSounds").onchange=e=>{if(e.target.checked)set("method","director");set("useSounds",e.target.checked)};
  on("cgReset",()=>{
    set("styleGrid","0");
    for(const r of api.rows()){delete r.style;delete r.color;delete r.strength;delete r.accents}
    restore(api,original,false);$("cgText").value="";$("cgParsed").textContent="";
    $("cgFeedback").textContent="Opening settings restored. Section overrides cleared.";
  });
  function presetMenu(name){
    const bank=prefs.generatorPresets||{};
    const names=Object.keys(bank).sort();
    $("cgPresets").replaceChildren(...(names.length?names.map(n=>new Option(n,n)):[new Option("No saved presets","")]));
    if(names.includes(name))$("cgPresets").value=name;
    $("cgLoad").disabled=$("cgDelete").disabled=!names.length;
  }
  async function storePreset(remove){
    const name=remove?$("cgPresets").value:$("cgPresetName").value.trim();
    if(!name){$("cgFeedback").textContent="Enter a preset name.";return}
    if((remove||Object.hasOwn(prefs.generatorPresets||{},name))&&!confirm((remove?"Delete":"Replace")+" preset “"+name+"”?"))return;
    try{
      await preference({action:remove?"deleteGenerator":"saveGenerator",name,settings:remove?null:snapshot(api)});
      presetMenu(name);$("cgPresetName").value="";$("cgFeedback").textContent=remove?"Preset deleted.":"Saved for other songs. Section edits and lyrics stay with this song.";
    }catch(e){$("cgFeedback").textContent=e.message}
  }
  on("cgSave",()=>storePreset(false));on("cgDelete",()=>storePreset(true));
  on("cgLoad",()=>{
    const data=prefs.generatorPresets?.[$("cgPresets").value];
    if(!data)return;
    if(data.rules && data.rules!==$("rulesQuick").value &&
       !confirm("This preset switches Show Rules to "+data.rules+" for the editor and exports. Load the preset?"))return;
    restore(api,data);
    $("cgFeedback").textContent="Preset applied. Check instrument targets for this layout.";
  });
  for(const [name,keys] of Object.entries(categories)){
    const b=el("button",name);
    b.onclick=()=>styleChoice(keys[0],true);
    $("cgCategories").append(b);
  }
  function cards(){
    const category=$("showCategory").value;
    for(const b of $("cgCategories").children)b.setAttribute("aria-pressed",String(b.textContent===category));
    if(category!==cardKey){
      cardKey=category;$("cgCards").replaceChildren();
      for(const key of categories[category]||[]){
        const b=el("button");b.dataset.style=key;b.onclick=()=>styleChoice(key,true);
        const canvas=el("canvas");canvas.width=240;canvas.height=90;
        study(canvas,key,0);b.append(canvas,el("span",profileLabel(key)));$("cgCards").append(b);
      }
    }
    for(const b of $("cgCards").children)b.setAttribute("aria-pressed",String(b.dataset.style===$("autoStyle").value));
    $("cgDescription").textContent=$("profileHint").textContent;
  }
  function animate(){
    if(page!=="Overview"||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    for(const b of $("cgCards").children)if(b.matches(":hover,:focus,[aria-pressed=true]"))study(b.firstChild,b.dataset.style,performance.now()/1000);
  }
  function sections(){
    const rows=api.rows();
    Array.from($("sectionList").children).forEach((node,i)=>{
      const r=rows[i];if(!r||node.querySelector(".cgExtra"))return;
      const box=el("div",null,"cgExtra"),gain=el("select"),accents=el("input");
      for(const n of [65,85,100,115,135])gain.add(new Option(n+"%",n));
      gain.value=r.strength||100;gain.onchange=()=>r.strength=+gain.value;
      const label=el("label","Brightness");label.append(gain);
      const hits=el("label");accents.type="checkbox";accents.checked=r.accents!==false;
      accents.onchange=()=>r.accents=accents.checked;hits.append(accents,"Instrument accents");
      const jump=el("button","Preview here");jump.onclick=()=>{seek(r.start/40);preview(api)};
      box.append(label,hits,jump);node.append(box);
      node.addEventListener("click",e=>{if(!box.contains(e.target))seek(r.start/40)});
    });
    seek(+$("cgSeek").value);
    drawMap(rows);
    if(page==="Colors"){
      $("cgStrips").replaceChildren(...rows.map((r,i)=>{
        const b=el("button",r.name);
        const title=$("paletteMode").value==="single"?api.fixed():r.pick||presets[r.style||$("autoStyle").value][0];
        const swatches=el("span");for(const tone of palettes[title]||[]){const dot=el("i");dot.style.background=tone;swatches.append(dot)}
        b.append(swatches,el("span",title));b.onclick=()=>edit(i);return b;
      }));
    }
  }
  function refresh(){
    const deep=s.analysis.deep,ai=$("method").value==="director",cues=stage.refresh(ai);
    $("cgStatus").textContent=s.silent?"Animation":!s.song?"Demo timing":deep?"✓ Deep Analysis":"Basic timing · Analyze";
    $("cgTime").textContent=clock(s.track.duration)+"  ·  "+s.master.bpm+" BPM";
    const peaks=stage.gentle()&&ai?"Crest":"Drop";
    $("musicSummary").textContent=cues.length+" sections · "+cues.filter(r=>r.label==="Build").length+" builds · "+cues.filter(r=>r.label===peaks).length+" "+peaks.toLowerCase()+"s";
    $("cgEnergyName").textContent=levels[+$("cgEnergy").value];
    $("cgStatus").disabled=!s.song||s.silent;
    $("cgEnergyHelp").textContent=ai?"Adjust motion, variety and accents together.":"Adjust variety, dynamics and accents.";
    $("cgSounds").parentElement.title="Enabling sound cues switches generation to AI Director.";
    $("cgFollow").parentElement.lastChild.textContent=deep?"Follow instruments":"Coordinate props";
    $("cgFollow").checked=$("parts").checked&&(!deep||$("bandActive").checked);
    const candle=$("autoStyle").value==="Christmas Eve"&&!$("myRotation").checked&&!$("favEffects").checked;
    $("cgSounds").checked=ai&&$("useSounds").checked&&!candle;
    $("cgSounds").parentElement.hidden=s.silent||candle;
    const canReveal=ai&&!stage.gentle()&&!["Christmas Eve","Midnight Snow","Classic","Winter","Glacier","Orchestral"].includes($("autoStyle").value)&&+$("freedom").value>0;
    $("cgShapeLabel").hidden=!canReveal||!$("autoReveal").checked;
    $("revealOption").hidden=!canReveal;
    const custom=$("myRotation").checked||$("favEffects").checked;
    $("cgBandNote").textContent=s.silent||!s.song?"Load a song to assign instruments.":!deep?"Run Deep Analysis to choose a destination for each instrument.":custom?"Favorite effects or a custom rotation override instrument accents.":!$("parts").checked?"Enable coordinated props to use accents.":"Each accent becomes an editable clip.";
    $("cgAnalyze").hidden=!!deep||s.silent||!s.song;
    $("cgFollow").disabled=!!deep&&custom;
    $("cgPlan").replaceChildren();
    function line(k,v,target){
      const b=el("button");b.append(el("small",k),el("span",v));b.onclick=()=>go(target);$("cgPlan").append(b);
    }
    line("Generation",$("method").selectedOptions[0].text.split(" ·")[0],"AI Director");
    line("Style",profileLabel($("autoStyle").value)+" · "+$("power").value+"% brightness","Show style");
    line("Arrangement",api.rows().length+" sections · "+cues.filter(r=>r.label===peaks).length+" "+peaks.toLowerCase()+"s","Sections");
    line("Palette",$("favColors").checked?"Favorites":$("paletteMode").value==="single"?api.fixed():$("paletteMode").value==="vary"?"Vary by section":"Repeat by section type","Colors");
    const active=$("cgFollow").checked&&deep&&!custom;
    const routing=routes.filter(k=>$("band-"+k)?.value&&$("band-"+k).value!=="Off");
    line("Instruments",active?routing.length+" parts · "+$("bandDensity").selectedOptions[0].text:$("parts").checked?"Coordinated props":"Off","Instruments");
    line("Show rules",$("rulesQuick").value||"Off","Show rules");
    cards();sections();
  }
  function changed(){
    if(!dialog.open||scheduled)return;
    scheduled=true;queueMicrotask(()=>{scheduled=false;if(dialog.open)refresh()});
  }
  dialog.addEventListener("change",changed);
  dialog.addEventListener("input",e=>{if(e.target.type==="range"&&e.target.id!=="cgSeek")changed()});
  $("rulesDialog").addEventListener("close",changed);
  dialog.addEventListener("close",()=>{clearInterval(ticker);stopPreview();analysis(false);rules(false)});
  $("freedom").addEventListener("input",()=>{$("cgEnergy").value=$("freedom").value});
  $("creative").addEventListener("click",()=>{$("cgEnergy").value=$("freedom").value;changed()});
  function open(){
    analysis(true);rules(true);clearInterval(ticker);
    $("cgName").textContent=s.silent?"Silent animation":s.song?.name||"Demo track";
    $("cgSeek").max=Math.max(0,s.track.duration-.025);
    $("cgSeek").value=api.start()??s.cursor??0;
    $("cgFeedback").textContent="";$("cgParsed").textContent="";$("cgText").value="";
    $("cgTour").hidden=true;$("cgBrief").open=false;$("band").open=true;
    if(track!==s.track){
      track=s.track;
      set("method",s.master.directed?.mode||(s.silent?"quick":"director"));
      if(!s.master.directed||!s.master.sectionPlan)applyEnergy(profileEnergy($("autoStyle").value));
    }
    $("cgEnergy").value=$("freedom").value;
    if(!s.master.sectionPlan && s.song && /christmas|noel|sleigh|jingle|mistletoe|silent night/i.test(s.song.name) &&
      categoryOf($("autoStyle").value)!=="Christmas")styleChoice("Christmas Eve",true);
    stage.open();
    original=snapshot(api);
    presetMenu();go("Overview",true);ticker=setInterval(animate,95);
  }
  function customize(plan){
    const rows=api.rows();
    const at=f=>rows.find(r=>r.start<=f&&r.end>f);
    const scale=(c,r)=>{
      if(!r?.strength||r.strength===100||!c)return;
      const gain=c.params?.["Light level"]||[[0,1],[1,1]];
      c.params={...c.params,"Light level":gain.map(([x,y])=>[x,Math.min(2,y*r.strength/100)])};
    };
    let start=0;
    for(const r of plan.arrangement){scale(r.edit,at(start));start=r.end}
    plan.clips=plan.clips.filter(c=>{
      const row=at(c.start);
      if(c.lane>=21&&c.lane<=26&&row?.accents===false)return false;
      scale(c,row);return true;
    });
    return plan;
  }
  return {open,changed,customize};
}
