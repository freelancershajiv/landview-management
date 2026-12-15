// Cookie expiration is a browser ceiling, not the authority for authentication.
export const staffRefreshMaxAge=400*24*60*60;
export const staffAccessMaxAge=900;
export const staffRenewAfter=480;
export const staffRenewCookie="__Host-landview_renew";
// During a staged rollout, old workers still advertise a seven-day refresh window.
export function staffRefreshCookieAge(value:unknown){
 return typeof value==="number"&&Number.isFinite(value)&&value>0?Math.min(staffRefreshMaxAge,Math.floor(value)):604800;
}
