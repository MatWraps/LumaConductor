import {features,detect,kinds} from "./acoustics.js";
import {session as s} from "./session.js";
import {$,stop} from "./app.js";
let audio,events,preview,player;
const ids={Glitch:98,Flatline:99,Scratch:100,Echo:101,Standby:102,Silence:102,Impact:10,Rise:52};
function scan(){
  stopSample();
  events=detect(features(s.track));
  drawList();
}
export function stopSample(){
  if(preview){preview.stop();preview=null}
}
export function audition(c){
  stopSample();stop();
  player??=new AudioContext();
  player.resume();
  const source=player.createBufferSource();
  source.buffer=s.track;source.connect(player.destination);
  const at=Math.max(0,c.start/40-.5);
  source.start(0,at,c.end/40-at+.5);
  preview=source;
  source.onended=()=>{if(preview===source)preview=null};
}
function textTime(f){
  return Math.floor(f/2400)+":"+String(Math.floor(f/40)%60).padStart(2,"0");
}
function summary(){
  const count=events?.filter(c=>!c.off).length;
  $("soundStatus").textContent=events?
    count+" enabled · "+(events.length?events.slice(0,3).map(e=>textTime(e.start)+" "+e.kind).join(" · "):"No strong matches. Add a cue below."):
    "Scan to review suggestions, or generate to scan automatically.";
}
function drawList(){
  summary();
  const list=$("soundRows");list.replaceChildren();
  for(const c of events){
    function element(tag,title){
      const el=document.createElement(tag);el.title=title;el.setAttribute("aria-label",title);
      line.append(el);return el;
    }
    const line=document.createElement("div");list.append(line);
    const on=element("input","Use cue");on.type="checkbox";on.checked=!c.off;
    on.onchange=()=>{c.manual=true;c.off=!on.checked;summary()};
    const kind=element("select","Sound type");
    for(const k of kinds)kind.add(new Option(k,k));
    kind.value=c.kind;kind.onchange=()=>{c.manual=true;c.kind=kind.value;summary()};
    const start=element("input","Start in seconds"),duration=element("input","Length in seconds");
    for(const box of [start,duration]){box.type="number";box.step=".025";box.min="0";box.max=String(s.show.frames/40)}
    function update(){
      start.value=c.start/40;duration.value=(c.end-c.start)/40;
      summary();
    }
    start.onchange=()=>{c.manual=true;
      const length=c.end-c.start;
      c.start=Math.max(0,Math.min(s.show.frames-1,Math.round(+start.value*40)));
      c.end=Math.min(c.start+length,s.show.frames);update();
    };
    duration.onchange=()=>{c.manual=true;
      c.end=Math.min(s.show.frames,c.start+Math.max(1,Math.round(+duration.value*40)));update();
    };
    update();
    const listen=element("button","Listen to cue");listen.textContent="▶";listen.type="button";listen.onclick=()=>audition(c);
    const remove=element("button","Remove cue");remove.textContent="×";remove.type="button";
    remove.onclick=()=>{stopSample();events.splice(events.indexOf(c),1);drawList()};
  }
}
function visible(){
  const active=$("method").value==="director"&&!s.silent;
  $("sounds").hidden=!active;
  $("soundReview").hidden=!$("useSounds").checked;
  if(!active||!$("useSounds").checked)stopSample();
}
export function setupSounds(){
  $("method").addEventListener("change",visible);
  $("useSounds").onchange=visible;
  $("composer").addEventListener("close",stopSample);
  $("soundScan").onclick=scan;
  $("soundStop").onclick=stopSample;
  $("soundAdd").onclick=()=>{
    events??=[];
    if(events.length>=150){$("soundStatus").textContent="Remove a cue first (150 maximum).";return}
    const start=Math.min(s.show.frames-1,Math.round(s.cursor*40));
    events.push({manual:true,kind:"Glitch",start,end:Math.min(start+80,s.show.frames)});
    drawList();$("soundRows").lastChild.scrollIntoView({block:"nearest"});
  };
}
export function openSounds(){
  if(audio!==s.track){
    audio=s.track;
    const saved=s.master.directed?.sounds;
    events=Array.isArray(saved?.events)?saved.events.slice(0,150).filter(c=>c&&kinds.includes(c.kind)&&
      Number.isInteger(c.start)&&Number.isInteger(c.end)&&c.start>=0&&c.end<=s.show.frames&&c.start<c.end).map(c=>({...c})):undefined;
    $("useSounds").checked=saved?.enabled!==false;
    $("soundRows").replaceChildren();
    if(events)drawList();else summary();
  }
  visible();
}
export function impactFrames(){
  if(!$("useSounds").checked)return [];
  if(!events)scan();
  return events.filter(e=>e.kind==="Impact"&&!e.off).map(e=>e.start);
}
export function soundLayers(plan,opening){
  if(plan.directed.mode!=="director"||s.silent)return;
  const enabled=$("useSounds").checked;
  if(enabled&&!events)scan();
  plan.directed.sounds={enabled,events:structuredClone(events)};
  if(!enabled)return;
  const ends=[];
  for(const c of events.filter(e=>!e.off).sort((a,b)=>a.start-b.start)){
    if((plan.directed.still||plan.stage?.g==="Classical"||plan.stage?.g==="Acoustic")&&!c.manual)continue;
    const {start,end,kind}=c;
    // A take that follows the music has its own hits. Only silences and cues you set yourself go on top.
    if(plan.follow&&!c.manual&&kind!=="Silence")continue;
    if(opening&&!c.manual&&kind==="Impact"&&start===opening.onset)continue;
    let lane=14;while(ends[lane]>start)lane++;
    ends[lane]=end;
    const silent=kind==="Silence",hit=kind==="Impact"||kind==="Rise";
    const pick=plan.arrangement.find(r=>r.end>start)?.edit?.palette||plan.palette;
    const edge=Math.min(Math.floor((end-start)/4),kind==="Glitch"?5:2);
    plan.clips.push({start,end,effect:ids[kind],target:"All",lane,pick,
      speed:1,opacity:hit?({Conservative:48,Balanced:79,Expressive:85,Unhinged:96}[plan.directed.freedom]??79):100,blend:hit?"Screen":"Replace",
      fades:{rise:silent||kind==="Impact"?0:edge,fall:silent?0:edge,curve:"smooth"},
      ...(silent?{params:{"Light level":[[0,0],[1,0]]}}:{})});
  }
}
