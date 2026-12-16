export function estimateBudget(area,rate,extras,percent){
 const values=[area,rate,extras,percent];
 if(values.some(v=>typeof v!=="number"||!Number.isFinite(v)||v<0)||area<=0||rate<=0||area>10000000||rate>1000000||extras>1e12||percent>100)return null;
 const construction=area*rate, contingency=(construction+extras)*percent/100;
 return {construction,extras,contingency,total:construction+extras+contingency};
}
