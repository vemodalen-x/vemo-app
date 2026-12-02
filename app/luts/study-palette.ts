export type StudyColor = {hex: string; share: number};
type ColorPoint = [number, number, number];

function distance(a:ColorPoint,b:ColorPoint) {
  return .8*(a[0]-b[0])**2 + (a[1]-b[1])**2 + (a[2]-b[2])**2;
}

function appearance([r,g,b]:ColorPoint):ColorPoint {
  // Lightness and two opponent axes with greater weight for visible chroma.
  return [.2126*r+.7152*g+.0722*b, .7*(r-g), .65*(b-(r+g)/2)];
}

export function studyPalette(pixels: Uint8ClampedArray): {colors: StudyColor[]; other: number} {
  const bins = new Map<number, {count:number;sums:ColorPoint}>();
  let total = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    const id = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
    const bin = bins.get(id);
    if (bin) {
      bin.count++;
      bin.sums[0] += r;
      bin.sums[1] += g;
      bin.sums[2] += b;
    } else bins.set(id, {count:1,sums:[r,g,b]});
    total++;
  }
  if(!total)return {colors:[],other:0};

  const points=[...bins.values()].sort((a,b)=>b.count-a.count).map(bin=>({
    ...bin,position:appearance(bin.sums.map(value=>value/bin.count) as ColorPoint),
  }));
  const centers=[points[0].position];
  while(centers.length<Math.min(7,points.length)){
    let best=points[0],bestScore=0;
    for(const point of points){
      const separation=Math.min(...centers.map(center=>distance(point.position,center)));
      const score=separation*Math.sqrt(point.count);
      if(score>bestScore){best=point;bestScore=score;}
    }
    if(bestScore===0)break;
    centers.push(best.position);
  }
  const clusters = centers.map(()=>({count:0,sums:[0,0,0] as ColorPoint}));
  for(let pass=0;pass<5;pass++){
    for(const cluster of clusters){cluster.count=0;cluster.sums.fill(0);}
    for(const point of points){
      let nearest=0;
      for(let i=1;i<centers.length;i++){
        if(distance(point.position,centers[i])<distance(point.position,centers[nearest]))nearest=i;
      }
      const cluster=clusters[nearest];
      cluster.count+=point.count;
      for(let channel=0;channel<3;channel++)cluster.sums[channel]+=point.sums[channel];
    }
    clusters.forEach((cluster,index)=>{
      if(cluster.count)centers[index]=appearance(cluster.sums.map(value=>value/cluster.count) as ColorPoint);
    });
  }

  const groups=new Map<string,number>();
  for(const cluster of clusters.filter(cluster=>cluster.count)){
    const hex='#'+cluster.sums.map(sum=>Math.round(sum/cluster.count).toString(16).padStart(2,'0')).join('');
    groups.set(hex,(groups.get(hex)??0)+cluster.count);
  }
  const ranked=[...groups].sort((a,b)=>b[1]-a[1]);
  const colors:StudyColor[]=[];
  let accumulated=0,previous=0;
  for(const [hex,count] of ranked){
    if(count*100<total)continue;
    accumulated+=count;
    const cumulative=Math.round(accumulated*100/total);
    colors.push({hex,share:cumulative-previous});
    previous=cumulative;
  }
  return {colors,other:100-previous};
}
