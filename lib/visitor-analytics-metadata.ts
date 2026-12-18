import { isIP } from "node:net";

const clean=(value:unknown,max=80)=>typeof value==="string" ? value.trim().slice(0,max) : "";
export function maskVisitorIp(value:string|null):string {
  if(!value)return "";
  const ip=value.trim();
  if(isIP(ip)===4) return ip.split(".").slice(0,3).join(".")+".0/24";
  if(isIP(ip)!==6)return "";
  // IPv4-mapped IPv6: retain only the IPv4 /24 prefix.
  if(/^::ffff:/i.test(ip)&&isIP(ip.slice(7))===4)return maskVisitorIp(ip.slice(7));
  if(ip.includes("."))return "";
  const halves=ip.toLowerCase().split("::");
  const first=halves[0]?halves[0].split(":"):[];
  const last=halves[1]?halves[1].split(":"):[];
  const groups=halves.length===2?[...first,...Array(8-first.length-last.length).fill("0"),...last]:first;
  return groups.slice(0,3).map(g=>Number.parseInt(g,16).toString(16)).join(":")+"::/48";
}
export function safeGeo(value:string|null):string {
  if(!value)return "";
  let decoded=value;try{decoded=decodeURIComponent(value);}catch{}
  const result=clean(decoded,72);
  return /^[\p{L}\p{M}\p{N} .,'’()\-]+$/u.test(result)?result:"";
}
export function deviceInfo(ua:string, modelHint:unknown) {
  const android=/Android/i.test(ua);
  const device=/iPad|Tablet|Android(?!.*Mobile)/i.test(ua)?"tablet":/Mobile|iPhone|Android/i.test(ua)?"mobile":ua?"desktop":"unknown";
  const os=android?"Android":/iPhone|iPad|iPod/i.test(ua)?"iOS/iPadOS":/Windows/i.test(ua)?"Windows":/CrOS/i.test(ua)?"ChromeOS":/Macintosh|Mac OS X/i.test(ua)?"macOS":/Linux/i.test(ua)?"Linux":"Unknown";
  const browsers:[string,RegExp][]=[["Samsung Internet",/SamsungBrowser\/([\d.]+)/i],["Edge",/Edg(?:A|iOS)?\/([\d.]+)/i],["Opera",/(?:OPR|OPiOS)\/([\d.]+)/i],["Firefox",/(?:Firefox|FxiOS)\/([\d.]+)/i],["Chrome",/(?:Chrome|CriOS)\/([\d.]+)/i],["Safari",/Version\/([\d.]+).*Safari/i]];
  const detected=browsers.map(([name,pattern])=>({name,match:ua.match(pattern)})).find(b=>b.match);
  const hint=clean(modelHint,60);
  const fromUa=ua.match(/Android[^;)]*;\s*([^;)]+?)(?:\s+Build\/[^;)]+)?\)/i)?.[1]||"";
  const candidate=android?(hint||fromUa):/iPhone/i.test(ua)?"iPhone":/iPad/i.test(ua)?"iPad":"";
  const model=/^[A-Za-z0-9][A-Za-z0-9 ._+-]{0,59}$/.test(candidate)&&!/^K$|^wv$|^Linux$|^Android$/i.test(candidate)?candidate:"";
  return {device,os,browser:detected?.name||"Unknown",browserVersion:detected?.match?.[1]?.split(".")[0]?.slice(0,4)||"",deviceModel:model};
}
