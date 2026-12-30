import { deepAccents } from "./deep-core.js";
export const genres = {
  Electronic:[.83,[18,16,79,25,76,19],["kick","bass","melody","vocals"],58],
  Rock:[.95,[25,26,18,74,80,16],["snare","melody","kick","vocals"],60],
  Pop:[1.12,[18,24,17,25,16,79],["vocals","melody","snare","bass"],61],
  Classical:[2.45,[67,115,116,30,119,5],["melody","vocals"],67],
  Country:[1.39,[17,27,24,18,30,0],["vocals","melody","bass"],64],
  "Jazz & Swing":[1,[29,18,24,25,17,28],["snare","bass","melody","vocals"],65],
  Cinematic:[1.7,[18,67,25,28,5,19],["melody","bass","vocals"],33],
  Acoustic:[2,[67,116,119,18,5,30],["vocals","melody"],67]
};
export const occasions={
  General:[],Christmas:["Royal gold","Holly","First snow","Candy cane"],
  Halloween:["Witching hour","Blood moon","Ghost light","Haunted mansion"],
  "New Year":["New Year countdown","Champagne toast","Supernova","Lagoon"],
  Patriotic:["Stars and stripes"],Wedding:["Blush and sage","Rose gold","Champagne toast"]
};
export const knobs={
  movement:["Movement","Still","Active",32],
  pace:["Effect frequency","Long phrases","Rapid",50],
  solo:["Prop independence","Together","Soloists",68],
  space:["Negative space","Full display","Selective",55],
  color:["Palette changes","Hold","By section",58],
  response:["Musical response","Subtle","Precise",70],
  shapes:["House shapes","Off","Frequent",62],
  detail:["Transition complexity","Simple","Layered",55],
  finale:["Finale","Restrained","Spectacular",75]
};
export const soft=g=>["Classical","Acoustic"].includes(g);
// Only double a slow estimate when bass attacks repeatedly land halfway
// between beats as reliably as on the original grid.
export function resolvePulse(a){
  const h=a.hits?.[0],b=a.bpm;
  if(!h||b<56||b>80||a.deep)return;
  const period=1200/b;
  let half=0,full=0,n=0;
  for(let f=1;f<h.length-period*2-2;f++){
    if(h[f]<.18||h[f-1]>=h[f]||h[f+1]>h[f])continue;
    n++;
    for(let j=1;j<=2;j++){
      const k=Math.round(f+j*period);
      if(Math.max(h[k-1],h[k],h[k+1])>.17){
        if(j===1)half++;else full++;
      }
    }
  }
  if(n>=16&&half/n>.21&&half>=full*.78){
    a.bpm=2*b;
    a.offset=Math.round(a.offset%(60000/a.bpm));
  }
}
const predictions=new WeakMap();
export function suggest(a,bpm){
  if(!a?.hits)return "Pop";
  const previous=predictions.get(a);
  if(previous&&previous.bpm===bpm&&previous.deep===a.deep)return previous.result;
  const result=estimate(a,bpm);
  predictions.set(a,{bpm,deep:a.deep,result});
  return result;
}
function estimate(a,bpm){
  if(!a?.rms||!a.hits)return "Pop";
  const beats=a.deep?.beats||[], regular=beats.length>8&&beats.slice(1).filter((v,i)=>Math.abs((v-beats[i])*bpm/60-1)<.055).length>beats.length*.8;
  let n=0,k=0,low=0,delta=0,avg=0;
  for(let f=1;f<a.rms.length;f++){
    if(a.rms[f]<.001)continue;
    n++;low+=a.bass[f];avg+=a.levels[f];delta+=Math.abs(a.levels[f]-a.levels[f-1]);
    if(a.hits[0][f]>.18&&a.hits[0][f-1]<=.18)k++;

  }
  const kick=k*40/(n||1),bass=low/(avg||1),flux=delta/(avg||1);
  const periodic=a.hits.map(h=>{
    let peaks=0,replies=0;
    for(let i=1;i<h.length;i++){
      if(h[i]<=.18||h[i-1]>.18)continue;
      const at=i+Math.round(2400/bpm);
      peaks++;
      if(Math.max(h[at-1]||0,h[at]||0,h[at+1]||0)>.17)replies++;
    }
    return replies/Math.max(1,peaks);
  });
  const [drum,mid,top]=periodic;
  // A dance break can occupy most of the track. Check whether any sustained
  // bass run lines up with the grid, even when the vocal passages do not.
  const beat=2400/bpm;
  let longest=0;
  const lowHits=a.hits[0];
  for(let f=1;f<lowHits.length;f++){
    if(lowHits[f]<.17||lowHits[f-1]>=.17)continue;
    let count=0;
    for(let k=0;k<16;k++){
      const x=Math.round(f+k*beat);
      if(Math.max(lowHits[x-1]||0,lowHits[x]||0,lowHits[x+1]||0)>.145)count++;
    }
    longest=Math.max(longest,count);
    if(longest>=12)break;
  }
  // Prefer persistent pulse evidence to a tempo threshold. A busy vocal
  // recording can have lots of attacks and very few repeated bass hits.
  if(flux<.052&&top<.14&&mid<.35&&kick>.74)return "Cinematic";
  if((longest>=12&&bpm>=110&&bass>.5)||(drum>.58&&bpm>=110&&bass>.43)||(top>.56&&mid>.43&&bass>.43)||
    (regular&&bpm>=115&&kick>.75&&top>.38))return "Electronic";
  if(kick<.74&&mid<.23&&top<.16)return "Classical";
  if(kick>1.9&&drum>.35&&top<.3&&bass>.53)return "Rock";
  if(flux>.06&&bass<.6&&top<.5&&kick>1)return "Jazz & Swing";
  if(bpm<98&&drum<.12&&kick<1)return "Acoustic";
  if(flux<.052&&top<.14&&mid<.35)return "Cinematic";
  if(bpm>=115&&bpm<145&&drum>.32&&kick>.75&&bass>.46&&a.map?.cues?.some(q=>q.label==="Drop")&&top>.18)return "Electronic";
  return "Pop";
}
export function classify(cues,g,manual){
  if(manual)return cues;
  return cues.map(c=>{
    if(c.label!=="Drop"||g==="Electronic")return c;
    return {...c,label:soft(g)||g==="Cinematic"?"Crest":"Chorus"};
  });
}
// Sections the user set by hand, in the show or in the analysis itself.
export const ownSections=s=>s.master.musicSections||(s.analysis?.map?.manual?s.analysis.map.cues:undefined);
export function stageOptions(s,$){
  const genre=$("sgGenre").value;
  const g=genre==="Auto"?suggest(s.analysis,s.master.bpm):genre;
  const opts={genre,g,sparkle:$("sgSparkle").checked,occasion:$("sgOccasion").value,direction:$("sgDirection").value,reference:$("sgProfile").value};
  for(const key of Object.keys(knobs))opts[key]=Number($("sg"+key).value);
  return opts;
}
export function stageCues(plan,cues,o,$,s){
  const raw=s.master.musicSections||s.analysis.map?.cues||s.masterShow.sections;
  const mapped=classify(raw,o.g,ownSections(s));
  if(!ownSections(s)&&mapped.some((r,i)=>r.label!==raw[i].label))
    plan.stageSections=mapped.map(({start,end,label})=>({start,end,label}));
  return cues.map(c=>({...c,label:mapped[raw.indexOf(c.origin)]?.label||c.label}));
}
// A short opening build can end on a swell after the estimated boundary.
export function openingSwell(cues,impacts,a,beat){
  const [intro,build,verse]=cues;
  if(!a.rms||!a.bass||!verse||!["Intro","Break"].includes(intro.label)||
     build.label!=="Build"||verse.label!=="Verse"||verse.start>beat*24||
     [intro,build,verse].some(c=>c.part.style||c.part.color||c.part.strength||c.part.accents===false))return;
  const onset=impacts.find(f=>Math.abs(f-verse.start)<=beat*.6&&f>build.start+beat);
  if(onset===undefined)return;
  const w=Math.max(4,Math.round(beat*.55));
  const mean=(data,lo,hi)=>{
    let sum=0;
    for(let j=lo;j<hi;j++)sum+=data[j];
    return sum/(hi-lo);
  };
  // Look for an envelope climbing over several windows, not a lone kick.
  const start=mean(a.rms,onset,onset+w);
  let peak=onset,best=0;
  const limit=Math.min(verse.end-2*beat,onset+3*beat);
  for(let f=onset+2*w;f<limit;f++){
    const level=mean(a.rms,f-3,f+4);
    if(level>best){best=level;peak=f}
  }
  if(best<=start*1.4||peak===onset||
     mean(a.rms,peak-w,peak)<start*1.18||
     mean(a.bass,peak-w,peak)<mean(a.bass,onset,onset+w)*1.1||
     mean(a.rms,peak+4,peak+w+4)>best*.9)return;
  return {onset,peak};
}

