// One spectral snapshot per 25 ms light frame. Use the stereo mix, falling
// back to one channel when cancellation would mask a sound.
export function features(audio) {
  const sr=audio.sampleRate, n=Math.ceil(audio.duration*40);
  const left=audio.getChannelData(0),right=audio.getChannelData(audio.numberOfChannels>1?1:0);
  const size=512,step=Math.max(1,Math.round(sr/16000));
  const rev=new Uint16Array(size),cs=new Float64Array(size),sn=cs.slice(),win=cs.slice();
  for(let i=0;i<size;i++){
    rev[i]=(rev[i>>1]>>1)|((i&1)<<8);
    cs[i]=Math.cos(i*2*Math.PI/size);sn[i]=-Math.sin(i*2*Math.PI/size);
    win[i]=.5-.5*cs[i];
  }
  const x=cs.slice(),y=x.slice(),prev=new Float32Array(256);
  const vol=new Float32Array(n),noise=vol.slice(),flux=vol.slice(),pitch=vol.slice(),
    focus=vol.slice(),low=vol.slice(),shape=new Float32Array(n*16);
  let max=0;
  for(let f=0;f<n;f++){
    const first=Math.round((f+.5)*sr/40)-256*step;
    let l=0,r=0,both=0;
    for(let j=0;j<size;j+=4){
      both+=((left[first+j*step]||0)+(right[first+j*step]||0))**2;
      l+=(left[first+j*step]||0)**2;
      r+=(right[first+j*step]||0)**2;
    }
    const src=l>=r?left:right;
    y.fill(0);
    for(let j=0;j<size;j++){
      const ix=first+j*step;
      const sample=both<(l+r)*.12?src[ix]:(left[ix]+right[ix])*.5;
      x[rev[j]]=(sample||0)*win[j];
    }
    for(let h=1;h<size;h*=2){
      for(let a=0;a<size;a+=2*h)for(let j=0;j<h;j++){
        const i=a+j,k=i+h,w=j*256/h;
        const re=x[k]*cs[w]-y[k]*sn[w],im=x[k]*sn[w]+y[k]*cs[w];
        x[k]=x[i]-re;y[k]=y[i]-im;x[i]+=re;y[i]+=im;
      }
    }
    let power=0,hi=0,peak=0,bin=0;
    for(let i=1;i<256;i++){
      const v=x[i]*x[i]+y[i]*y[i],m=Math.sqrt(v),hz=i*sr/step/size;
      power+=v;
      if(v>peak){peak=v;bin=i}
      if(hz>3000)hi+=v;
      if(hz<150)low[f]+=v;
      if(hz>120)flux[f]+=Math.max(0,m-prev[i]);
      prev[i]=m;
      shape[f*16+Math.min(15,Math.floor(2.1*Math.log2(i)))]+=v;
    }
    vol[f]=Math.sqrt(power);noise[f]=Math.sqrt(hi);low[f]=Math.sqrt(low[f]);
    pitch[f]=bin*sr/step/size;
    for(let i=Math.max(1,bin-1);i<=Math.min(255,bin+1);i++)
      focus[f]+=(x[i]**2+y[i]**2)/(power||1);
    for(let i=f*16;i<f*16+16;i++)shape[i]=Math.sqrt(shape[i]/(power||1));
    max=Math.max(max,vol[f]);
  }
  const scale=flux.slice().sort()[Math.floor(n*.97)]||1;
  for(let i=0;i<n;i++){
    vol[i]/=max||1;noise[i]/=max||1;low[i]/=max||1;flux[i]/=scale;
  }
  return {vol,noise,flux,pitch,focus,shape,low};
}
function mean(a,lo,hi){
  lo=Math.max(0,lo);hi=Math.min(a.length,hi);
  let s=0;for(let i=lo;i<hi;i++)s+=a[i];
  return s/Math.max(1,hi-lo);
}
export const kinds=['Glitch','Flatline','Scratch','Echo','Rise','Impact','Silence','Standby'];
export function detect({vol,noise,flux,pitch,focus,shape,low}){
  const n=vol.length,out=[];
  function add(kind,start,end){
    start=Math.max(0,start);end=Math.min(n,end);
    if(end-start<4||out.some(c=>start<c.end&&end>c.start))return;
    out.push({kind,start,end});
  }
  function runs(test,min,visit){
    for(let f=0;f<n;){
      if(!test(f)){f++;continue}
      let a=f++;while(f<n&&test(f))f++;
      if(f-a>=min)visit(a,f);
    }
  }
  runs(f=>vol[f]<.012,19,(a,b)=>{if(a>4&&b<n-4)add('Silence',a,b)});
  // A near-pure sustained tone after a noisy passage is a strong stop cue.
  runs(f=>pitch[f]>320&&focus[f]>.96&&vol[f]>.08&&noise[f]<.018,12,(a,b)=>{
    if(b-a>160||mean(noise,a-80,a)<.038||Math.max(...pitch.subarray(a,b))-Math.min(...pitch.subarray(a,b))>55)return;
    add('Flatline',a,b);
    if(b+164<n&&mean(vol,b+116,b+164)<.075){
      let to=b+120;while(to<n&&vol[to]<.12)to++;
      add('Standby',b,to);
    }
  });
  // Locate a hard interruption. Trace noisy, low-tonality fragments back
  // from that interruption to the first corruption in the phrase.
  const fracture=f=>mean(noise,f,f+14)>.104&&mean(focus,f,f+14)<.51;
  function tear(f,end){
    let start=f;
    for(let k=f-1;k>=Math.max(0,f-640);k--){
      if(k<start-300)break;
      if(fracture(k))start=k;
    }
    if(start<f-24)add('Glitch',start,end);
  }
  for(const c of out.slice())if(c.kind==='Flatline')tear(c.start,c.start);
  for(let f=50;f<n-18;f++){
    if(vol[f]<.026&&mean(vol,f,f+4)<.04&&mean(noise,f-15,f)>.11&&mean(vol,f+6,f+18)>.17){
      tear(f,Math.min(n,f+32));f+=20;
    }
  }
  // Fast downward pitch sweeps, with a clear moving spectral peak.
  for(let f=0;f<n-10;f++){
    if(pitch[f]<750||focus[f]<.5||vol[f]<.18)continue;
    let down=0,k=f;
    while(k<f+22&&k+1<n&&pitch[k+1]<=pitch[k]*1.07&&focus[k+1]>.33&&vol[k+1]>.06){
      if(pitch[k+1]<pitch[k]*.97)down++;
      k++;
    }
    if(down>=5&&pitch[k]<pitch[f]*.52&&pitch[k]>100){add('Scratch',f,k+4);f=k+18}
  }
  // Three equally spaced, progressively softer attacks with similar spectra.
  function similar(a,b){
    let sum=0;for(let j=0;j<16;j++)sum+=shape[a*16+j]*shape[b*16+j];
    return sum;
  }
  for(let f=6;f<n-40;f++){
    if(flux[f]<.52||vol[f]<.17||mean(vol,f-4,f)>.68*vol[f])continue;
    for(let lag=7;lag<=30&&f+2*lag+5<n;lag++){
      const b=f+lag,c=b+lag;
      if(flux[b]<.22||flux[c]<.1||flux[b]>.9*flux[f]||flux[c]>.9*flux[b])continue;
      if(vol[b]>.9*vol[f]||vol[c]>.9*vol[b]||vol[c]<.1*vol[f])continue;
      if(mean(vol,b-3,b)>vol[b]*.65||mean(vol,c-3,c)>vol[c]*.65)continue;
      if(similar(f,b)>.94&&similar(b,c)>.94&&similar(f+2,c+2)>.9){
        add('Echo',f,f+3*lag);f=c;break;
      }
    }
  }
  const candidates=[];
  for(let f=85;f<n-23;f++){
    const before=mean(low,f-60,f-3),after=mean(low,f,f+22);
    const impact=after-before;
    if(impact>.16&&after>.23&&vol[f]>.31&&flux[f]>.46)
      candidates.push({f,score:impact+.12*flux[f]});
  }
  const hits=[];
  for(const {f} of candidates.sort((a,b)=>b.score-a.score)){
    if(hits.length>=Math.ceil(n/720)||hits.some(x=>Math.abs(x-f)<440))continue;
    if(out.some(c=>c.start<=f+14&&c.end>f))continue;
    let attack=f;
    while(attack>f-30&&mean(low,attack-4,attack)>.14)attack--;
    if(attack<f-27||mean(low,attack,attack+72)<.14)continue;
    if(out.some(c=>c.start<attack+32&&c.end>attack))continue;
    hits.push(attack);add('Impact',attack,attack+32);
  }
  const rises=[];
  for(let f=100;f<n-6;f+=3){
    const a=mean(noise,f-100,f-75),b=mean(noise,f-75,f-50),
      c=mean(noise,f-50,f-25),d=mean(noise,f-25,f);
    if(mean(low,f-80,f-10)<.20&&d>.093&&d-a>.061&&a<b&&b<c&&c<d&&d>mean(noise,f,f+15)*1.21)
      rises.push({f,score:d-a});
  }
  const used=[];
  for(const {f} of rises.sort((a,b)=>b.score-a.score)){
    if(used.some(x=>Math.abs(x-f)<320))continue;
    used.push(f);const stop=hits.find(h=>Math.abs(h-f)<22)??f;
    add('Rise',stop-100,stop);
  }
  return out.sort((a,b)=>a.start-b.start).slice(0,120);
}
export function soundMarkers(plan,frames){
  const saved=plan.directed?.sounds;
  if(!saved?.enabled||!Array.isArray(saved.events))return [];
  return saved.events.slice(0,150).filter(c=>c&&!c.off&&kinds.includes(c.kind)&&
    Number.isInteger(c.start)&&Number.isInteger(c.end)&&c.start>=0&&c.start<c.end&&c.end<=frames)
    .map(c=>({label:c.kind,start:c.start,end:c.end})).sort((a,b)=>a.start-b.start);
}
