"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
export default function CollectionAlerts(){
  const [counts,set]=useState<number[]>([]);
  useEffect(()=>{
    const abort=new AbortController();
    fetch("/api/admin/office-registers?kind=books&alerts=1",{cache:"no-store",signal:abort.signal})
      .then(r=>r.ok?r.json():null).then(j=>{if(j?.data?.counts)set(j.data.counts);}).catch(()=>{});
    return ()=>abort.abort();
  },[]);
  if(!counts.some(Boolean))return null;
  return <div className="lv-ui-actions lv-admin-shortcuts"><strong>Uncollected design books</strong>
    {["7–14 days","15–29 days","30+ days"].map((label,i)=>counts[i]>0&&
      <Link className="lv-ui-shortcut" key={label} href={"/admin/office-registers?kind=books&age="+[7,15,30][i]}>{label} · {counts[i]}</Link>)}
  </div>;
}