// Confirm automatic section boundaries against the recording.
export function alignReturns(cues,impacts,a,beat){
  if(!a.rms||!a.bass)return;
  const span=Math.round(Math.min(96,beat*5));
  function rises(data,f,ratio){
    let before=0,after=0;
    for(let j=0;j<span;j++){
      before+=data[f-j-1];
      after+=data[f+j];
    }
    return after>before*ratio;
  }
  for(let i=1;i<cues.length;i++){
    const prev=cues[i-1],cue=cues[i];
    if(prev.part.style||cue.part.style)continue;
    // A final accent can ring for a bar before energy falls below the
    // break threshold. Anchor the scene to the attack, not its decay.
    if(prev.label==="Verse"&&cue.label==="Break"){
      const edge=cue.start;
      const bar=Math.round(4*beat);
      const mean=(data,start,end)=>{
        let sum=0;
        for(let j=start;j<end;j++)sum+=data[j];
        return sum/(end-start);
      };
      const at=impacts.find(f=>{
        const gap=edge-f;
        if(gap<beat*.5||gap>bar+beat*.5||f-prev.start<bar||
           cue.end-edge<bar||edge+bar>a.rms.length)return false;
        const lead=mean(a.rms,f-bar,f);
        const accent=mean(a.rms,f,f+Math.min(gap,Math.round(beat*2)));
        const sustain=mean(a.bass,f,edge);
        return accent>lead*1.12 && mean(a.rms,edge,edge+bar)<accent*.83 &&
          mean(a.bass,edge,edge+bar)<sustain*.78;
      });
      if(at!==undefined){
        prev.end=cue.start=at;
        cue.breakHit=true;
      }
      continue;
    }
    if(prev.label!=="Build"||cue.label!=="Verse")continue;
    const at=impacts.find(f=>Math.abs(f-cue.start)<=Math.min(10,beat*.5)&&
      f-prev.start>=beat&&cue.end-f>=span&&f>=span&&
      rises(a.rms,f,1.25)&&rises(a.bass,f,1.3));
    if(at===undefined)continue;
    prev.end=cue.start=at;
    cue.arrival=true;
  }
}
export function stagePalette(rows,suggestions,o,base,mode){
  const bank=occasions[o.occasion]||[];
  const used=new Map();
  let held,change=0;
  return suggestions.map((item,i)=>{
    const row=rows[i], label=row.label;
    if(row.style||row.color||mode==="single")return item;
    const major=["Chorus","Drop","Crest"].includes(label);
    const newPart=!held||o.color>=95||o.color>0&&
      (major||o.color>=75||o.color>=35&&["Break","Build"].includes(label))&&
      (o.color>=35||label==="Drop"||label==="Crest"||label==="Chorus");
    if(newPart){
      const proposed=bank.length?bank[change%bank.length]:item.pick||base;
      held=mode==="repeat"&&used.has(label)?used.get(label):proposed;
      used.set(label,held);change++;
    }
    return {...item,pick:held};
  });
}
// Keep motion in short musical phrases. Track time as well as phrase count
// so increasing the cut frequency does not create a continuous chase.
export function stageMotion(movement){
  let ready=0, previous=-Infinity, lastFamily=-1;
  return ({edit,start,end,peak,quiet,build,turn})=>{
    const sweep=edit.effect>=50&&edit.effect<=57;
    // Use the profile's accents on peaks and softer texture between them.
    // Never promote a transition sweep to a looping background.
    const accent=peak||build||!quiet||turn%3===1||movement>=70;
    const moving=movement>0 && accent && start>=ready &&
      (movement>75||turn!==previous+1) && end-start<=40*(7+movement*.12) &&
      (!sweep||turn>0);
    if(moving){
      const family=id=>id>=84&&id<=112?84:id;
      if(sweep||family(edit.effect)===lastFamily){
        const pool=quiet?[5,1,67]:peak||build?[0,62,48,18]:[5,67,1,0];
        edit.effect=pool.slice(turn%pool.length).concat(pool).find(id=>id!==lastFamily);
      }
      previous=turn;
      lastFamily=family(edit.effect);
      ready=end+Math.round(40*Math.max(0,4-movement*.097));
      edit.speed=Math.max(.1,edit.speed*(.48+movement*.006));
    }else{
      edit.effect=67;
      edit.params["Still wash"]=[[0,1]];
    }
    return edit.effect;
  };
}
// Find a climbing envelope followed by a release. A sharp drum alone
// should not move the spotlight. Require a sequence of related swells.
export function swellPeaks(bass,start,end,beat){
  if(!bass)return [];
  const w=Math.max(4,Math.round(beat*.5));
  const mean=(lo,hi)=>{
    let sum=0;
    for(let j=lo;j<hi;j++)sum+=bass[j];
    return sum/(hi-lo);
  };
  const hits=[];
  for(let f=start+2*w;f<end-2*w;f++){
    const early=mean(f-2*w,f-w),mid=mean(f-w,f-3);
    const top=mean(f-3,f+4),tail=mean(f+w,f+2*w);
    if(mid<early*1.035||top<early*1.12||top<mid||top<tail*1.14||
       top<=0||bass[f-4]>bass[f+3]||bass[f+4]>=bass[f-3])continue;
    const last=hits.at(-1);
    if(last&&f-last.f<beat*2.4){
      if(top>last.top)hits.pop();else continue;
    }
    hits.push({f,top});
  }
  // Require repeated spacing, with room for syncopation or a skipped bar.
  // A handful of unrelated notes scattered over a verse is not a relay.
  const series=[];
  for(const {f} of hits){
    const last=series.at(-1);
    if(!last||f-last.at(-1)>beat*9)series.push([f]);
    else last.push(f);
  }
  return series.flatMap(group=>{
    if(group.length<4)return [];
    const intervals=group.slice(1).map((f,i)=>(f-group[i])/beat);
    const consistent=intervals.filter(delta=>Math.abs(delta-4)<=.55||Math.abs(delta-8)<=.65);
    return consistent.length>=intervals.length*.6?group:[];
  });
}

