import React, {useRef} from 'react';
import {identifyDevice} from './identification';

type Lane={width:number;seconds:number};
type FlowData={mode:string;verified:boolean;stale:boolean;snapshot?:{rx_mbps?:number|null;tx_mbps?:number|null}|null};

/** Dot size and speed for one direction; null when idle or not measured. Log scale, so 1 and 500 Mbps both read well. */
function lane(mbps:number|null|undefined):Lane|null{
 if(mbps==null||!Number.isFinite(mbps)||mbps<.05)return null;
 const level=Math.min(1,Math.log10(1+mbps)/3);
 return {width:+(2.5+level*3.5).toFixed(1),seconds:+(1.6-level*1.2).toFixed(2)};
}

/** WAN traffic for the internet line. Null without a current reading, so old data never looks live. */
export function wanFlow(data:FlowData|null,failed:boolean):{rx:Lane|null;tx:Lane|null}|null{
 const snap=data?.snapshot;
 if(!data||!snap||failed||data.stale||(data.mode!=='demo'&&!data.verified)||(snap.rx_mbps==null&&snap.tx_mbps==null))return null;
 return {rx:lane(snap.rx_mbps),tx:lane(snap.tx_mbps)};
}

const TYPES:[string,string][]=[['phone','Phones & tablets'],['computer','Computers'],['tv','TVs'],['iot','Smart home'],['camera','Cameras'],['printer','Printers'],['server','Servers'],['device','Not sorted']];

export type ClientGroup<C>={type:string;label:string;clients:C[]};

/** Groups clients by the owner's saved icon, else the hostname hint, else "Not sorted". Says nothing about attachment. */
export function clientGroups<C extends {mac:string;name:string;ip:string}>(clients:C[],profiles:Record<string,{icon?:string}>):ClientGroup<C>[]{
 const typeOf=(c:C)=>{
  const saved=profiles[c.mac]?.icon,type=saved&&saved!=='device'?saved:identifyDevice(c).icon;
  return TYPES.some(([key])=>key===type)?type:'device';
 };
 return TYPES.map(([type,label])=>({type,label,clients:clients.filter(c=>typeOf(c)===type)})).filter(g=>g.clients.length);
}

/** The devices of one type, each with a menu to set its type. A device stays listed after a change, until the list is
 * closed (give it a key per type), so a wrong pick is easy to fix and keyboard focus is not lost. */
export function TypedClients<C extends {id:string;mac:string;name:string;ip:string}>({type,clients,profiles,nameOf,onOpen,onType}:{type:string;clients:C[];profiles:Record<string,{icon?:string}>;nameOf:(c:C)=>string;onOpen:(c:C)=>void;onType:(c:C,type:string)=>void}){
 const listed=useRef(new Set<string>());
 for(const c of clientGroups(clients,profiles).find(g=>g.type===type)?.clients||[])listed.current.add(c.mac);
 return <ul className="typed-clients">{clients.filter(c=>listed.current.has(c.mac)).map(c=>{
  const hint=identifyDevice(c),name=nameOf(c),saved=profiles[c.mac]?.icon||'device',suggested=TYPES.find(([key])=>key===hint.icon)?.[1];
  const maker=hint.vendor||(hint.privateMac?'Private address':'Maker unknown');
  return <li key={c.id}><button onClick={()=>onOpen(c)}>{name}<small>{name===c.ip?maker:`${c.ip} · ${maker}`}</small></button><select aria-label={`Type for ${name}`} value={TYPES.some(([key])=>key===saved)?saved:'device'} onChange={e=>onType(c,e.target.value)}><option value="device">{suggested?`Suggested: ${suggested}`:saved==='device'?'Choose type…':'Not sorted'}</option>{TYPES.filter(([key])=>key!=='device').map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></li>;
 })}</ul>;
}

/** The row of device types under the client group, joined to it by inferred (dotted) lines. */
export function ClientTypes({groups,selected,onSelect,icons}:{groups:ClientGroup<unknown>[];selected:string;onSelect:(type:string)=>void;icons:Record<string,React.ComponentType<{size?:number}>>}){
 const x=(i:number)=>+((i+.5)/groups.length*900).toFixed(1);
 return <>
  <svg viewBox="0 0 900 40" preserveAspectRatio="none" className="type-lines" aria-hidden="true">{groups.map((g,i)=><path key={g.type} d={`M450 0 C450 22 ${x(i)} 18 ${x(i)} 40`} className="inferred-line"/>)}</svg>
  <div className="client-types" role="group" aria-label="Client types" style={{gridTemplateColumns:`repeat(${groups.length},minmax(0,1fr))`}}>{groups.map(g=>{
   const Icon=icons[g.type];
   return <div key={g.type}><button className="client-type" aria-pressed={selected===g.type} onClick={()=>onSelect(g.type)}>{Icon&&<Icon size={17}/>}<span>{g.label}<small>{g.clients.length} {g.clients.length===1?'device':'devices'}</small></span></button></div>;
  })}</div>
 </>;
}
