// Bounded retries are only for explicitly classified pre-send timeouts.
// No replay of historical visits, ambiguous provider responses or identity failures.
const reasons={
 group:"Group connection timed out before sending. No message was posted.",
 client:"Client connection timed out before sending. No message was posted."
};
const delays=[180,600];
export function siteVisitRetryWindowOpen(createdAt,now=Date.now()){
 const created=Date.parse(createdAt);
 return Number.isFinite(created)&&created<=now&&now-created<6*60*60*1000;
}
export function siteVisitRetryAt(job,result,createdAt,now=Date.now()){
 if(!["group","client"].includes(job?.destination)||result?.status!=="failed"||result.preSendTimeout!==true||
    result.reason!==reasons[job?.destination]||result.messageId||
    Number(result.mediaCount||0)!==0)return null;
 const delay=delays[Number(job.attempts)-1];
 if(!delay||!siteVisitRetryWindowOpen(createdAt,now)||!siteVisitRetryWindowOpen(createdAt,now+delay*1000))return null;
 return Math.floor(now/1000)+delay;
}