// Use measured sound level, including quiet dips within a long break.
export function backingLevels(rms,ref,start,end,space){
  if(!rms||!ref)return [[0,.45]];
  const count=Math.min(96,Math.ceil((end-start)/16));
  return Array.from({length:count+1},(_,i)=>{
    const t=i/count,center=Math.round(start+t*(end-start));
    const lo=Math.max(start,center-10),hi=Math.min(end,center+10);
    let sum=0;
    for(let f=lo;f<hi;f++)sum+=rms[f];
    const level=Math.min(1,sum/(hi-lo)/ref*2.5);
    return [t,(.96-space*.005)*level];
  });
}
// Match the shape of the first swell in loudness and bass. The beat grid
// supplies search windows only. Reject windows without a matching sound.
export function recurringSwells(a,first,end,beat){
  const width=Math.max(2,Math.round(beat*.21));
  if(first<8*width||!a.rms||!a.bass)return [];
  function shape(data,f){
    const bins=Array(10).fill(0);
    for(let i=0;i<10;i++)
      for(let j=0;j<width;j++)bins[i]+=data[f-7*width-Math.floor(width/2)+i*width+j];
    const avg=bins.reduce((x,y)=>x+y,0)/10;
    const norm=Math.hypot(...bins.map(v=>v-avg))||1;
    return bins.map(v=>(v-avg)/norm);
  }
  const tracks=[a.rms,a.bass],refs=tracks.map(d=>shape(d,first));
  const found=[];
  for(let n=1;first+n*4*beat<end-beat;n++){
    const aim=Math.round(first+n*4*beat);
    let best=.71,peak;
    for(let f=aim-Math.round(.42*beat);f<=aim+.42*beat&&f+3*width<end;f++){
      let score=0;
      tracks.forEach((d,k)=>{
        const x=shape(d,f);
        score+=x.reduce((sum,v,i)=>sum+v*refs[k][i],0)/2;
      });
      if(score>best){best=score;peak=f}
    }
    if(peak)found.push({peak,n});
  }
  // Favor the two-bar pattern when one-bar echoes occur only sporadically.
  const even=found.filter(h=>h.n%2===0);
  const pattern=even.length>=3&&even.length>=2*(found.length-even.length)?even:found;
  return pattern.length>=2?pattern.map(h=>h.peak):[];
}

