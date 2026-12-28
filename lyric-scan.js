import {session as s} from "./session.js";
import {$,post,stop} from "./app.js";
import {audition,stopSample} from "./sound-cues.js";
import {deepWords} from "./deep-core.js";

const themes=[
  ["Star topper",/^(treetops?|stars?|glisten|sparkle|twinkle|starlight)$/],
  ["Bell swing",/^(bells?|sleighbells?|jingle|chimes?)$/],
  ["Snowman",/^snowm[ae]n$/],
  ["Globe flurry",/^(snow|snowy|snowfall|snowflakes?|blizzard|frozen|winter)$/],
  ["Crystal bloom",/^(bright|shine|shining|glow|lightning)$/],
  ["Aurora",/^(dream|dreaming|dreams|northern)$/],
  ["Hearth",/^(fire|fireplace|candles?|flames?|hearth)$/],
  ["Heart",/^(hearts?|love|loved|valentine)$/],
  ["Gift wrap",/^(gifts?|presents?|packages?)$/],
  ["Peppermint twist",/^(dance|dancing|twist|swing)$/],
  ["Explosion",/^(boom|explode|explosion|fireworks|thunder)$/]
];
let track,rows=[],running=false;
function suggest(words){
  const list=[],last=new Map();
  for(const {word,time} of words){
    const kind=themes.find(([,pattern])=>pattern.test(word))?.[0];
    if(!kind||time<0||time>=track.duration-.25||!Number.isFinite(time))continue;
    const use=time-(last.get(kind)??-99)>12&&time-(list.findLast(r=>r.use)?.time??-99)>1.6;
    if(use)last.set(kind,time);
    list.push({word,time,kind,use});
    if(list.length>=120)break;
  }
  return list;
}
export function checkScan(){
  if(running&&s.track===track&&$("method").value==="director")throw Error("Wait for the lyric scan to finish before generating.");
}
export function scanMarks(){
  if(s.track!==track||s.silent)return [];
  return rows.filter(r=>r.use).map(r=>({start:Math.round(r.time*40),kind:r.kind}));
}
function status(){
  $("wordStatus").textContent=rows.length?rows.filter(r=>r.use).length+" of "+rows.length+" selected · Check timing by ear":"No matching words found. Try manual cues.";
}
function draw(){
  $("wordRows").replaceChildren();$("wordReview").hidden=!rows.length;
  for(const r of rows){
    const row=document.createElement("div");
    const make=(tag,label)=>{
      const item=document.createElement(tag);item.setAttribute("aria-label",label+" "+r.word);
      row.append(item);return item;
    };
    const check=make("input","Include");check.type="checkbox";check.checked=r.use;
    check.onchange=()=>{r.use=check.checked;status()};
    make("span","Word").textContent=r.word;
    const time=make("input","Seconds for");time.type="number";time.step="0.005";time.min=0;time.max=track.duration-.05;
    time.value=r.time;
    time.onchange=()=>{
      if(Number.isFinite(time.valueAsNumber))r.time=Math.min(+time.max,Math.max(0,time.valueAsNumber));
      time.value=r.time;
    };
    const select=make("select","Effect for");
    themes.forEach(([name])=>select.add(new Option(name,name)));
    select.value=r.kind;select.onchange=()=>r.kind=select.value;
    const play=make("button","Listen to");play.type="button";play.textContent="▶";
    play.onclick=()=>audition({start:r.time*40,end:(r.time+2)*40});
    $("wordRows").append(row);
  }
}
export function openScan(){
  if(track===s.track)return;
  track=s.track;rows=[];draw();
  $("wordStatus").textContent=s.analysis?.deep?.lyrics?.words?.length
    ?"Words with timing are ready from Deep analysis · Find lyric cues"
    :"Optional local Whisper setup · See User guide";
}
export function setupScan(){
  $("scanWords").onclick=async()=>{
    if(running||track!==s.track)return;
    const known=s.analysis?.deep?.lyrics?.words;
    if(known?.length){
      // Deep analysis already transcribed the separated vocals with word timing.
      rows=suggest(deepWords(s.analysis.deep));draw();status();$("wordReview").open=!!rows.length;
      return;
    }
    const clip=track;
    running=true;stop();stopSample();
    $("scanWords").disabled=true;
    $("wordStatus").textContent="Listening for words and matching their timing… This can take a few minutes.";
    try{
      const ctx=new OfflineAudioContext(1,Math.round(clip.duration*16000),16000);
      const source=ctx.createBufferSource();source.buffer=clip;source.connect(ctx.destination);source.start();
      const samples=(await ctx.startRendering()).getChannelData(0);
      const pcm=Int16Array.from(samples,v=>Math.round(Math.max(-1,Math.min(1,v))*32767));
      const words=await post("lyrics",pcm.buffer);
      if(clip!==track||s.track!==clip)return;
      rows=suggest(words);draw();status();$("wordReview").open=!!rows.length;
    }catch(e){if(clip===track)$("wordStatus").textContent=e.message}
    finally{running=false;$("scanWords").disabled=false}
  };
  $("clearCues").addEventListener("click",()=>{
    rows=[];draw();$("wordStatus").textContent="Optional local Whisper setup · See User guide";
  });
}
