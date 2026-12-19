// Coordinates come from the layout, independently of pixel wiring.
// Seconds keep the slower looks steady even when the tempo estimate doubles.
export const signatures = [
  "Silver garland","Choir arches","Drifting snow","Treetop glisten",
  "Firefly notes","Peppermint satin","Silver wave","Candlelight","Square reveal",
  "Star reveal","Triangle reveal","Circle reveal","Hexagon reveal","Heart reveal"
];
const tau=2*Math.PI;
const frac=x=>x-Math.floor(x);
const hash=n=>frac(Math.sin(n*127.1+42.7)*43758.5453);
const glow=(x,w)=>Math.exp(-((x/w)**2));
const band=(x,w)=>glow(frac(x+.5)-.5,w);
const wave=x=>Math.sin(tau*x);
const cap=x=>Math.max(0,Math.min(1,x));
export function signature(id,p,tree,outline,round,t,seconds,o,activity){
  const x=outline?p.X*2-1:p.u, y=outline?p.Y:p.v;
  const lane=round?p.az:(x+1)*.5;
  const tilt=round?wave(lane):x;
  const seed=p.seed;
  switch(id){
    case 113:{
      const a=(o.Wraps??2.45)*y+tilt*(o.Twist??.22)+.09*wave(y+t*.12)-t*.145;
      const fold=band(a,o.Width??.13);
      return [.25+.19*wave(a),.085+.98*fold+.32*band(a-.48,.095),.77*band(a-.155,.042)];
    }
    case 114:{
      const arch=round?Math.abs(wave(lane*1.5)):Math.abs(x);
      const z=(o.Tiers??1.68)*y+(o.Curve??.34)*arch**1.55-t*.145;
      return [.37+.15*wave(z),.17+.92*band(z,o.Width??.18),.44*band(z-.16,.04)];
    }
    case 115:{
      const track=Math.round(lane*24);
      const a=y*(o.Density??1)+hash(track)+t*(.11+.19*hash(track+48));
      const flake=band(a,o.Size??.047);
      const dust=band(y*.86+hash(track+94)+t*.12,.025);
      return [.1+.48*y,.14+.39*flake+.22*dust,.94*flake+.45*dust];
    }
    case 116:{
      const crown=glow(1-y,o.Depth??.16);
      const spark=cap((wave(seed*7+t*(.32+.38*seed))-.8)*5);
      return [.25+.29*y,.065+.57*crown+.19*band(y*3+.13*x,.1),crown*(.4+spark)+.25*spark];
    }
    case 117:{
      const clock=t*(o.Rate??.68)+seed*67;
      const age=frac(clock);
      const fire=glow(age-.4,.22)*cap(((o.Density??.19)-hash(Math.floor(clock)*13+seed))*18);
      return [.27+.16*wave(seed),.035+fire*(.8+.4*activity),.68*fire];
    }
    case 118:{
      const a=y*(o.Wraps??2.7)+(round?lane:(o.Twist??.38)*x)-t*.31;
      const side=band(a-.5,.21);
      return [.5*side,.08+.99*Math.max(band(a,.19),side),.87*band(a-.215,.049)];
    }
    case 119:{
      const r=Math.hypot(p.X-(o["Origin X"]??.5),(p.Y-(o["Origin Y"]??.48))*.52);
      const age=frac(seconds/(o.Period??4.5)) *1.4-r;
      const crest=glow(age,o.Width??.095);
      return [.26+.3*r,.085+.68*crest+.46*glow(age-.115,.18),.78*crest];
    }
    case 120:{
      const warmth=.5+.5*wave(seed*6+t*(.065+.055*seed));
      const wick=cap((warmth-.91)*11);
      return [.25+.24*y,.74+(o.Flicker??.16)*warmth,.085+.14*wick];
    }
  }
}

export const isReveal=id=>id>=121 && id<=126;

// The distance is the size at which a growing outline reaches this pixel.
// Normalize by the inscribed radius so even the valleys clear the whole layout.
export function revealDistance(id,x,y,points=5){
  const a=Math.abs(x), b=Math.abs(y);
  switch(id){
    case 121: return Math.max(a,b);
    case 122: {
      const half=Math.PI/points;
      const angle=Math.abs(Math.atan2(x,y));
      const local=Math.abs(angle-2*half*Math.round(angle/(2*half)));
      const inner=.48;
      return Math.hypot(x,y)*(inner*Math.cos(local)+
        (1-inner*Math.cos(half))*Math.sin(local)/Math.sin(half));
    }
    case 123: return Math.max(-y,.866025404*a+.5*y);
    case 124: return Math.hypot(x,y);
    case 125: return Math.max(a,.5*a+.866025404*b);
    case 126: {
      // Two circular lobes meet tangentially with the pointed base.
      if(y<=(3-2*Math.SQRT2)*a) return (a-y)*Math.SQRT1_2;
      const sum=a+y;
      return sum-Math.sqrt(2*a*y);
    }
  }
}