// Keep the primary performer brightest. Spread quieter partners across the
// physical layout instead of assigning every tree the same motion.
export function supportSolo(models,primary,turn,space){
  if(models.length<6)return [];
  const count=Math.min(4,Math.ceil(models.length/10));
  const others=models.filter(m=>m!==primary&&m.points.length)
    .sort((a,b)=>a.points[0].X-b.points[0].X);
  if(!others.length)return [];
  const size=Math.min(count,others.length);
  return Array.from({length:size},(_,i)=>{
    const lo=Math.floor(i*others.length/size),hi=Math.floor((i+1)*others.length/size);
    return {model:others[lo+turn%(hi-lo)],opacity:Math.round(58-space*.25)};
  });
}

// Deep analysis hears each instrument. Standard analysis only has three pitch ranges
// (low, middle, high), so there the nearest range stands in for the instrument.
const accentCurves=new WeakMap();
export function accentCurve(a,channel){
  if(!a.deep)return a.hits[{kick:0,bass:0,snare:2,melody:1,vocals:1}[channel]];
  if(channel==="kick"||channel==="snare")return a.hits[channel==="kick"?0:1];
  if(!accentCurves.has(a.deep))accentCurves.set(a.deep,{});
  return accentCurves.get(a.deep)[channel]??=deepAccents(a.deep,channel,a.hits[0].length);
}

