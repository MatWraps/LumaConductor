import {genres,occasions,knobs,classify,ownSections,stageOptions,soft} from "./stage.js";
import {palettes} from "./engine.js";
export const stageFields=["sgSparkle","sgGenre","sgOccasion","sgDirection","sgProfile",...Object.keys(knobs).map(k=>"sg"+k)];
const clamp=x=>Math.max(0,Math.min(100,Math.round(x)));
export function stageBrief(text,set,applied,style){
  const apply=(id,v)=>{set(id,v);applied.push(v)};
  if(text.includes("main stage")){style("Main Stage",true);apply("method","director");applied.push("Main Stage")}
  for(const g of Object.keys(genres))if(new RegExp("\\b"+g.split(" ")[0].toLowerCase()+"\\b").test(text))apply("sgGenre",g);
  if(/\b(edm|trance)\b/.test(text))apply("sgGenre","Electronic");
  for(const o of Object.keys(occasions))if(text.includes(o.toLowerCase()))apply("sgOccasion",o);
  if(/inward|contracting/.test(text))apply("sgDirection","In");
  if(/outward|expanding/.test(text))apply("sgDirection","Out");
  for(const [re,id,v,label] of [[/less movement|fewer sweeps/,"movement",12,"Less movement"],[/more movement/,"movement",78,"More movement"],[/more (?:house )?shapes/,"shapes",86,"Frequent shapes"],[/more (?:negative |dark )?space/,"space",82,"Selective lighting"],[/prop independence|more solos/,"solo",90,"More soloists"],[/fewer changes|longer phrases/,"pace",18,"Long phrases"],[/big finale/,"finale",95,"Big finale"]]){
    if(re.test(text)){set("sg"+id,v);applied.push(label);if(id==="shapes")set("autoReveal",true)}
  }
}
export function xsq(text){
  if(/<!DOCTYPE/i.test(text))throw Error("Use an XSQ without a document type.");
  const doc=new DOMParser().parseFromString(text,"application/xml");
  if(!doc.querySelector("xsequence > ElementEffects")||doc.querySelector("parsererror"))throw Error("Invalid XSQ.");
  const models=[...doc.querySelectorAll('ElementEffects > Element[type="model"]')];
  const starts=new Map(),colors=new Set(),dur=[],sections=[];
  let count=0,shape=0,highest=0;
  for(const model of models){
    const at=new Set();
    for(const e of model.querySelectorAll("Effect")){
      const a=+e.getAttribute("startTime"),b=+e.getAttribute("endTime");
      if(!(b>a&&a>=0))continue;
      highest=Math.max(highest,b);at.add(a);count++;
      if(/shape|shock|explosion|ripple/i.test(e.getAttribute("name")))shape++;
      colors.add(e.getAttribute("palette"));
      if(b-a>180)dur.push(b-a);
    }
    for(const a of at)starts.set(a,(starts.get(a)||0)+1);
  }
  if(!count)throw Error("The XSQ contains no timed model effects.");
  for(const tr of doc.querySelectorAll('ElementEffects > Element[type="timing"]')){
    if(/looks|phrases|scenes|sections/i.test(tr.getAttribute("name")))
      for(const e of tr.querySelectorAll("Effect")){
        const len=+e.getAttribute("endTime")-Number(e.getAttribute("startTime"));
        if(len>180)sections.push(len);
      }
  }
  const lengths=(sections.length?sections:dur).sort((a,b)=>a-b);
  const hold=(lengths[Math.floor(lengths.length/2)]||200)/1000;
  const result={pace:clamp(90-9*hold),hold,models:models.length,count,
    solo:clamp(100*(1-[...starts.values()].reduce((a,b)=>a+b,0)/(starts.size*models.length)))};
  if(colors.size>1)result.color=clamp(60000*colors.size/highest*15);
  if(shape)result.shapes=clamp(1000*shape/count);
  return result;
}
function closest(hues){
  if(!hues?.length)return null;
  const dist=(a,b)=>Math.min(Math.abs(a-b),360-Math.abs(a-b));
  const rank=Object.entries(palettes).map(([name,list])=>{
    const hh=list.map(hex=>{
      const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
      if(Math.max(r,g,b)-Math.min(r,g,b)<35)return null;
      return (Math.atan2(Math.sqrt(3)*(g-b),2*r-g-b)*180/Math.PI+360)%360;
    }).filter(v=>v!=null);
    return [name,hues.reduce((s,h,i)=>s+Math.min(180,...hh.map(t=>dist(t,h)))/(i+1),0)];
  });
  return rank.sort((a,b)=>a[1]-b[1])[0][0];
}
export function setupStage({s,$,set,styleChoice,prefs,preference,api}){
  const genre=$("sgGenre"),occasion=$("sgOccasion"),profile=$("sgProfile"),status=$("sgStatus");
  for(const key of ["Auto",...Object.keys(genres)])genre.add(new Option(key,key));
  for(const key of Object.keys(occasions))occasion.add(new Option(key,key));
  for(const [k,[title,min,max,val]] of Object.entries(knobs)){
    const label=document.createElement("label");
    label.innerHTML=title+' <output></output><input type="range" min="0" max="100" id="sg'+k+'" value="'+val+'"><small>'+min+' → '+max+'</small>';
    $("sgDials").append(label);
    const slider=$("sg"+k);
    slider.oninput=()=>label.querySelector("output").textContent=slider.value;
    slider.oninput();
  }
  let pending,track;
  const describe=p=>[p?.models&&p.models+" XSQ models",p?.hold&&p.hold+" s median cue",
    p?.coverage!=null&&p.coverage+"% lit",p?.brightness!=null&&p.brightness+"% average output",
    p?.sync!=null&&p.sync+"% accents near hits",p?.palette&&"Suggested palette · "+p.palette].filter(Boolean).join(" · ");
  function menu(name){
    profile.replaceChildren(new Option("Select a reference",""),...Object.keys(prefs.references||{}).map(k=>new Option(k,k)));
    profile.value=name||"";profile.onchange();
  }
  profile.onchange=()=>{
    $("sgUsePalette").disabled=!prefs.references?.[profile.value]?.palette;
    $("sgApply").disabled=$("sgRemove").disabled=!profile.value;
    status.textContent=describe(prefs.references?.[profile.value]);
  };
  $("sgBrowse").onclick=()=>$("sgFiles").click();
  $("sgFiles").onchange=async e=>{
    const files=[...e.target.files];e.target.value="";
    if(!files.length)return;
    pending=null;$("sgSave").disabled=true;$("sgBrowse").disabled=true;
    status.textContent="Reading local reference…";
    const source=s.track;
    try{
      const xml=files.find(f=>/\.xsq$/i.test(f.name)),pixels=files.find(f=>/\.fseq$/i.test(f.name));
      const stem=f=>f.name.replace(/\.[^.]+$/,"");
      if(files.length!==Number(!!xml)+Number(!!pixels)||xml&&pixels&&stem(xml).toLowerCase()!==stem(pixels).toLowerCase())throw Error("Select one XSQ or FSEQ, or two files with the same name.");
      if(xml?.size>24000000)throw Error("Choose an XSQ below 24 MB.");
      const p=xml?xsq(await xml.text()):{};
      if(pixels){
        const resp=await fetch("/reference",{method:"POST",headers:{"X-Luma":"1"},body:pixels});
        const data=await resp.json();
        if(!resp.ok)throw Error(data.error);
        const {attacks,hues,...values}=data;
        Object.assign(p,values,{palette:closest(hues)});
        if(s.song&&Math.abs(s.track.duration-data.duration/1000)<.25&&s.analysis.hits&&attacks.length){
          const near=attacks.filter(ms=>s.analysis.hits.some(a=>{
            const f=Math.round(ms/25);
            return a.subarray(Math.max(0,f-4),f+4).some(v=>v>.32);
          }));
          p.sync=clamp(100*near.length/attacks.length);
          p.response=clamp((p.response+p.sync)/2);
        }
      }
      if(source!==s.track)throw Error("The track changed. Select the files again.");
      pending=p;$("sgName").value=stem(files[0]).slice(0,52);
      status.textContent=describe(p);$("sgSave").disabled=false;
    }catch(err){status.textContent=err.message}
    finally{$("sgBrowse").disabled=false}
  };
  $("sgSave").onclick=async()=>{
    const name=$("sgName").value.trim();if(!pending)return;
    if(Object.hasOwn(prefs.references||{},name)&&!confirm("Replace the saved measurements for "+name+"?"))return;
    try{await preference({action:"saveReference",name,settings:pending});menu(name);$("sgSave").disabled=true;status.textContent+=" · Saved. Select Apply to use it."}
    catch(e){status.textContent=e.message}
  };
  $("sgRemove").onclick=async()=>{
    if(!profile.value||!confirm("Remove these saved measurements? Your files will stay in place."))return;
    try{await preference({action:"deleteReference",name:profile.value});menu()}catch(e){status.textContent=e.message}
  };
  $("sgApply").onclick=()=>{
    const p=prefs.references?.[profile.value];if(!p)return;
    set("method","director");
    for(const k of Object.keys(knobs))if(Number.isFinite(p[k]))set("sg"+k,p[k]);
    if(p.power)set("power",p.power);
    if(p.palette&&palettes[p.palette]&&$("sgUsePalette").checked){
      api.setFixed(p.palette);set("paletteMode","single");
    }
    status.textContent="Applied to AI Director. "+describe(p);
  };
  $("sgMain").onclick=()=>{
    styleChoice("Main Stage",true);set("method","director");set("parts",true);set("autoReveal",true);set("themes",true);
    for(const [k,v] of Object.entries(knobs))set("sg"+k,v[3]);
  };
  for(const id of ["sgOccasion","sgGenre","method","favColors"]){
    $(id).addEventListener("change",()=>{if($("composer").open)api.refresh()});
  }
  $("sgcolor").addEventListener("input",()=>{if($("composer").open)api.refresh()});
  const read=()=>stageOptions(s,$);
  return {
    open(){
      if(track===s.track)return;
      track=s.track;pending=null;$("sgSave").disabled=true;$("sgLearn").open=false;
      const prior=s.master.stage||{};
      genre.value=Object.hasOwn(genres,prior.genre)?prior.genre:"Auto";
      occasion.value=Object.hasOwn(occasions,prior.occasion)?prior.occasion:"General";
      $("sgSparkle").checked=prior.sparkle!==false;
      $("sgDirection").value=prior.direction||"Alternate";
      for(const [k,v] of Object.entries(knobs))set("sg"+k,prior[k]??v[3]);
      menu(prior.reference);api.refresh();
    },
    gentle:()=>soft(read().g),
    refresh(ai){
      const o=read();
      $("sgAdvanced").hidden=!ai||s.silent;$("sgBasics").hidden=!!s.silent;
      $("sgDetected").textContent=ai?(o.genre==="Auto"?"Suggested · ":"")+o.g+" · "+genres[o.g][2].slice(0,2).join(" + ")+(soft(o.g)?" · sustained peaks, no automatic glitches":""):"Choose AI Director to use genre and occasion.";
      return ai?classify(s.master.musicSections||s.analysis.map?.cues||s.masterShow.sections,o.g,ownSections(s)):s.masterShow.sections;
    }
  };
}
