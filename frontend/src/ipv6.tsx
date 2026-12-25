import {Globe} from 'lucide-react';
import type {Client, Dashboard, Interface} from './workspace';

export type Scope='global'|'ula'|'link-local';
/** Scope from the address text alone; the backend has already validated it. */
export function ipv6Scope(address:string):Scope{
 const head=address.toLowerCase().split('/')[0];
 if(/^fe[89ab][0-9a-f]:/.test(head))return 'link-local';
 if(/^f[cd][0-9a-f]{2}:/.test(head))return 'ula';
 return 'global';
}
export const SCOPE_LABEL:Record<Scope,string>={global:'Global','ula':'ULA (local only)','link-local':'Link-local'};

/** The address to show first: global, then ULA, then link-local. */
export function primaryIpv6(addresses:string[]|undefined){
 const list=addresses||[];
 return list.find(a=>ipv6Scope(a)==='global')||list.find(a=>ipv6Scope(a)==='ula')||list[0]||null;
}

const lifetime=(s:number|null|undefined)=>{
 if(typeof s!=='number'||s<0)return null;
 if(s>=0xffffffff)return 'no expiry';
 const h=Math.floor(s/3600),m=Math.floor(s%3600/60);
 return h?`${h} h ${m} min`:`${m} min`;
};

export function ipv6Summary(interfaces:Interface[],clients:Client[]){
 const delegated=interfaces.flatMap(i=>(i.ipv6_prefixes||[]).map(p=>({...p,iface:i.name})));
 const upstream=interfaces.filter(i=>(i.ipv6_prefixes||[]).length||/^(dhcpv6|6in4|6rd|6to4|dslite|map)$/.test(i.proto||''));
 const lan=interfaces.flatMap(i=>(i.ipv6_assigned||[]).map(prefix=>({prefix,iface:i.name})));
 const wanAddresses=upstream.flatMap(i=>i.addresses6||[]).filter(a=>ipv6Scope(a)!=='link-local');
 const withV6=clients.filter(c=>(c.ipv6||[]).length);
 const withGlobal=withV6.filter(c=>(c.ipv6||[]).some(a=>ipv6Scope(a)==='global'));
 const routable=delegated.length>0||wanAddresses.some(a=>ipv6Scope(a)==='global');
 return {delegated,upstream,lan,wanAddresses,withV6:withV6.length,withGlobal:withGlobal.length,total:clients.length,routable,
  any:routable||lan.length>0||withV6.length>0||interfaces.some(i=>(i.addresses6||[]).length)};
}

export function IPv6Panel({data}:{data:Dashboard}){
 const snap=data.snapshot,demo=data.mode==='demo';
 if(!snap)return null;
 const s=ipv6Summary(snap.interfaces,snap.clients),n=snap.ipv6_neighbors;
 const upstream=s.upstream[0];
 const neighbor=!n||!n.enabled?'Not enabled. Re-run the connect-router script once to allow the read-only IPv6 neighbor read.'
  :n.verified?`${s.withV6} of ${s.total} devices have IPv6 neighbor entries${s.withV6?`; ${s.withGlobal} with a global address`:''}.`
  :`Not verified: ${n.error||'read failed'}. Other monitoring is unaffected.`;
 return <section className="panel ipv6-panel"><div className="panel-heading"><div><h2>IPv6 <span className={`badge ${demo?'amber':s.delegated.length?'green':'amber'}`}>{demo?'Sample':s.delegated.length?'Prefix delegated':s.routable?'WAN address only':s.any?'Local only':'Not reported'}</span></h2><p>{demo?'Sample IPv6 using documentation prefixes':'From netifd interface status and the IPv6 neighbor table; a prefix does not prove Internet reachability'}</p></div><Globe size={19}/></div>
 {!s.any&&!demo?<div className="empty">The router reported no IPv6 addresses or prefixes. Your provider may not offer IPv6, or the wan6 interface is disabled.</div>:
 <dl className="facts">
  <dt>Upstream</dt><dd>{upstream?<>{upstream.name} · {upstream.up?'Up':'Down'}{upstream.proto?` · ${upstream.proto}`:''}</>:'No IPv6 upstream interface'}</dd>
  <dt>Delegated prefix</dt><dd className="mono">{s.delegated.length?s.delegated.map(p=><span className="ipv6-line" key={p.iface+p.prefix}>{p.prefix}{lifetime(p.valid)&&<small> valid {lifetime(p.valid)}</small>}</span>):'None'}</dd>
  <dt>LAN prefixes</dt><dd className="mono">{s.lan.length?s.lan.map(p=><span className="ipv6-line" key={p.iface+p.prefix}>{p.prefix}<small> {p.iface} · {SCOPE_LABEL[ipv6Scope(p.prefix)]}</small></span>):'None assigned'}</dd>
  <dt>Router WAN address</dt><dd className="mono">{s.wanAddresses.length?s.wanAddresses.map(a=><span className="ipv6-line" key={a}>{a}</span>):'None'}</dd>
  <dt>Devices</dt><dd>{neighbor}</dd>
 </dl>}
 </section>;
}

/** Address list for the device drawer, labelled by scope. */
export function IPv6List({addresses}:{addresses:string[]}){
 return <>{addresses.map(a=><span className="ipv6-line mono" key={a}>{a}<small> {SCOPE_LABEL[ipv6Scope(a)]}</small></span>)}</>;
}
