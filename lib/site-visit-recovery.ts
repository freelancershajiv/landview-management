// Only these exact, pre-send failures are eligible. A provider timeout after
// posting may represent a successful delivery and always stays on review.
export const groupWait = "Group connection timed out before sending. No message was posted.";
export const clientWait = "Client connection timed out before sending. No message was posted.";

export function recoverable(created:string, status:string, reason:string, attempts:number,
  destination:"group"|"client", now=Date.now()){
  const age=now-Date.parse(created);
  return age>=180_000 && age<6*60*60_000 && status==="failed" &&
    (attempts===1 || attempts===2) && reason===(destination==="group"?groupWait:clientWait);
}