export function roleClip({s,o,row,trees,take,index,peak,quiet,beat,layer,speed,leadNo,landing}){
  const [,pool,roles,panel]=genres[o.g];
  const {start,end}=row;
  const lead=trees.length?trees:s.active.filter(m=>m.role!=="Matrix").slice(0,6);
  if(!lead.length)return;
  const lyrical=soft(o.g);
  const center=Math.floor(lead.length/2),who=(center+leadNo+take)%lead.length;
  const fx=pool[(leadNo+take)%pool.length];
  const single=!peak&&o.solo>20&&(quiet||index%3<Math.ceil(o.solo/40));
  const solo=lead[who];
  speed=Math.max(.1,speed*(.58+o.movement*.006));
  const active=single?[solo]:lead.length<=8?lead:[];
  if(!active.length)layer("Trees",fx,2,94,start,end,"Replace",speed);
  for(const [k,m] of active.entries()){
    const answer=!single&&m!==solo&&o.solo>44;
    const lag=landing||!answer?0:Math.round(Math.min(beat*.46,(end-start)*.2));
    layer("@"+m.name,answer?pool[(leadNo+2+take)%pool.length]:fx,2+k,
      single?100:answer?72:87,start+lag,end,"Replace",speed*(answer?.83:1),!!(k%2));
  }
  if(quiet&&single)return;
  // Alternate panel responses and supporting groups instead of stacking all three.
  const answer=(leadNo+take)%3;
  if(!row.verse&&!quiet&&(peak||row.cue.label==="Build"||!single||index%2===1)&&answer===0){
    const alternate=Math.floor((leadNo+take)/3)%2;
    layer("Matrix",alternate&&!lyrical?61:panel,11,92,start,end,"Replace",speed);
  }
  if(!row.verse&&(peak||row.cue.label==="Build"||(!quiet&&single))&&answer===1&&o.solo>25){
    const support=lyrical?67:o.g==="Rock"?18:o.g==="Electronic"?62:0;
    layer("Outline",support,10,Math.round(50+o.solo*.3),start,end,"Screen",speed);
  }
  if(!row.verse&&(peak||row.cue.label==="Build"||(!quiet&&!single))&&answer===2)layer("Props",lyrical?46:47,12,78,start,end,"Screen",speed);
  if(!o.response||row.cue.part.accents===false||!s.analysis.hits)return;
  // Score the hits in short windows without restarting the lead or backdrop.
  const span=row.verse?8*beat:end-start;
  let room=o.room??1200;
  for(let at=start,n=0;at<end&&room>0;at+=span,n++){
    const until=Math.min(end,at+span);
    room-=accentWindow(at,until,roles[(leadNo+n)%roles.length],room);
  }
  function accentWindow(start,end,channel,limit){
    const hits=accentCurve(s.analysis,channel), candidates=[];
    for(let f=start;f<end-4;f++){
      if(hits[f]>.45-o.response*.0039&&hits[f]>=(hits[f-1]||0)&&hits[f]>(hits[f+1]||0))candidates.push(f);
    }
    const picked=[];
    for(const f of candidates.sort((a,b)=>hits[b]-hits[a])){
      if(picked.some(t=>Math.abs(t-f)<beat*(lyrical?2:.6)))continue;
      picked.push(f);
      if(picked.length>=Math.min(limit,Math.ceil(o.response/25)))break;
    }
    const outline=s.active.filter(m=>m.role==="Outline");
    const target=channel==="kick"||channel==="snare"||channel==="bass"?
      outline.find(m=>(channel==="snare"?/garage|roof|eave/i:/ground|yard|path/i).test(m.name))||outline[0]:solo;
    for(const [i,f] of picked.sort((a,b)=>a-b).entries()){
      const dest=row.verse&&target===solo?lead[(who+i)%lead.length]:target||solo;
      layer("@"+dest.name,lyrical?119:channel==="kick"?62:channel==="snare"?48:18,13,
        Math.round(35+.61*o.response),f,Math.min(end,f+Math.round(beat*(lyrical?1.7:.58))),"Screen",speed);
    }
    return picked.length;
  }
}
