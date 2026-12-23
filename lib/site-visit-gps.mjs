// GPS is a point-in-time, user-supplied browser reading, not proof against spoofing.
export const VISIT_GPS_MAX_AGE_MS=10*60*1000;
export const VISIT_GPS_WRITE_MAX_AGE_MS=15*60*1000;
const FUTURE_ALLOWANCE_MS=60*1000;
export function freshVisitGps(capturedAt,now=Date.now(),maxAge=VISIT_GPS_MAX_AGE_MS){
  if(typeof capturedAt!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(capturedAt))return false;
  const stamp=Date.parse(capturedAt);
  if(!Number.isFinite(stamp)||new Date(stamp).toISOString()!==capturedAt)return false;
  const age=now-stamp;
  return Number.isFinite(age)&&age>=-FUTURE_ALLOWANCE_MS&&age<=maxAge;
}
export function validVisitCoordinates(latitude,longitude){
  return typeof latitude==="number"&&typeof longitude==="number"&&Number.isFinite(latitude)&&Number.isFinite(longitude)&&Math.abs(latitude)<=90&&Math.abs(longitude)<=180;
}
