// Native form submission opens the result tab in the original click, avoiding
// popup blockers and a secondary confirmation page. No client-side GET issues.
export default function DueBillButton({projectCode,className,label="Generate Due Bill"}:{projectCode:string;className?:string;label?:string}){
 return <form action="/api/d1/due-bill" method="post" target="_blank" rel="noopener" style={{margin:0,display:"inline-flex"}}>
  <input type="hidden" name="project" value={projectCode}/>
  <button type="submit" className={className}>{label}</button>
 </form>;
}
