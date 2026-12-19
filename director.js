import {setupScan,openScan,scanMarks,checkScan} from "./lyric-scan.js";
import { profiles } from "./profiles.js";
import {setupSounds,openSounds,soundLayers} from "./sound-cues.js";
import { session as s } from "./session.js";
import { $, info } from "./app.js";
import { presets, fx } from "./engine.js";
import { matches } from "./motion.js";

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
  if(s.master.musicSections || $("styleGrid").value!=="0")return rows;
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
    if(first.rest || part.color || !lyrical.has(part.style||style)){out.push(first);i++;continue}
    let stop=i+1;
    while(stop<rows.length){
      const r=rows[stop],p=r.cue.part;
      if(r.rest||r.mark||p.color||p.style!==part.style||(p.style&&p!==part))break;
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
function phrases(cues,step,take,marks,gaps,level){
  const rows=[],a=s.analysis;
  const cuts=[...marks.map(c=>c.start),...gaps.flat()].sort((x,y)=>x-y);
  const span=Math.max(32,step*(step>25?4:8)*[1,2,1][take]*[2,1,1,.62][level]);
  for(const cue of cues){
    const boundaries=[...new Set([cue.start,...cuts.filter(f=>f>cue.start&&f<cue.end),cue.end])];
    for(let i=1;i<boundaries.length;i++){
      let start=boundaries[i-1],end=boundaries[i];
      const rest=gaps.some(([lo,hi])=>start>=lo&&end<=hi);
      const count=rest?1:Math.max(1,Math.round((end-start)/span));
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
        rows.push({start,end:cut,rest,cue,mark:marks.find(m=>m.start===start)?.kind});
        start=cut;
      }
    }
  }
  // Preserve explicit edits, note times, rests and style overrides. Automatic
  // section estimates close to a lyric can otherwise create a one-frame clip.
  const result=[];
  for(const r of rows){
    const prev=result.at(-1);
    const editable=prev&&!s.master.musicSections&&!r.mark&&prev.rest===r.rest&&
      $("styleGrid").value==="0"&&!prev.cue.part.color&&!r.cue.part.color&&
      prev.cue.part.style===r.cue.part.style;
    if(editable&&(r.rest||prev.end-prev.start<(prev.mark?step*3:45)||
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
export function direct(plan,cues,draft,take){
  const mode=$("method").value,marks=mode==="quick"?[]:readCues(),step=draft.step;
  let gaps=rests(s.analysis.rms);
  for(const m of marks.filter(m=>m.kind==="Count")){
    const until=m.start+90;
    gaps=gaps.flatMap(([a,b])=>b<=m.start||a>=until?[[a,b]]:
      [[a,m.start],[until,b]].filter(([lo,hi])=>hi-lo>=24));
  }
  const level=mode==="director"?Number($("freedom").value):1;
  const still=plan.style==="Christmas Eve"&&!$("myRotation").checked&&!$("favEffects").checked;
  const rows=sustain(phrases(cues,step,take,still?[]:marks,gaps,level),plan.style,take,level,still);
  const creative=level>=2&&!$("myRotation").checked&&!$("favEffects").checked;
  const hits=s.analysis.hits;
  const trees=s.active.filter(m=>m.role.startsWith("Tree")).sort((a,b)=>a.points[0].X-b.points[0].X);
  const leads=trees.length?trees:s.active.filter(m=>m.role!=="Outline").slice(0,8);
  const voices=leads.length?leads:s.active.slice(0,6);
  const firstLive=rows.findIndex(row=>!row.rest);
  // Budget short note layers across the song, leaving room for regular
  // prop layers, sound cues, and slower, individually timed story effects.
  let accents=Math.min(level===3?240:136,Math.max(0,1200-rows.length*(4+Math.min(trees.length,8))));
  if(mode==="director")cluster(rows);
  const baseSpeed=[1,.65,1.25][take]*[.72,1,1,1.2][level],parts=$("parts").checked;
  const counts=new Map(),seen=new Map();
  const cap=Math.min(1000,Math.floor(50000/s.active.length));
  if(rows.length>cap)throw Error("This song needs fewer cuts. Shorten the track or use Quick Generate with longer blocks.");
  plan.directed={mode,sustained:lyrical.has(plan.style),...(mode==="director"?{freedom:freedomNames[level]}:{}),notes:marks.map(m=>Math.floor(m.start/2400)+":"+((m.start%2400)/40).toFixed(3).padStart(6,"0")+" "+(m.kind==="Globe flurry"?"snow":m.kind==="Peppermint twist"?"walk":m.kind)).join("\n"),
    themes:new Set(rows.map(r=>r.group).filter(Number.isInteger)).size,rests:gaps.length};
  plan.arrangement=[];
  if(still)return candlelit(plan,rows,marks,take,level,parts);
  let lastReveal=-Infinity, revealNumber=0;
  let carry=null;
  const pulse=Math.round(step);
  for(const [i,r] of rows.entries()){
    const {start,end,cue}=r,style=cue.part.style||plan.style;
    const beat=lyrical.has(style)&&pulse<18?pulse*2:pulse;
    const profile=profiles[style], speed=baseSpeed*(profile?.pace??1);
    const christmas=style==="Modern Christmas",duration=end-start;
    const index=counts.get(cue.origin)||0;counts.set(cue.origin,index+1);
    const quiet=["Intro","Break"].includes(cue.label);
    const peak=["Chorus","Drop"].includes(cue.label);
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
    seen.set(key,effect);
    const wordPalette={"Crystal bloom":"Royal gold",Aurora:"Polar lights","Globe flurry":"First snow",Snowman:"First snow",Hearth:"Solar flare",
      Heart:"Cherry frost","Bell swing":"Royal gold","Star topper":"Royal gold",
      "Peppermint twist":"Candy cane","Gift wrap":"Holly",Count:"Candy cane"};
    const pick=(christmas||lyrical.has(style)&&wordPalette[r.mark])&&$("paletteMode").value==="vary"&&!cue.part.color&&!$("myRotation").checked
      ? wordPalette[r.mark]||(["Aurora","Monochrome"].includes(cue.part.pick)?"First snow":cue.part.pick)||plan.palette
      :cue.part.pick||plan.palette;
    const sustained=lyrical.has(style);
    const fade=Math.min(sustained?18:level===0?30:quiet?23:12,Math.floor(duration/3));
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
      if(carry && id===fx.indexOf(carry.kind) && blend==="Replace")
        carry.layers.set(target,plan.clips.at(-1));
    }
    if(r.mark)carry={kind:r.mark,layers:new Map(),until:start+Math.round(step*(step>25?4:8))};
    if(carry&&carry.until<=start)carry=null;
    const story=carry?.kind;
    // Let the new scene emerge on the first strong downbeat after a lift.
    const reveal=mode==="director"&&$("autoReveal").checked&&level>0&&!story&&!index&&prev&&
      !lyrical.has(style)&&duration>=beat*2&&start-lastReveal>=40*24&&
      (cue.label==="Drop"||(cue.label==="Chorus"&&["Build","Break"].includes(prev.cue.label)));
    if(reveal){
      const shapes=christmas?[122,124,125]:[121,123,124,125,122];
      const id=shapes[(revealNumber++ + take)%shapes.length];
      layer("All",id,14,100,start,Math.min(end,start+beat*4),"Screen",1);
      const clip=plan.clips.at(-1);
      delete clip.fades;
      clip.params={Turns:[[0,id===122?.4:.8]],Aspect:[[0,1.65]]};
      lastReveal=start;
    }else if(r.mark==="Explosion"||(level>0&&!index&&cue.label==="Drop"))
      layer("All",10,8,98,start,Math.min(end,start+beat*3));
    if(level>0&&$("anticipate").checked&&next&&["Build","Drop"].includes(next.cue.label)&&next.cue.origin!==cue.origin)
      layer("All",55,9,74,Math.max(start,end-3*beat),end);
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
    if(creative&&!story&&voices.length&&hits&&accents>0){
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
        const offset=story==="Count"?Math.round(Math.min(duration,step*2)*k/trees.length):Math.round(Math.min(duration*.18,step*.55)*rank/Math.max(1,trees.length-1));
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
  soundLayers(plan);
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
    if(prior&&prior.target===treeTarget&&prior.end===start&&prior.effect===look&&prior.pick===pick){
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
