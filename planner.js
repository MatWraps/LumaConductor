import {session as s} from "./session.js";
import {fx,palettes,timeline} from "./engine.js";
import {matches,score} from "./motion.js";
import {roles} from "./studio.js";
import {validateTrack} from "./timeline.js";

const colors = {
  red:"#ff142e",orange:"#ff771c",gold:"#ffbb32",yellow:"#ffee38",green:"#13ed6b",
  cyan:"#22eeff",teal:"#12c5b5",blue:"#2672ff",purple:"#9736ff",violet:"#8061ff",
  pink:"#ff47cd",white:"#fffaff",silver:"#bcc9ea",magenta:"#ff26ef"
};
const recipes = [
  [/rave|edm|festival|energetic/i,["Lasers","Prism tunnel","Bass bloom","Explosion"],"Acid wash",1.45],
  [/galaxy|cosmic|outer space|space show|galactic/i,["Vortex","Starfall","Orbit rings","Meteors"],"Deep space",0.8],
  [/christmas|traditional|holiday/i,["Ribbons","Snow","Pinwheel","Starfall"],"Candy cane",0.65],
  [/elegant|classy|gentle|calm/i,["Aurora","Silk","Starfall","Orbit"],"First snow",0.5],
];
const aliases = [
  [/\b(sparkles?|twinkles?|stars)\b/,"Starfall"],[/explosions?|burst from the (middle|center)/,"Explosion"],
  [/snowfall|snowflakes? falling/,"Snow"],[/vu meter/,"VU bars"],[/spirals?/,"Double helix"],
  [/sweep(s)?\b/,"Sweep right"],[/firework/,"Fireworks"],[/aurora/,"Aurora"]
];
const word=(text,x)=>(" "+text.replace(/[^\p{L}\p{N}]+/gu," ")+" ").includes(" "+x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ")+" ");
function effectOf(q){
  return [...fx].sort((a,b)=>b.length-a.length).find(x=>word(q,x)||word(q,x+"s")||(x.endsWith("s")&&word(q,x.slice(0,-1))))
    ||aliases.find(([r])=>r.test(q))?.[1];
}
export function context(){
  const targets=new Map([["All","Whole display"]]);
  for(const r of roles.slice(1))if(s.active.some(m=>matches(m,r)))targets.set(r,r);
  for(const m of s.active)targets.set("@"+m.name,m.name);
  const counts={};
  const sections=s.masterShow.sections.map((c,i)=>({...c,id:"S"+(i+1),
    name:c.label+" "+(counts[c.label]=(counts[c.label]||0)+1)}));
  return {targets,sections,focus:s.selected?"@"+s.selected.name:"All"};
}
function resolveTarget(q,ctx){
  const name=[...s.active].sort((a,b)=>b.name.length-a.name.length).find(m=>word(q,m.name));
  if(name)return "@"+name.name;
  const key=[[/\b(360|180)\b/,"Tree "+q.match(/\b(360|180)\b/)?.[0]],[/\b(trees?|firs?)\b/,"Trees"],
    [/matrix|matrices|panels?/,"Matrix"],[/snowflakes?/,"Snowflake"],[/coro/,"Coro"],
    [/roof|eaves/,"roof"],[/outline/,"Outline"],[/whole (show|house|display)|everywhere|all props/,"All"]].find(([r])=>r.test(q))?.[1];
  if(key==="roof"){
    const roofs=s.active.filter(m=>/roof|eave/i.test(m.name));
    if(roofs.length===1)return "@"+roofs[0].name;
    throw Error("Choose the roof prop in Target so I know which one to use.");
  }
  if(key&&!ctx.targets.has(key))throw Error("No matching props in this layout. Choose a target above.");
  return key||ctx.focus;
}
function intervals(q,ctx,when){
  if(when!=="auto")return [when];
  const match=q.match(/\b(?:(first|second|third|last) )?(intro|verse|build|drop|chorus|break|unmarked)(?:es|s)?(?:\s+(\d+))?\b/);
  if(!match)return ["all"];
  const list=ctx.sections.filter(c=>c.label.toLowerCase()===match[2]);
  const n=match[3]?Number(match[3]):({first:1,second:2,third:3,last:list.length})[match[1]];
  const rows=n===undefined?list:[list[n-1]].filter(Boolean);
  if(!rows.length)throw Error("I couldn't find that section. Pick a time range in the section menu.");
  return rows.map(c=>c.id);
}
const hitOf=q=>/snare|midrange/.test(q)?"mid":/bass|kick/.test(q)?"bass":/treble|hi.hat/.test(q)?"treble":"none";
function changes(q){
  const v=q.match(/(\d+(?:\.\d+)?)\s*(?:x|×)/), percent=q.match(/(\d+)\s*%/);
  const speed=v?+v[1]:/slow|half speed|slower/.test(q)?(percent?1-percent[1]/100:0.5):/faster|double speed|speed up/.test(q)?(percent?1+percent[1]/100:2):undefined;
  const palette=Object.keys(palettes).sort((a,b)=>b.length-a.length).find(k=>word(q,k));
  const picked=[...q.matchAll(/\b(red|orange|gold|yellow|green|cyan|teal|blue|purple|violet|pink|white|silver|magenta)\b/g)].map(m=>colors[m[1]]);
  const custom=!palette&&picked.length?Array.from({length:5},(_,i)=>picked[i%picked.length]):undefined;
  const fade=/fade|smooth/.test(q)?Number(q.match(/(\d+(?:\.\d+)?)\s*(?:s\b|sec)/)?.[1]||1):undefined;
  return {speed,palette,custom,fade,hit:hitOf(q)};
}
export function commands(text,ctx,target,when){
  const q=text.toLowerCase().trim();
  if(/\b(delete|remove|erase|except|avoid|don't|without|exclude|not)\b/.test(q))
    throw Error("Use a positive lighting request, or remove clips directly in the timeline.");
  return q.split(/\s*(?:;|\n|,? and (?:add|put|layer) )\s*/).filter(Boolean).flatMap(line=>{
    const dest=target==="auto"?resolveTarget(line,ctx):target;
    const ranges=intervals(line,ctx,when);
    const f=effectOf(line), opts=changes(line);
    const recipe=recipes.find(([r])=>r.test(line));
    if(!f&&recipe){
      const [,effects,palette,speed]=recipe;
      return ranges.flatMap(section=>{
        const parts=section==="all"&&ctx.sections.length>1?ctx.sections.map(c=>c.id):[section];
        return parts.flatMap((part,i)=>{
          const id=ctx.sections.find(c=>c.id===part)?.label;
          const primary=id==="Drop"?3:id==="Build"?1:i%4;
          return [primary,(primary+1)%4].map((k,j)=>({
            target:dest,section:part,effect:effects[k],palette:opts.palette||palette,custom:opts.custom,
            speed:opts.speed||speed,opacity:j?45:88,fade:opts.fade??0.45,hit:opts.hit
          }));
        });
      });
    }
    const modify=/\b(slow down|slow .*down|slower|faster|speed up|change|recolor|dim|brighten|half speed)\b/.test(line)&&!/\b(add|create|put)\b/.test(line);
    if(modify&&!opts.custom&&!opts.palette&&opts.speed==null&&opts.fade==null&&opts.hit==="none"&&!/dim|brighten/.test(line))
      throw Error("Specify a change such as a color or speed.");
    if(!f&&!modify&&!opts.custom&&!opts.palette)throw Error("Try an effect name like Ribbons, a theme like galaxy, or “slow the ribbons down by 50%”.");
    return ranges.map(section=>({target:dest,section,effect:f,...opts,modify:modify||!f,
      opacity:/dim|subtle/.test(line)?40:/brighten|bright/.test(line)?100:undefined}));
  });
}
export function brief(text,ctx,target,when){
  const ids=Object.fromEntries([...ctx.targets.keys()].map((k,i)=>[k.startsWith("@")?"P"+i:k,k]));
  const idFor=k=>Object.keys(ids).find(id=>ids[id]===k);
  const overlays=s.cfg.clips.map((c,i)=>({layerId:"L"+i,effect:fx[c.effect],target:idFor(c.target),
    speed:c.speed,opacity:c.opacity,start:c.start/40,end:c.end/40,locked:c.locked||c.muted}))
    .filter(x=>!x.locked&&x.target).slice(-50);
  const data={request:text,overlays,targetIds:Object.keys(ids),defaultTarget:idFor(target==="auto"?ctx.focus:target),
    sections:ctx.sections.map(c=>[c.id,c.name,Math.round(c.start/40),Math.round(c.end/40)]),
    selectedSection:when,effects:fx,palettes:Object.keys(palettes).filter(k=>!k.startsWith("My · ")).slice(0,24)};
  return {data,decode:actions=>{
    if(!Array.isArray(actions)||!actions.length||actions.length>8)throw Error("No usable plan. Try a simpler request.");
    return actions.map(a=>{
      if(a?.layerId!=null){
        const original=overlays.find(c=>c.layerId===a.layerId);
        if(!original||(a.palette!=null&&!data.palettes.includes(a.palette))||
           [a.palette,a.opacity,a.fade,a.speed,a.hit].every(x=>x==null||x==="none"))
          throw Error("That layer edit is unavailable. Try another request.");
        return {modify:true,index:Number(a.layerId.slice(1)),target:target==="auto"?ids[original.target]:target,
          section:when==="auto"?"all":when,palette:a.palette,opacity:a.opacity,speed:a.speed,fade:a.fade,hit:a.hit};
      }
      if(!a||!fx.includes(a.effect)||!data.palettes.includes(a.palette)||!Object.hasOwn(ids,a.target))throw Error("The model chose an unknown effect, palette or prop. Try again.");
      return {effect:a.effect,palette:a.palette,target:target==="auto"?ids[a.target]:target,
        section:when==="auto"?a.section:when,opacity:a.opacity,speed:a.speed,fade:a.fade,hit:a.hit};
    });
  }};
}
const bounded=(v,min,max)=>{
  if(!Number.isFinite(v)||v<min||v>max)throw Error("Use speeds from 0.1× to 4× and fades up to 10 seconds.");
  return v;
};
export function plan(actions,ctx){
  if(!actions.length||actions.length>160)throw Error("Pick a shorter section or simplify your request.");
  const clips=structuredClone(s.cfg.clips||[]),rows=[];
  for(const a of actions){
    const range=a.section==="all"?{start:0,end:s.show.frames,name:"Full track"}:ctx.sections.find(c=>c.id===a.section);
    const models=s.active.filter(m=>matches(m,a.target));
    if(!range||!models.some(m=>!m.protected))throw Error("Check the section and unlock a matching prop first.");
    const {start,end}=range;
    const except=models.filter(m=>m.protected).map(m=>m.name);
    const hit={bass:[95,0,0],mid:[0,100,12],treble:[0,0,95],none:null}[a.hit??"none"];
    if(hit!==null&&!Array.isArray(hit))throw Error("Unknown music cue.");
    if(s.silent&&hit)throw Error("Load music to use hit accents.");
    const apply=(clip,add)=>{
      if(a.palette||a.custom||add){
        clip.pick=a.palette||null;
        clip.custom=a.custom||null;
      }
      if(a.speed!=null||add)clip.speed=bounded((a.speed??1)*(add?1:clip.speed??1),0.1,4);
      const reveal=clip.effect>=121&&clip.effect<=126;
      if(a.opacity!=null||add)clip.opacity=bounded(a.opacity??(reveal?100:85),1,100);
      if(hit)clip.hitMix=hit;
      if(a.fade!=null||add){
        const length=Math.round(bounded(a.fade??(reveal?0:.35),0,10)*40);
        clip.fades={rise:length,fall:length,curve:"smooth"};
      }
      rows.push({clip,target:ctx.targets.get(clip.target)||clip.target,add});
    };
    if(a.modify){
      const before=rows.length;
      for(const [i,c] of clips.entries()){
        if(a.index!=null&&a.index!==i)continue;
        if(c.locked||c.muted||c.start<start||c.end>end||(a.effect&&fx[c.effect]!==a.effect))continue;
        const affected=s.active.filter(m=>matches(m,c.target)&&!c.except?.includes(m.name));
        if(!affected.length||affected.some(m=>!models.includes(m)||m.protected))continue;
        apply(c,false);
      }
      if(before===rows.length)throw Error("No unlocked overlay fits that target and time. Select its full span or add a new effect. Base scenes use the timeline editor.");
    }else{
      const c={effect:fx.indexOf(a.effect),target:a.target,start,end,blend:"Screen",lane:1,except};
      if(c.effect<0)throw Error("Unknown effect.");
      while(clips.some(x=>x.lane===c.lane&&x.start<end&&x.end>start))c.lane++;
      apply(c,true);
      clips.push(c);
    }
    if(clips.length>1500||rows.length>250)throw Error("Too many layers. Choose a smaller range.");
  }
  validateTrack({clips});
  const cache=new Map(),programs=new Map();
  for(const m of s.active){
    if(!cache.has(m.program)){
      const cfg={...m.program.cfg,clips};
      const show=score(timeline(s.track.duration,cfg,s.analysis.env),s.analysis);
      show.local=m.program.local;
      cache.set(m.program,show);
    }
    programs.set(m,cache.get(m.program));
  }
  return {rows,clips,programs};
}
