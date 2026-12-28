"""Bounded local FSEQ sampling. Never follow embedded paths."""
import colorsys
from statistics import mean
import struct
import zlib
from collections import Counter


def frames(data):
    if len(data)<32 or data[:4]!=b'PSEQ' or data[7] not in (1,2):
        raise ValueError("Choose an xLights FSEQ v1 or v2.")
    start=int.from_bytes(data[4:6],"little")
    width,n=struct.unpack_from("<II",data,10)
    dt=data[18]
    if not (32<=start<len(data) and 3<=width<=1500000 and 1<=n<=180000 and 1<=dt<=200 and width*n<=1500000000):
        raise ValueError("Invalid or oversized render. Try the XSQ instead.")
    kind=data[20]&15 if data[7]==2 else 0
    if not kind:
        if start+width*n>len(data): raise ValueError("Incomplete FSEQ.")
        blocks=[(0,n,memoryview(data)[start:start+width*n])]
    else:
        count=(data[20]>>4)*256+data[21]
        if not count or count*8+32>start or kind not in [1,2]:
            raise ValueError("Unsupported FSEQ compression.")
        records=[(a,b) for a,b in struct.iter_unpack("<II",data[32:32+8*count]) if b]
        if not records or records[0][0]!=0: raise ValueError("Missing frame blocks.")
        blocks=[]
        for (a,size),(end,_) in zip(records,records[1:]+[(n,0)]):
            if a>=end or end>n or start+size>len(data) or (end-a)*width>128*1024**2:
                raise ValueError("Invalid or oversized frame block.")
            blocks.append((a,end,memoryview(data)[start:start+size]))
            start+=size
    stride=max(1,round(100/dt),n//3500)
    for a,end,block in blocks:
        expected=(end-a)*width
        if kind==1:
            try:
                from compression import zstd
                decoder=zstd.ZstdDecompressor(options={zstd.DecompressionParameter.window_log_max:27})
                block=decoder.decompress(block,expected+1)
                if not decoder.eof: raise ValueError("Incomplete render.")
            except ImportError:
                raise ValueError("Zstandard FSEQ reading needs Python 3.14+ here. Select the XSQ instead.")
        if kind==2:
            decoder=zlib.decompressobj()
            block=decoder.decompress(block,expected+1)
            if not decoder.eof: raise ValueError("Incomplete render.")
        if len(block)!=expected: raise ValueError("Frame size mismatch.")
        for f in range(a+(-a)%stride,end,stride):
            yield f*dt, memoryview(block)[(f-a)*width:(f-a+1)*width],n*dt

def measure(data):
    colors=Counter()
    levels=[];lights=[];independent=[];attacks=[];motion=[];prev=None
    for ms,frame,duration in frames(data):
        n=len(frame)//3
        pixels=[tuple(frame[i:i+3]) for i in range(0,n*3,3*max(1,n//216))]
        values=[max(p) for p in pixels]
        lights.append(sum(v>32 for v in values)/len(values))
        levels.append(mean(values))
        groups=[mean(values[j:j+max(1,len(values)//12)]) for j in range(0,len(values),max(1,len(values)//12))]
        independent.append(max(groups)-min(groups))
        for r,g,b in pixels[::4]:
            if max(r,g,b)>40 and max(r,g,b)-min(r,g,b)>24:
                colors[round(colorsys.rgb_to_hsv(r,g,b)[0]*24)%24]+=1
        if prev:
            delta=mean(abs(a-b) for a,b in zip(values,prev))
            motion.append(delta)
            if delta>45 and levels[-1]-levels[-2]>18: attacks.append(ms)
        prev=values
    clamp=lambda x:max(0,min(100,round(x)))
    return dict(power=max(20,clamp(max(levels)*.4)),space=clamp(100*(1-mean(lights))),
                solo=clamp(mean(independent)*.6),response=clamp(mean(motion or [0])*2),
                finale=clamp(55+(mean(levels[-max(1,len(levels)//5):])-mean(levels))*.7),
                hues=[k*15 for k,_ in colors.most_common(5)],duration=duration,
                attacks=attacks,brightness=round(mean(levels)/2.55),coverage=round(mean(lights)*100))
