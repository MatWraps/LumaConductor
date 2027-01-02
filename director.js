import {setupScan,openScan,scanMarks,checkScan} from "./lyric-scan.js";
import { profiles } from "./profiles.js";
import {setupSounds,openSounds,soundLayers,impactFrames} from "./sound-cues.js";
import { session as s } from "./session.js";
import { $, info } from "./app.js";
import { presets, fx } from "./engine.js";
import { matches } from "./motion.js";
import { songMap, partCurves, HOME } from "./songmap.js";
import { follow } from "./follow.js";

let track;
const keywords=[
  [/aurora|dream/i,"Aurora"],[/crystal bloom|bright/i,"Crystal bloom"],[/snowm[ae]n|frosty/i,"Snowman"],[/snow|ice\b|frozen|winter/i,"Globe flurry"],
  [/gift|present/i,"Gift wrap"],[/bell|jingle/i,"Bell swing"],[/\bheart\b|love/i,"Heart"],
  [/hearth|fire|candle/i,"Hearth"],[/star|wishes|treetops?|glisten/i,"Star topper"],
  [/walk|dance/i,"Peppermint twist"],[/burst|explo|blast/i,"Explosion"],[/count/i,"Count"]
];
function readCues(){
  checkScan();
  const cues=[];
  for(const line of $("lyrics").value.split(/\r?\n/)){
    const kind=keywords.find(([r])=>r.test(line))?.[1];
    if(!kind)continue;
    for(const m of line.matchAll(/(?:^|\[)(\d{1,3}):([0-5]\d(?:[.]\d+)?)/g)){
      const start=Math.round((+m[1]*60 + +m[2])*40);
      if(start<s.show.frames)cues.push({start,kind});
    }
  }
  if($("lyrics").value.trim()&&!cues.length)throw Error("No matching words with timestamps in this track. Try 0:02 bells.");
  if($("method").value==="director"){
    for(const m of scanMarks())if(!cues.some(c=>Math.abs(c.start-m.start)<60))cues.push(m);
  }
  if(cues.length>180)throw Error("Use 180 or fewer timed keywords.");
  return cues.sort((a,b)=>a.start-b.start);
}
const freedomNames=["Conservative","Balanced","Expressive","Unhinged"];
const hints=[
  "Longer phrases, softer transitions and fewer layers. Keeps your timed cues.",
  "Coordinated tree entrances, returning themes and accents on the drops.",
  "Let individual props answer musical hits. Quiet openings leave more of the house dark.",
  "Faster changes, alternating prop solos, laser sweeps and shape bursts on peaks."
];
function showFreedom(){
  const control=$("freedom"), value=Number(control.value);
  control.setAttribute("aria-valuetext",freedomNames[value]);
  $("freedomValue").textContent=freedomNames[value];
  $("freedomHint").textContent=hints[value];
  document.querySelectorAll(".freedomStops button").forEach((b,i)=>b.setAttribute("aria-pressed",i===value));
}
function describe(){
  const ai=$("method").value==="director";
  $("creative").hidden=!ai;
  $("scanPanel").hidden=!ai||!s.song||s.silent;
  showFreedom();
  $("revealOption").hidden=!ai;
  $("directorNotes").hidden=$("method").value==="quick";
  $("directorHelp").textContent=ai
    ?"On this PC · Groups similar phrases by rhythm and tone to bring themes back. Find lyric cues to add effects from the words you hear."
    :"Follows musical accents, passes movement between trees and leaves space for quiet passages.";
}
export function setupDirector(){
  setupSounds();setupScan();
  $("freedom").oninput=showFreedom;
  document.querySelectorAll(".freedomStops button").forEach((b,i)=>{
    b.onclick=()=>{$("freedom").value=i;showFreedom()};
  });
  $("method").onchange=describe;

  $("clearCues").onclick=()=>{$("lyrics").value=""};
  $("cueLoad").onclick=()=>$("cueFile").click();
  $("cueFile").onchange=async e=>{
    const file=e.target.files[0];e.target.value="";
    if(!file)return;
    if(file.size>60000){$("planError").textContent="Choose a cue file under 60 KB.";return}
    $("lyrics").value=await file.text();
  };
}
export function openDirector(){
  openBand();
  if(track!==s.track){
    track=s.track;
    const choice=freedomNames.indexOf(s.master.directed?.freedom);
    $("freedom").value=choice<0?1:choice;
    $("lyrics").value=s.master.directed?.notes||"";
    $("method").value=s.master.directed?.mode||"quick";
  }

  describe();
  openSounds();openScan();
}

// Add a removable Starfall clip only in the last uninterrupted musical phrase.
export function addSparkleEnding(plan,a,frames){
  const rms=a?.rms;
  if(!rms?.length||!plan.arrangement?.length||plan.clips.length>=1190)return;
  const gaps=rests(rms);
  for(const [lo,hi] of a.deep?.silences||[])gaps.push([Math.round(lo*40),Math.round(hi*40)]);
  for(const c of plan.clips)if(c.effect===102)gaps.push([c.start,c.end]);
  let end=Math.min(frames,rms.length);
  let peak=0;
  for(const v of rms)peak=Math.max(peak,v);
  while(end&&rms[end-1]<=peak*.012)end--;
  for(const [lo,hi] of gaps.sort((a,b)=>b[1]-a[1]))if(hi>=end)end=Math.min(end,lo);
  const last=plan.arrangement.find(r=>r.end>=end);
  if(!last||last.empty||end<120)return;
  const duration=Math.max(160,Math.min(320,Math.round(12*2400/plan.bpm)));
  let start=Math.max(0,end-duration);
  for(const [,hi] of gaps)if(hi<=end)start=Math.max(start,hi);
  if(end-start<100)return;
  const average=(lo,hi)=>{
    let sum=0;
    for(let i=lo;i<hi;i++)sum+=rms[i];
    return sum/(hi-lo);
  };
  const softEnd=average(end-24,end)<.55*average(start,end-24);
  const protectedTail=plan.clips.some(c=>c.end>start&&c.start<end&&
    (c.effect>=92&&c.effect<=102||c.effect>=121&&c.effect<=127||c.params?.["Rising fill"]))||
    plan.directed?.notes?.trim()||plan.sectionPlan?.rows?.some(r=>r.end>start&&(r.style||r.color));
  // Never fade out early over music that is still playing at full strength.
  const takeover=softEnd&&!protectedTail&&!plan.follow;
  const span=end-start;
  plan.clips.push({effect:1,target:"All",lane:1+plan.clips.reduce((v,c)=>Math.max(v,c.lane),0),
    start,end,speed:1,pick:last.edit.palette||plan.palette,reverse:false,
    opacity:takeover?100:82,blend:takeover?"Replace":"Screen",
    fades:{rise:Math.round(span*.32),fall:0,curve:"smooth"},
    params:{"Twinkle only":[[0,1]],"Light level":[[0,1.3],[.32,1.3],[.62,.78],[.86,.18],[1,0]]}});
}

function rests(rms){
  if(!rms)return [];
  const spans=[];
  let peak=0;
  for(const v of rms)peak=Math.max(peak,v);
  for(let f=0;f<rms.length;){
    if(rms[f]>peak*.012){f++;continue}
    const a=f;
    while(f<rms.length&&rms[f]<=peak*.012)f++;
    if(f-a>=24)spans.push([a,f]);
  }
  return spans;
}
// On ballads a detected beat can be a subdivision. Score possible boundaries
// in seconds, keeping the beat grid intact for motion and short accents.
const lyrical = new Set(["Christmas Eve","Midnight Snow","Classic","Winter","Glacier","Orchestral"]);
function sustain(rows,style,take,level,still=false){
  if(ownSections(s) || $("styleGrid").value!=="0")return rows;
  const target=40*(still?[15,11.5,9.2,7.6]:[9,6.8,5.8,4.3])[level]*[1,1.35,.83][take];
  const a=s.analysis;
  function boundary(f){
    if(!a.rms)return 0;
    const mean=(data,start,end)=>{
      let sum=0,n=0;
      for(let i=Math.max(0,start);i<Math.min(end,data.length);i++){sum+=data[i];n++}
      return sum/Math.max(1,n);
    };
    const change=data=>Math.abs(mean(data,f-26,f-6)-mean(data,f+6,f+26));
    const floor=mean(a.rms,f-5,f+5);
    const pause=Math.max(0,1-floor/Math.max(.00001,mean(a.rms,f-34,f+34)));
    return Math.min(1,pause+.85*change(a.levels)+.4*change(a.bass)+.3*change(a.treble));
  }
  const out=[];
  for(let i=0;i<rows.length;){
    const first=rows[i],part=first.cue.part;
    if(first.verse || first.rest || part.color || part.strength || part.accents===false || !lyrical.has(part.style||style)){out.push(first);i++;continue}
    let stop=i+1;
    while(stop<rows.length){
      const r=rows[stop],p=r.cue.part;
      if(r.verse||r.rest||r.mark||p.color||p.strength||p.accents===false||p.style!==part.style||(p.style&&p!==part))break;
      stop++;
    }
    // Minimize short fragments at either end of each uninterrupted run.
    const cost=[0],from=[],strength=[];
    for(let j=i;j<stop;j++){
      strength[j-i]=boundary(rows[j].start);
      let best=Infinity;
      for(let k=j;k>=i;k--){
        // Shorter exchanges introduce the props. Settle into longer phrases after the opening.
        const early=still&&rows[k].start<Math.min(980,rows.at(-1).end*.18);
        const ratio=(rows[j].end-rows[k].start)/(target*(early?.61:1));
        if(k<j&&ratio>2.3)break;
        const score=cost[k-i]+(ratio-1)**2+4*Math.max(0,.68-ratio)**2+.24-.45*strength[k-i];
        if(score<best){best=score;from[j-i+1]=k-i}
      }
      cost.push(best);
    }
    const run=[];
    for(let end=stop-i;end>0;end=from[end])
      run.push({...rows[i+from[end]],end:rows[i+end-1].end});
    out.push(...run.reverse());
    i=stop;
  }
  return out;
}
// Compare changes in timbre and loudness across each candidate phrase boundary.
function phrases(cues,step,take,marks,gaps,level,scale=1,holdVerse=false){
  const rows=[],a=s.analysis;
  const cuts=[...marks.map(c=>c.start),...gaps.flat()].sort((x,y)=>x-y);
  const span=Math.max(32,step*scale*(step>25?4:8)*[1,2,1][take]*[2,1,1,.62][level]);
  for(const cue of cues){
    const boundaries=[...new Set([cue.start,...cuts.filter(f=>f>cue.start&&f<cue.end),cue.end])];
    for(let i=1;i<boundaries.length;i++){
      let start=boundaries[i-1],end=boundaries[i];
      const rest=gaps.some(([lo,hi])=>start>=lo&&end<=hi);
      // In Take A the verse is one visual phrase. Keep explicit cuts and
      // leave marked phrases on their normal clock for timed lyric layers.
      const verse=holdVerse&&cue.label==="Verse"&&!rest&&!cue.part.style&&
        !marks.some(m=>m.start===start);
      const count=rest||verse||cue.repeats?.length||cue.opening||cue.swells?.length?1:Math.max(1,Math.round((end-start)/span));
      const block=(end-start)/count,first=start;
      for(let j=1;j<=count;j++){
        const aim=first+j*block;
        let cut=Math.round(aim),best=-Infinity;
        if(j<count&&a.rms){
          const window=Math.floor(Math.min(block*.25,step*1.2));
          for(let f=Math.round(aim)-window;f<=aim+window;f++){
            const delta=key=>Math.abs(a[key][f-5]-a[key][f+5]);
            const weight=delta("levels")+delta("bass")*.5+delta("treble")*.5+
              .4*a.hits[0][f]+.55*a.hits[1][f]-.35*Math.abs(f-aim)/window;
            if(weight>best){best=weight;cut=f}
          }
        }
        if(j<count && a.deep)cut=alignCut(aim,start+Math.ceil(block*.4),end-Math.ceil(block*.4),step);
        rows.push({start,end:cut,rest,cue,verse,mark:marks.find(m=>m.start===start)?.kind});
        start=cut;
      }
    }
  }
  // Preserve explicit edits, note times, rests and style overrides. Automatic
  // section estimates close to a lyric can otherwise create a one-frame clip.
  const result=[];
  for(const r of rows){
    const prev=result.at(-1);
    const editable=prev&&!prev.verse&&!r.verse&&!ownSections(s)&&!r.mark&&prev.rest===r.rest&&
      $("styleGrid").value==="0"&&!prev.cue.part.color&&!r.cue.part.color&&
      prev.cue.part.style===r.cue.part.style&&prev.cue.part.strength===r.cue.part.strength&&prev.cue.part.accents===r.cue.part.accents;
    if(editable&&r.cue.label!=="Drop"&&(r.rest||prev.end-prev.start<(prev.mark?step*3:45)||
         (r.end-r.start<45&&r.cue.label!=="Drop"))){
      prev.end=r.end;
    }else result.push(r);
  }
  return result;
}

// Fit a small k-means model per track. Each phrase gets eight slices with
// loudness, bass, upper frequencies, and strongest percussion in each slice.
function cluster(rows){
  const a=s.analysis;
  if(!a.rms)return;
  const samples=rows.filter(r=>!r.rest&&r.end-r.start>12);
  if(!samples.length)return;
  for(const r of samples){
    const v=[];
    for(let j=0;j<8;j++){
      const lo=r.start+Math.floor((r.end-r.start)*j/8);
      const hi=r.start+Math.floor((r.end-r.start)*(j+1)/8);
      let volume=0,bass=0,high=0,peak=0;
      for(let f=lo;f<hi;f++){
        volume+=a.levels[f];bass+=a.bass[f];high+=a.treble[f];
        peak=Math.max(peak,a.hits[0][f],a.hits[1][f]);
      }
      v.push(volume/(hi-lo),bass/(hi-lo),high/(hi-lo),peak*.5);
    }
    r.features=v;
  }
  const distance=(a,b)=>a.reduce((sum,x,i)=>sum+(x-b[i])**2,0);
  const centers=[samples[0].features];
  const k=Math.min(7,Math.ceil(Math.sqrt(samples.length)));
  while(centers.length<k){
    const distances=samples.map(r=>Math.min(...centers.map(c=>distance(r.features,c))));
    if(Math.max(...distances)<.01)break;
    centers.push(samples[distances.indexOf(Math.max(...distances))].features);
  }
  for(let cycle=0;cycle<8;cycle++){
    for(const r of samples){
      const d=centers.map(c=>distance(r.features,c));
      r.group=d.indexOf(Math.min(...d));
    }
    centers.forEach((c,i)=>{
      const group=samples.filter(r=>r.group===i);
      if(group.length)centers[i]=c.map((_,j)=>group.reduce((v,r)=>v+r.features[j],0)/group.length);
    });
  }
}
import {genres,ownSections,soft as softGenre,stageCues,stageOptions,stageMotion,roleClip,recurringSwells,supportSolo,alignReturns,openingSwell,swellPeaks,backingLevels} from "./stage.js";
// Slow & Gentle keeps its own long candlelight phrases. Your own rotation and favorites keep the old planner too.
export const followsMusic=plan=>$("followMusic").checked&&!s.silent&&!!(s.analysis.deep||s.analysis.rms)&&
  !$("myRotation").checked&&!$("favEffects").checked&&plan.style!=="Christmas Eve";
export function followTake(plan,cues,draft,take,blocked){
  const mode=$("method").value,ai=mode==="director",o=stageOptions(s,$),step=draft.step,frames=draft.frames;
  const marks=mode==="quick"?[]:readCues();
  if(ai){
    plan.stage=o;
    cues=stageCues(plan,cues,o,$,s);
    plan.dynamics=Math.min(100,Math.round(plan.dynamics*(.57+o.response*.006)));
  }
  // The planner already sets every level from the recording. Full dynamics on top would count quiet passages twice.
  plan.dynamics=Math.round(plan.dynamics*.5);
  const freedom=ai?Number($("freedom").value):1;
  const gentle=lyrical.has(plan.style)||plan.style==="Noir"||ai&&softGenre(o.g);
  const fixed=!!ownSections(s)||$("styleGrid").value!=="0"||cues.some(c=>c.part.style||c.part.color||c.part.strength||c.part.accents===false);
  const mapAt=coarse=>songMap(s.analysis,{frames,step,offset:draft.offset||0,sections:cues,fixed,
    calm:coarse*[1,1.45,.65][take]*[1.4,1,.85,.7][freedom]*(gentle?1.25:1)});
  const gaps=[...rests(s.analysis.rms),...(s.analysis.deep?.silences||[]).map(([a,b])=>[Math.round(a*40),Math.min(frames,Math.round(b*40))])]
    .sort((a,b)=>a[0]-b[0]).reduce((out,[a,b])=>{
      if(out.length&&a<=out.at(-1)[1])out.at(-1)[1]=Math.max(out.at(-1)[1],b);else out.push([a,b]);
      return out;
    },[]);
  const active=s.analysis.deep&&$("bandActive").checked;
  // Accents switched off means no hits at all. Without Deep Analysis there is nothing to route, so the usual props are used.
  const routes=active?Object.fromEntries(instruments.map(([key])=>[key,$("band-"+key)?.value||"Off"])):s.analysis.deep?{}:HOME;
  if(mode!=="quick")plan.directed={mode,...(ai?{freedom:freedomNames[freedom]}:{}),
    notes:marks.map(m=>Math.floor(m.start/2400)+":"+((m.start%2400)/40).toFixed(3).padStart(6,"0")+" "+(m.kind==="Globe flurry"?"snow":m.kind==="Peppermint twist"?"walk":m.kind)).join("\n"),
    themes:0,rests:gaps.length};
  const look=style=>({effects:presets[style]?.[3]||plan.effects,...profiles[style]});
  const curves=partCurves(s.analysis,frames),cap=Math.min(1000,Math.floor(50000/s.active.length));
  // Very long songs get broader strokes from start to end instead of running out of layers part of the way.
  for(const coarse of [1,1.6,2.6,4.5,9,20]){
  follow(plan,{map:mapAt(coarse),coarse,curves,sections:cues,frames,step,models:s.active,take,freedom,gentle,blocked,look,marks,rests:gaps,routes,
    parts:$("parts").checked,density:active?Number($("bandDensity").value):1,impacts:(s.master.musicSections||s.analysis.map?.cues||[]).filter(q=>q.label==="Drop").map(q=>q.start),events:s.analysis.deep?.events,hits:s.analysis.hits,
    options:ai?o:{},reveal:ai&&freedom>0&&!gentle&&$("autoReveal").checked?{shape:$("cgShape").value}:null});
    if(!plan.follow.full&&plan.arrangement.length<=cap)break;
  }
  if(mode!=="quick")soundLayers(plan);
  return plan;
}
export function direct(plan,cues,draft,take){
  const o=stageOptions(s,$);
  const active=$("method").value==="director"&&!s.silent;
  const stage=active&&!$("myRotation").checked&&!$("favEffects").checked;
  const calm=active&&softGenre(o.g);
  const mode=$("method").value,marks=mode==="quick"?[]:readCues(),step=draft.step;
  let gaps=rests(s.analysis.rms);
  let opening;
  if(active){
    plan.stage=o;
    cues=stageCues(plan,cues,o,$,s);
    if(stage&&!s.master.musicSections&&!s.analysis.deep&&$("styleGrid").value==="0"&&
        ["Electronic","Rock","Pop"].includes(o.g)&&cues.every(c=>c.start===c.part.start&&c.end===c.part.end)){
      const impacts=impactFrames();
      alignReturns(cues,impacts,s.analysis,step);
      const swell=openingSwell(cues,impacts,s.analysis,step);
      if(swell&&!marks.some(m=>m.start<=swell.peak)&&!gaps.some(([lo])=>lo<=swell.peak)){
        opening=swell;
        cues[0].end=cues[1].start=swell.onset;
        cues[1].end=cues[2].start=swell.peak;
        cues[2].swellLanding=true;
      }
      if(opening||cues.some(c=>c.arrival||c.breakHit)){
        plan.stageSections=cues.map(({start,end,label})=>({start,end,label}));
        plan.sectionPlan.rows=plan.sectionPlan.rows.map((r,i)=>({...r,start:cues[i].start,end:cues[i].end}));
      }
    }
    plan.dynamics=Math.min(100,Math.round(plan.dynamics*(.57+o.response*.006)));
  }
  if(opening){
    // Keep separate timing markers, but play a single uninterrupted look.
    cues=[{...cues[0],end:opening.peak,opening},...cues.slice(2)];
    const verse=cues[1];
    if(o.response&&verse.part.accents!==false&&!marks.some(m=>m.start<verse.end))
      verse.repeats=recurringSwells(s.analysis,opening.peak,verse.end,step);
  }
  for(const m of marks.filter(m=>m.kind==="Count")){
    const until=m.start+90;
    gaps=gaps.flatMap(([a,b])=>b<=m.start||a>=until?[[a,b]]:
      [[a,m.start],[until,b]].filter(([lo,hi])=>hi-lo>=24));
  }
  const level=mode==="director"?Number($("freedom").value):1;
  const still=plan.style==="Christmas Eve"&&!$("myRotation").checked&&!$("favEffects").checked;
  const rms=s.analysis.rms;
  const ref=stage&&rms?.length?rms.slice().sort((a,b)=>a-b)[Math.floor(rms.length*.90)]:0;
  if(stage&&!still&&o.solo>20&&o.response&&$("parts").checked&&$("useSounds").checked&&
     ["Electronic","Rock","Pop"].includes(o.g)){
    for(const c of cues){
      if(c.opening||c.label!=="Break"||c.part.style||c.part.accents===false||
         marks.some(m=>m.start>=c.start&&m.start<c.end)||
         gaps.some(([a,b])=>a<c.end&&b>c.start))continue;
      const peaks=swellPeaks(s.analysis.bass,c.start,c.end,step);
      if(peaks.length&&peaks.length<=64&&peaks[0]-c.start<step*10&&c.end-peaks.at(-1)<step*10)
        c.swells=peaks;
    }
  }
  // Follow the whole quiet passage into a confirmed drop, not just the
  // last few seconds that crossed the automatic Build threshold.
  if(stage&&!still&&!calm&&o.movement>0&&$("anticipate").checked&&$("styleGrid").value==="0"){
    for(let i=0;i<cues.length;i++){
      const c=cues[i];
      if(!["Break","Build"].includes(c.label)||c.opening)continue;
      const last=c.label==="Break"&&cues[i+1]?.label==="Build"?i+1:i;
      const drop=cues[last+1];
      if(!drop||!(drop.label==="Drop"||
         (cues[last].label==="Build"&&drop.label==="Chorus")))continue;
      const length=drop.start-c.start;
      if(length<Math.max(320,step*16)||length>40*60||
         cues.slice(i,last+2).some(q=>q.part.style||q.part.accents===false)||
         marks.some(m=>m.start>=c.start&&m.start<=drop.start)||
         gaps.some(([a,b])=>a<drop.start&&b>c.start)||
         s.analysis.deep?.silences?.some(([a,b])=>a*40<drop.start&&b*40>c.start))continue;
      c.riseTo=drop.start;
      c.risePalette=drop.part.pick;
      i=last;
    }
  }
  const holdVerse=stage&&take===0&&!still&&$("styleGrid").value==="0";
  const scale=stage?genres[o.g][0]*2**((50-o.pace)/50):1;
  const rows=sustain(phrases(cues,step,take,still?[]:marks,gaps,level,scale,holdVerse),
    calm?"Orchestral":plan.style,take,level,still);
  const creative=level>=2&&!$("myRotation").checked&&!$("favEffects").checked;
  const hits=s.analysis.hits;
  const trees=s.active.filter(m=>m.role.startsWith("Tree")).sort((a,b)=>a.points[0].X-b.points[0].X);
  const leads=trees.length?trees:s.active.filter(m=>m.role!=="Outline").slice(0,8);
  const voices=leads.length?leads:s.active.slice(0,6);
  const firstLive=rows.findIndex(row=>!row.rest);
  // Budget short note layers across the song, leaving room for regular
  // prop layers, sound cues, and slower, individually timed story effects.
  let accents=Math.min(level===3?240:136,Math.max(0,1200-rows.length*(4+Math.min(trees.length,8))));
  if(mode==="director"){
    cluster(rows);
    if($("themes").checked && s.analysis.deep){
      // Require a substantial overlap before reusing a musical theme.
      const motifs=s.analysis.deep.motifs||[];
      for(const row of rows){
        if(row.rest||row.mark)continue;
        let best=(row.end-row.start)*.6;
        motifs.forEach((m,j)=>{
          if(m.occurrences.length<2)return;
          for(const [a,b] of m.occurrences){
            const span=Math.min(row.end,b*40)-Math.max(row.start,a*40);
            if(span>best){best=span;row.group=1000+j}
          }
        });
      }
    }
  }
  const baseSpeed=[1,.65,1.25][take]*[.72,1,1,1.2][level],parts=$("parts").checked;
  const counts=new Map(),seen=new Map();
  const cap=Math.min(1000,Math.floor(50000/s.active.length));
  if(rows.length>cap)throw Error("This song needs fewer cuts. Shorten the track or use Quick Generate with longer blocks.");
  plan.directed={mode,sustained:lyrical.has(plan.style),...(mode==="director"?{freedom:freedomNames[level]}:{}),notes:marks.map(m=>Math.floor(m.start/2400)+":"+((m.start%2400)/40).toFixed(3).padStart(6,"0")+" "+(m.kind==="Globe flurry"?"snow":m.kind==="Peppermint twist"?"walk":m.kind)).join("\n"),
    themes:new Set(rows.map(r=>r.group).filter(Number.isInteger)).size,rests:gaps.length};
  plan.arrangement=[];
  if(still)return candlelit(plan,rows,marks,take,level,parts);
  const motion=stageMotion(o.movement);
  let lastSweep=-Infinity;
  let lastReveal=-Infinity, revealNumber=0,leadNo=-1;
  const lastPeak=rows.findLast(r=>!r.rest&&["Chorus","Drop","Crest"].includes(r.cue.label))?.cue.origin;
  const returns=new Map();
  const motifBank=new Map();
  let carry=null;
  const pulse=Math.round(step);
  for(const [i,r] of rows.entries()){
    const {start,end,cue}=r,style=cue.part.style||plan.style;
    const beat=lyrical.has(style)&&pulse<18?pulse*2:pulse;
    const profile=profiles[style], speed=baseSpeed*(profile?.pace??1)*(calm?.74:1);
    const christmas=style==="Modern Christmas",duration=end-start;
    const index=counts.get(cue.origin)||0;counts.set(cue.origin,index+1);
    const quiet=["Intro","Break"].includes(cue.label);
    const peak=["Chorus","Drop","Crest"].includes(cue.label);
    const scenic=stage&&!cue.part.style&&!r.mark;
    const finale=peak&&cue.origin===lastPeak;
    if(!index&&!r.rest)returns.set(cue.label,1+(returns.get(cue.label)||0));
    const visit=returns.get(cue.label)||1;
    if(!r.rest)leadNo++;
    const next=rows[i+1],prev=rows[i-1];
    const key=style+"/"+cue.label+"/"+(r.group??index);
    const repeat=$("themes").checked&&seen.has(key);
    const rotation=cue.part.style?presets[style][3]:plan.effects;
    const choice=Math.floor(i*(.5+ +$("variety").value/100))+take;
    let effect=repeat?seen.get(key):rotation[choice%rotation.length];
    if(!repeat&&christmas&&!$("myRotation").checked)
      effect=(quiet?[5,67,1]:peak?[54,84,56,0]:[67,50,89,0,52])[choice%(quiet?3:peak?4:5)];
    if(profile&&!repeat&&!$("myRotation").checked&&!$("favEffects").checked){
      const sequence=quiet?profile.quiet:peak?profile.peak:rotation;
      effect=sequence[choice%sequence.length];
    }
    const phraseKey=style+"/"+cue.label+"/"+index;
    if(scenic&&calm)effect=[67,5,115,119,116,30][choice%6];
    if(scenic&&peak&&$("themes").checked){
      if(!motifBank.has(phraseKey))motifBank.set(phraseKey,effect);
      else if(!index||index%2===0)effect=motifBank.get(phraseKey);
    }
    seen.set(key,effect);
    const wordPalette={"Crystal bloom":"Royal gold",Aurora:"Polar lights","Globe flurry":"First snow",Snowman:"First snow",Hearth:"Solar flare",
      Heart:"Cherry frost","Bell swing":"Royal gold","Star topper":"Royal gold",
      "Peppermint twist":"Candy cane","Gift wrap":"Holly",Count:"Candy cane"};
    const pick=(christmas||lyrical.has(style)&&wordPalette[r.mark])&&$("paletteMode").value==="vary"&&!cue.part.color&&!$("myRotation").checked
      ? wordPalette[r.mark]||(["Aurora","Monochrome"].includes(cue.part.pick)?"First snow":cue.part.pick)||plan.palette
      :cue.part.pick||plan.palette;
    const sustained=lyrical.has(style)||calm;
    const fade=Math.min(sustained?18:scenic?7:level===0?30:quiet?23:12,Math.floor(duration/3));
    const empty=r.rest||r.mark==="Count"&&parts;
    const edit={effect,palette:pick,inherit:!cue.part.pick&&pick===plan.palette,speed:speed*(quiet?.65:1),reverse:repeat,
      fades:{rise:fade,fall:next?.rest||!next?fade:0,curve:"smooth",cross:!!prev&&!prev.rest&&!empty},
      params:{"Light level":sustained?[[0,quiet?.85:1.09],[1,cue.label==="Build"?1.32:quiet?.95:1.12]]:[[0,quiet?.32:.57],[1,cue.label==="Build"?.91:quiet?.44:.72]]}};
    plan.arrangement.push({source:i,end,edit,empty,look:style});
    if(r.rest){carry=null;continue}
    function layer(target,id,lane,opacity,at=start,to=end,blend="Screen",rate=speed,reverse=false){
      if(to<=at||!s.active.some(m=>matches(m,target)))return;
      // Let a lyric illustration finish across adjacent musical phrases.
      if(carry && id===fx.indexOf(carry.kind) && blend==="Replace"){
        const previous=carry.layers.get(target);
        if(previous?.end===start && previous.pick===pick){
          previous.end=to;
          return;
        }

      }
      const f=Math.min(fade,Math.floor((to-at)/3));
      plan.clips.push({start:at,end:to,target,effect:id,lane,opacity,speed:rate,blend,reverse,pick,
        ...(sustained?{params:{"Light level":[[0,1.3],[1,1.3]]}}:{}),
        fades:{rise:Math.min(sustained?4:6,f),fall:sustained&&next&&!next.rest?Math.min(5,f):f,curve:"smooth"}});
      if((landing||reveal)&&at===start)plan.clips.at(-1).fades.rise=0;
      if(carry && id===fx.indexOf(carry.kind) && blend==="Replace")
        carry.layers.set(target,plan.clips.at(-1));
    }
    if(r.mark)carry={kind:r.mark,layers:new Map(),until:start+Math.round(step*(step>25?4:8))};
    if(carry&&carry.until<=start)carry=null;
    const story=carry?.kind;
    // Finish the reveal at the impact. Preserve a clean entrance after a rest.
    const arrival=cue.arrival&&start===cue.start;
    const landing=(cue.swellLanding&&start===cue.start)||arrival||(cue.breakHit&&start===cue.start)||prev?.rest||(!index&&(cue.label==="Drop"||cue.label==="Chorus"&&prev?.cue.label==="Build"));
    if(stage&&!cue.part.style&&story&&effect>=50&&effect<=57){
      effect=edit.effect=67;
      edit.params["Still wash"]=[[0,1]];
    }
    if(scenic&&!story){
      if(quiet&&parts&&o.solo>20){
        effect=edit.effect=67;
        edit.reverse=false;
        edit.speed=1;
        edit.params["Still wash"]=[[0,1]];
        edit.params["Drift"]=[[0,o.movement/100]];
      }else if(r.verse||cue.repeats?.length){
        // A continuous texture behind the performers, with no midpoint reset.
        effect=edit.effect=o.movement===0?67:christmas?1:calm?5:67;
        if(!o.movement)edit.params["Still wash"]=[[0,1]];
        edit.speed=Math.max(.1,speed*(.18+.004*o.movement));
      }else effect=motion({edit,start,end,peak,quiet,build:cue.label==="Build",turn:leadNo});
      const opening=quiet||(!peak&&cue.label!=="Build");
      const floor=opening&&parts?1-o.space*.008:1;
      const grow=finale?.73+o.finale*.006:peak?Math.min(1.12,.94+.05*visit):1;
      edit.params["Light level"]=edit.params["Light level"].map(([x,v])=>[x,Math.min(1.88,v*floor*grow*(calm?1.09:1.46))]);
    }
    if(scenic&&!story&&quiet&&parts&&o.solo>20)
      edit.params["Light level"]=backingLevels(rms,ref,start,end,o.space);
    if(cue.opening){
      const t=opening.onset/opening.peak;
      edit.params["Light level"]=[[0,.38],[t,.46],[1,.98]];
    }
    if(landing){edit.fades.rise=0;edit.fades.cross=false}
    const reserve=!arrival&&cue.label!=="Drop"&&rows.slice(i+1).some(later=>
      later.start-start<40*(44-o.shapes*.36)&&(later.cue.label==="Drop"||later.cue.arrival));
    const reveal=!reserve&&start>=8*40&&o.shapes>0&&!calm&&mode==="director"&&$("autoReveal").checked&&level>0&&!story&&!index&&prev&&!prev.rest&&!prev.mark&&prev.end-prev.start>=beat&&!r.rest&&
      !(s.analysis.deep?.silences||[]).some(([a,b])=>a*40<start&&b*40>Math.max(prev.start,start-4*beat))&&
      !lyrical.has(style)&&duration>=beat*1.75&&start-lastReveal>=40*((arrival||cue.label==="Drop")?Math.max(8,26-o.shapes*.19):44-o.shapes*.36)&&
      (arrival||cue.label==="Drop"||(cue.label==="Chorus"&&(o.shapes>=50||["Build","Break"].includes(prev.cue.label)))||
       (o.shapes>=60&&cue.label==="Build"&&prev.cue.label!=="Build")||
       (o.shapes>=78&&prev.cue.label==="Chorus"&&cue.label==="Break"));
    if(reveal){
      const shapes=christmas?[122,124,125]:[121,123,124,125,122];
      const picked=$("cgShape").value;
      const diamond=picked==="diamond"||(!picked&&revealNumber%6===5);
      const id=diamond?121:Number(picked)||shapes[(revealNumber+take)%shapes.length];
      const inward=o.direction==="In"||(o.direction==="Alternate"&&revealNumber%2===1);
      revealNumber++;
      const previousBar=s.masterShow.phase ? s.analysis.deep?.downbeats?.findLast(t=>t*40<start-2) : null;
      const from=Math.max(prev.start,previousBar!=null &&
        start-previousBar*40>=beat*2 && start-previousBar*40<=beat*6
        ? Math.round(previousBar*40) : start-4*beat);
      // The rotating mask opens over the incoming palette before the downbeat.
      const sweep=plan.clips.findLastIndex(c=>c.lane===9&&c.target==="All"&&c.effect===55&&c.end===start);
      if(sweep>=0)plan.clips.splice(sweep,1);
      layer("All",effect,15,100,from,start,"Replace",edit.speed);
      if(edit.params["Still wash"])plan.clips.at(-1).params={"Still wash":[[0,1]]};
      plan.clips.at(-1).fades={rise:0,fall:0,curve:"smooth"};
      layer("All",id,16,100,from,start,"Screen",1);
      const clip=plan.clips.at(-1);
      clip.fades={rise:0,fall:0,curve:"smooth"};
      clip.params={Turns:[[0,diamond?0:o.detail*(id===122?.006:.012)]],Aspect:[[0,1.65]],
        Tilt:[[0,diamond?45:0]],Inward:[[0,+inward]],Echo:[[0,o.detail/100]]};
      edit.fades.rise=0;edit.fades.cross=false;
      lastReveal=start;
    }else if(r.mark==="Explosion"||(level>0&&!index&&cue.label==="Drop"))
      layer("All",10,8,98,start,Math.min(end,start+beat*3));
    if(cue.riseTo&&start===cue.start&&!story&&plan.clips.length<1180){
      layer("All",52,17,88,start,cue.riseTo,"Screen",1);
      const rise=plan.clips.at(-1);
      rise.pick=cue.risePalette||pick;
      rise.fades={rise:0,fall:0,curve:"smooth"};
      rise.params={"Rising fill":[[0,1]],"Single pass":[[0,1]],
        "Light level":[[0,.12],[.45,.64],[.85,1.14],[1,1.48]]};
    }
    if(!cue.riseTo&&!calm&&level>0&&!r.rest&&!story&&!(next?.cue.label==="Build"&&rows[i+2]?.cue.arrival)&&(!stage||o.movement>=20&&end-lastSweep>40*(40-o.movement*.3))&&$("anticipate").checked&&next&&next.cue.label==="Build"&&next.cue.origin!==cue.origin){
      layer("All",55,9,74,Math.max(start,end-2*beat),end);
      lastSweep=end;
    }

    if(scenic&&!story&&parts&&plan.clips.length+16<1190){
      const prior=plan.clips.length;
      const opts={...o,room:Math.max(0,1180-prior),response:s.analysis.deep&&$("bandActive").checked?0:o.response};
      const swells=cue.swells?.filter(f=>f>=start&&f<end);
      const repeats=cue.repeats?.filter(f=>f>start&&f<end);
      if(repeats?.length&&o.solo>20&&plan.clips.length+repeats.length*6<1170){
        const cast=trees.length?trees:s.active;
        const boundaries=[start,...repeats,end];
        for(let j=0;j<boundaries.length-1;j++){
          const m=cast[(j+take)%cast.length];
          const from=boundaries[j],to=boundaries[j+1];
          layer("@"+m.name,genres[o.g][1][(take+j)%genres[o.g][1].length],2,100,
            from,to,"Replace",speed*(.5+.006*o.movement),!!(j%2));
          plan.clips.at(-1).fades={rise:0,fall:0,curve:"smooth"};
        }
      }else if(swells?.length&&plan.clips.length+swells.length<1180){
        const cast=trees.length?[...trees,...s.active.filter(m=>m.role==="Matrix").slice(0,1)]:s.active;
        for(const [j,f] of swells.entries()){
          const m=cast[(j+take)%cast.length];
          const from=Math.max(start,f-Math.round(1.65*beat));
          const to=Math.min(end,f+Math.round(1.2*beat),swells[j+1]===undefined?end:swells[j+1]-Math.round(1.65*beat));
          layer("@"+m.name,m.role==="Matrix"?63:16,2+j%2,100,from,to,"Screen",.6+o.movement*.007,true);
          const c=plan.clips.at(-1);
          c.fades={rise:f-from,fall:to-f-1,curve:"smooth"};
        }
      }else roleClip({s,o:opts,row:r,trees,take,index,peak,quiet,beat,layer,speed,leadNo,landing});
      if((quiet||repeats?.length)&&o.solo>20&&s.active.length>=6){
        const leads=plan.clips.slice(prior).filter(c=>c.lane===2||c.lane===3);
        for(const [j,lead] of leads.entries()){
          const primary=s.active.find(m=>"@"+m.name===lead.target);
          if(!primary||plan.clips.length+5>=1180)continue;
          for(const [k,partner] of supportSolo(s.active,primary,leadNo+j,o.space).entries()){
            const m=partner.model;
            layer("@"+m.name,m.role==="Matrix"?61:m.role.startsWith("Tree")?80:67,
              4+k,partner.opacity,lead.start,lead.end,"Screen",Math.max(.1,lead.speed*.65),!!(k%2));
            const companion=plan.clips.at(-1);
            companion.fades={...lead.fades};
          }
        }
      }
      for(const c of plan.clips.slice(prior)){
        if(c.lane===13)c.fades.rise=0;
        const brightness=calm?1.42:1.75;
        c.params={"Light level":[[0,brightness],[1,brightness]]};
        if(cue.opening&&c.start===start&&c.end===end){
          c.fades.fall=0;
          c.params["Light level"]=[[0,.96],[opening.onset/end,1.05],[1,brightness]];
        }
      }
      if(!calm&&finale&&!index&&o.finale>48&&o.movement>15&&level>0&&!reveal&&cue.label!=="Drop"){
        layer("All",o.finale>=67?104:10,14,Math.round(32+.64*o.finale),start,Math.min(end,start+beat*2));
      }
      continue;
    }
    if(level===0&&!story){
      if(parts&&peak&&!index)layer("Trees",effect,2,64,start,end,"Screen",speed,true);
      continue;
    }
    if(!story&&creative&&level===3&&peak&&effect<103&&duration>=beat){
      const bursts=profile?.bursts??[103,108,104,110,105,112];
      const id=bursts[(i+take)%bursts.length];
      layer("All",id,13,84,start,Math.min(end,start+beat*5),"Screen",1.45,repeat);
    }
    if(!parts || (effect>=103 && effect<=112 && !story))continue;
    if(creative&&!story&&!(s.analysis.deep&&$("bandActive").checked)&&voices.length&&hits&&accents>0){
      const opening=i===firstLive&&!peak&&cue.label!=="Build";
      const feature=opening||quiet||(!peak&&cue.label!=="Build"&&i%(level===3?2:3)===0);
      const roll=level===3&&cue.label==="Build";
      if(feature||roll){
        const startHits=roll?Math.max(start,end-4*beat):start;
        const attacks=[];
        const gap=Math.max(4,Math.round(step*(level===3?.17:.24)));
        const strength=f=>Math.max(hits[0][f]*.76,hits[1][f],hits[2][f]*.86);
        for(let f=startHits;f<end;f++){
          const value=strength(f);
          if(value<.1||value<strength(f-1)||value<strength(f+1))continue;
          const last=attacks.at(-1);
          if(last&&f-last.f<gap){
            if(value>last.value)Object.assign(last,{f,value});
          }else attacks.push({f,value});
        }
        if(attacks.length>=2){
          const limit=Math.min(accents,opening?32:level===3?14:9);
          const selected=attacks.sort((a,b)=>b.value-a.value).slice(0,limit).sort((a,b)=>a.f-b.f);
          const focus=feature&&selected.length>=2;
          if(focus){
            const floor=opening?.045:quiet?.11:.23;
            edit.params["Light level"]=[[0,floor],[.72,floor],[1,quiet?.24:.44]];
          }
          let previous=-1;
          for(const [number,{f,value}] of selected.entries()){
            const band=hits[0][f]*.76>=value?0:hits[1][f]>=value?1:2;
            let lead=(band+(repeat?1:0))%voices.length;
            if(level===3&&previous===lead)lead=(lead+1+number%2)%voices.length;
            previous=lead;
            const to=Math.min(end,f+Math.round(.83*beat),selected[number+1]?.f??end);
            if(to-f<3)continue;
            const id=profile?profile.hits[band]:christmas?[52,97,96][band]:[52,18,53][band];
            layer("@"+voices[lead].name,id,10,95,f,to,"Replace",Math.min(4,step/(to-f)*1.6),repeat);
            const accent=plan.clips.at(-1);
            accent.params={"Light level":[[0,1.8],[1,1.2]]};
            accent.fades={rise:0,fall:Math.floor((to-f)*.65),curve:"smooth"};
            accents--;
          }
          if(focus)continue;
        }
      }
    }
    const storyFx=fx.indexOf(story);
    const motif=storyFx>=0&&story!=="Explosion"?storyFx:
      (profile?profile.trees:christmas?[97,83,80,96,81,74]:[16,18,25,19,79,76])[($("themes").checked?r.group??choice:choice)%6];
    const solo=quiet&&!story&&trees.length>1;
    if(trees.length<=8&&trees.length*rows.length<1100){
      const soloist=i%Math.max(1,trees.length);
      trees.forEach((tree,k)=>{
        const rank=repeat?trees.length-1-k:k;
        const offset=landing?0:story==="Count"?Math.round(Math.min(duration,step*2)*k/trees.length):Math.round(Math.min(duration*.18,step*.55)*rank/Math.max(1,trees.length-1));
        const target="@"+tree.name;
        if(solo&&k!==soloist)return;
        // The lead tree answers the outer pair. Rotate the lead on returns.
        const counter=creative&&!story&&peak&&trees.length>1&&k===soloist;
        const response=profile?profile.trees.slice(0,3):christmas?[96,97,83]:[25,79,16];
        const treeFx=story==="Count"?96:counter?response[(choice+1)%3]:motif;
        const rate=counter?speed*1.32:speed*(quiet?.68:1);
        layer(target,treeFx,2+k,story?100:94,start+offset,end,"Replace",rate,k%2===1);
      });
    }else layer("Trees",motif,2,97,start,end,"Replace");
    if(story==="Count"&&trees.length)continue;
    if(!quiet||story){
      const panel=storyFx>=0?storyFx:profile?profile.panels[+peak]:peak&&!s.silent?58:christmas?9:33;
      layer("Matrix",panel,11,87,start,end,"Replace");
      layer("Props",profile?profile.props[+repeat]:christmas?(repeat?44:43):48,12,78,start,end,"Replace");
    }
    if(r.mark==="Count"&&!trees.length)layer("All",52,1,83);
    if((peak||story==="Peppermint twist")&&index%2===0&&!(creative&&level===3&&peak&&!story))
      layer("Outline",repeat?51:50,13,72,start,Math.min(end,start+4*beat));
  }
  soundLayers(plan,opening);
  return plan;
}


// Long phrases share a single light bed. Short vocal cues never reset the scene.
function candlelit(plan,rows,marks,take,level,parts){
  plan.directed.still=true;
  const frames=rows.at(-1).end;
  const fixed=$("paletteMode").value==="single";
  const has=t=>s.active.some(m=>matches(m,t));
  const speed=[.48,.33,.59][take]*[.8,1,1.12,1.3][level];
  const treeTarget=has("Trees")?"Trees":has("Matrix")?"Matrix":"Props";
  const chapters=[[114,116,113,115,113,114,115,116,113,114,113,115],
    [113,116,114,115,113,114,115],[115,113,116,114,113,115,114,116]][take];
  const trees=s.active.filter(m=>m.role.startsWith("Tree")).sort((a,b)=>a.points[0].X-b.points[0].X);
  let phrase=0,lastChange=-Infinity;
  let look=chapters[0];
  const paletteAt=f=>plan.arrangement.find(a=>a.end>f)?.edit.palette||plan.palette;
  function add(target,effect,start,end,lane,pick,opacity,blend,rate){
    if(!has(target)||end<=start)return;
    const fade=Math.min(lane===2?58:18,Math.floor((end-start)/3));
    plan.clips.push({target,effect,start,end,lane,pick,opacity,blend,speed:rate,
      fades:{rise:fade,fall:fade,curve:"smooth"},params:{"Light level":[[0,1.24],[1,1.24]]}});
  }
  for(const [i,r] of rows.entries()){
    const {start,end,cue}=r;
    const q=(start+end)/2/frames;
    const part=cue.part,override=part.style&&part.style!==plan.style;
    const opening=start<Math.min(frames*.2,1050);
    const minHold=opening?145:Math.round([9,7,6,5][level]*40);
    if(!r.rest&&start-lastChange>=minHold){
      look=chapters[phrase++%chapters.length];
      lastChange=start;
    }
    const pick=fixed?plan.palette:part.color||(override?part.pick:null)||
      (look===115?"First snow":look===114?"Royal gold":"Champagne toast");
    const effect=override?presets[part.style][3][0]:120;
    const fade=Math.min(65,Math.floor((end-start)/3));
    const power=parts ? (opening&&phrase===3?.38:look===114?.73:.57) : .86;
    const edit={effect,palette:pick,inherit:fixed,speed,reverse:false,
      fades:{rise:fade,fall:!rows[i+1]||rows[i+1].rest?fade:0,curve:"smooth",cross:i>0&&!rows[i-1].rest&&!r.rest},
      params:{"Light level":[[0,power],[1,power]]}};
    plan.arrangement.push({source:i,end,edit,empty:r.rest,look:part.style||plan.style});
    if(!parts||r.rest||override)continue;
    // Let the outer trees answer the opening, then leave one soloist.
    if(opening&&trees.length>=3&&trees.length<=8&&(phrase===2||phrase===3)){
      const middle=Math.floor(trees.length/2);
      trees.forEach((tree,k)=>{
        if((k===middle)!==(phrase===3))return;
        const at=start+Math.round((end-start)*.22*k/trees.length);
        add("@"+tree.name,look,at,end,2+k,pick,98,"Replace",speed);
      });
      if(phrase===2)add("Props",116,start,end,11,pick,78,"Screen",.56);
      continue;
    }
    const prior=plan.clips.at(-1);
    if(!part.strength&&prior&&prior.target===treeTarget&&prior.end===start&&prior.effect===look&&prior.pick===pick){
      prior.end=end;
    }else add(treeTarget,look,start,end,2,pick,98,"Replace",speed);
  }
  let until=-1;
  for(const [i,m] of marks.entries()){
    const row=rows.find(r=>r.end>m.start);
    if(!row||row.rest||!parts)continue;
    const snow=m.kind==="Globe flurry",bell=m.kind==="Bell swing";
    const target=bell&&has("Matrix")?"Matrix":m.kind==="Crystal bloom"&&has("Props")?"Props":treeTarget;
    const id=m.kind==="Star topper"?116:snow?115:m.kind==="Count"?96:fx.indexOf(m.kind);
    if(id<0)continue;
    const nextRest=rows.find(r=>r.start>m.start&&r.rest);
    const end=Math.min(frames,nextRest?.start??frames,marks[i+1]?.start??frames,m.start+(snow?280:bell?98:155));
    if(m.start<until)continue;
    add(target,id,m.start,end,10,paletteAt(m.start),bell?86:58,"Screen",bell?.65:speed);
    until=end;
  }
  soundLayers(plan);
  return plan;
}

// Musical events become ordinary editable clips, including in Exact exports.
const instruments = [
  ["kick","Kick",HOME.kick,52],["snare","Snare",HOME.snare,48],
  ["bass","Bass",HOME.bass,62],["melody","Melody",HOME.melody,117],
  ["vocals","Vocal phrases",HOME.vocals,43],["hats","Hi-hats",HOME.hats,1]
];
export function openBand(){
  $("band").hidden=!s.analysis?.deep;
  if($("band").hidden)return;
  const saved=s.master.sectionPlan?.instruments;
  if(saved){
    $("bandActive").checked=saved.enabled!==false;
    $("bandDensity").value=["0","1","2"].includes(saved.density)?saved.density:"1";
  }
  const targets=["Off","Solo","Trees","Matrix","Outline","Props","All",
    ...s.active.map(m=>"@"+m.name)];
  for(const [key,name,preferred] of instruments){
    const id="band-"+key;
    const control=$(id) || document.createElement("select");
    const previous=saved?.targets?.[key]??control.value;
    control.id=id;
    control.style.cssText="display:block;width:100%;min-width:0;max-width:100%";
    if(!control.parentNode){
      const label=document.createElement("label");
      label.style.cssText="display:block;min-width:0";
      label.append(name,control);$("bandTargets").append(label);
    }
    const choices=targets.filter(t=>t==="Off"||t==="Solo"&&s.active.some(m=>matches(m,"Trees"))||
      s.active.some(m=>matches(m,t)));
    control.replaceChildren(...choices.map(t=>new Option(t==="Solo"?"Pass between trees":t.startsWith("@")?t.slice(1):t,t)));
    control.value=choices.includes(previous)?previous:choices.includes(preferred)?preferred:"Off";
  }
}

export function alignCut(aim,lo,hi,step){
  const bars=s.masterShow?.phase && s.analysis.deep?.downbeats;
  if(!bars?.length)return Math.round(aim);
  let closest=Math.round(aim),distance=step*2.35;
  for(const time of bars){
    const f=Math.round(time*40);
    if(f>hi)break;
    if(f>=lo&&Math.abs(f-aim)<distance){distance=Math.abs(f-aim);closest=f}
  }
  return closest;
}

export function scoreInstruments(plan,take){
  const d=s.analysis.deep;
  if(d)plan.sectionPlan.instruments={
    enabled:$("bandActive").checked,density:$("bandDensity").value,
    targets:Object.fromEntries(instruments.map(([key])=>[key,$("band-"+key)?.value||"Off"]))
  };
  if(!d||!$("parts").checked||!$("bandActive").checked||$("myRotation").checked||
      $("favEffects").checked||!plan.arrangement.length)return plan;
  // Every sound already has its own props all song in a take that follows the music.
  if(plan.follow)return plan;
  const density=Number($("bandDensity").value);
  const trees=s.active.filter(m=>matches(m,"Trees")).sort((a,b)=>a.points[0].X-b.points[0].X);
  const beat=2400/plan.bpm;
  const rows=plan.arrangement;
  const protect=(plan.directed?.sounds?.enabled?plan.directed.sounds.events||[]:[])
    .filter(e=>!e.off && !["Rise","Impact"].includes(e.kind)).map(e=>[e.start,e.end]);
  for(const [a,b] of d.silences||[])protect.push([Math.round(a*40),Math.round(b*40)]);
  for(const c of plan.clips){
    if((c.effect>=92&&c.effect<=102)||(c.effect>=121&&c.effect<=126))
      protect.push([c.start,c.end]);
  }
  const candidates=[];
  for(const [i,[key,,,id]] of instruments.entries()){
    const route=$("band-"+key)?.value||"Off";
    if(route==="Off"||route==="Solo"&&!trees.length||!route)continue;
    const notes=key==="melody", vocal=key==="vocals";
    const events=notes?(d.notes?.melody||[]).map(n=>[n.start,Math.min(1,.4+n.end-n.start),n.midi]):
      vocal?(d.vocals||[]).map(([a,b])=>[a,Math.min(1,(b-a)/1.1)]):d.events?.[key]||[];
    let last=-Infinity,ordinal=0,index=0,section=0;
    for(const [t,power,pitch] of events){
      const start=Math.round(t*40);
      while(index<rows.length && rows[index].end<=start)index++;
      const r=rows[index];
      if(!r||r.empty)continue;
      const cues=s.masterShow.sections;
      while(section<cues.length-1&&cues[section].end<=start)section++;
      const q=cues[section];
      const soft=lyrical.has(r.look||plan.style)||softGenre(plan.stage?.g);
      const peak=["Drop","Chorus","Build"].includes(q?.label);
      const sparse=soft||!peak;
      const space=(vocal?(soft?6:4):notes?(soft?4:.95):key==="bass"?2:key==="kick"?.9:1.45)*
        [1.85,1,.58][density]*[1,1.24,.9][take];
      if(start-last<beat*space || power<(notes||vocal?.56:sparse?.78:.57)-density*.055)continue;
      if(soft && !notes && !vocal && power<.9)continue;
      if(key==="bass"&&d.curves.energy.bass?.[start]<12)continue;
      if(protect.some(([a,b])=>start>=a&&start<b))continue;
      let end=Math.min(r.end,start+Math.round(beat*(vocal?2:notes?1.2:key==="bass"?.88:.58)));
      for(const [a] of protect)if(a>start)end=Math.min(end,a);
      if(end-start<4)continue;
      const target=route==="Solo"?"@"+trees[modulo((pitch??ordinal)+take,trees.length)].name:route;
      // Keep one accent vocabulary for a phrase and vary it on returns.
      const kickFx=[18,80,25,16][(section+take)%4];
      const effect=soft ? (notes?117:vocal?116:119)
        : notes ? [80,18,16][modulo((pitch??ordinal)+take,3)]
        : key==="kick" ? kickFx : id;
      const opacity=Math.round((soft?54:sparse?68:94)*power);
      const clip={target,effect,start,end,lane:21+i,pick:r.edit.palette||plan.palette,
        opacity,blend:"Screen",speed:soft?.7:1.25,reverse:ordinal%2===1,
        fades:{rise:soft?Math.min(5,Math.floor((end-start)/4)):0,fall:Math.floor((end-start)*.65),curve:"smooth"}};
      candidates.push({clip,priority:power+(genres[plan.stage?.g]?.[2].slice(0,2).includes(key)?.34:0)+(notes?.24:0)+(peak&&key==="kick"?.18:0)});
      last=start;ordinal++;
    }
  }
  // Spread the clip budget over the entire track, including the finale.
  const limit=Math.min(1500-plan.clips.length,Math.round([110,235,420][density]*(plan.stage?.response??70)/70));
  if(limit<=0)return plan;
  const windows=new Map();
  for(const item of candidates){
    const k=Math.floor(item.clip.start/(beat*4));
    if(!windows.has(k))windows.set(k,[]);
    windows.get(k).push(item);
  }
  const chosen=[];
  for(const group of windows.values()){
    group.sort((a,b)=>b.priority-a.priority);
    const seen=new Set();
    for(const item of group){
      if(seen.has(item.clip.lane))item.priority-=.14;
      seen.add(item.clip.lane);
    }
    group.sort((a,b)=>b.priority-a.priority);
    group.slice(0,[2,5,9][density]).forEach((x,i)=>chosen.push({...x,rank:i}));
  }
  chosen.sort((a,b)=>a.rank-b.rank||b.priority-a.priority);
  const clips=chosen.slice(0,limit).map(x=>x.clip).sort((a,b)=>a.start-b.start);
  const prior=new Map();
  for(const c of clips){
    const last=prior.get(c.lane);
    if(last&&last.end>c.start){
      last.end=c.start;
      last.fades.fall=Math.floor((last.end-last.start)*.65);
      last.fades.rise=Math.min(last.fades.rise,Math.floor((last.end-last.start)/4));
    }
    prior.set(c.lane,c);
    plan.clips.push(c);
  }
  return plan;
}
function modulo(x,n){return ((x%n)+n)%n}
