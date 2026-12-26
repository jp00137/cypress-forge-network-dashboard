import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ipv6Scope,primaryIpv6,ipv6Summary,IPv6Panel} from '../.test-build/ipv6.mjs';
import {inventoryRows} from '../.test-build/identification.mjs';
import {differences} from '../.test-build/workspace.mjs';

const wan6={name:'wan6',device:'eth0',up:true,proto:'dhcpv6',addresses:[],counters:{},addresses6:['2001:db8:ff00::2a7/128'],ipv6_prefixes:[{prefix:'2001:db8:7a1c::/56',valid:7200,assigned:{lan:'2001:db8:7a1c:10::/64'}}],ipv6_assigned:[]};
const lan={name:'lan',device:'br-lan',up:true,proto:'static',addresses:['192.168.1.1'],counters:{},addresses6:['2001:db8:7a1c:10::1/64'],ipv6_prefixes:[],ipv6_assigned:['2001:db8:7a1c:10::/64','fd4e:1c2a:9b30::/64']};
const client=(mac,ipv6)=>({id:mac,mac,name:mac,ip:'192.168.1.2',source:'x',state:'STALE',evidence:'confirmed',ipv6});
const dash=(over={})=>({mode:'live',verified:true,stale:false,failures:0,history:[],events:[],devices:[],retention_days:7,
 snapshot:{timestamp:1,mode:'live',router:{},interfaces:[wan6,lan],clients:[client('aa:bb:cc:dd:ee:01',['2001:db8:7a1c:10::50','fe80::1']),client('aa:bb:cc:dd:ee:02',['fe80::2']),client('aa:bb:cc:dd:ee:03',[])],ipv6_neighbors:{enabled:true,verified:true,error:null}},...over});

test('scope classification',()=>{
 assert.equal(ipv6Scope('fe80::1'),'link-local');assert.equal(ipv6Scope('FEBF::1'),'link-local');
 assert.equal(ipv6Scope('fd4e:1c2a::1/64'),'ula');assert.equal(ipv6Scope('fc00::1'),'ula');
 assert.equal(ipv6Scope('2001:db8::1'),'global');assert.equal(ipv6Scope('fec0::1'),'global');
});
test('primary address prefers global then ULA',()=>{
 assert.equal(primaryIpv6(['fe80::1','fd00::1','2001:db8::1']),'2001:db8::1');
 assert.equal(primaryIpv6(['fe80::1','fd00::1']),'fd00::1');
 assert.equal(primaryIpv6([]),null);assert.equal(primaryIpv6(undefined),null);
});
test('summary finds delegation, LAN prefixes and device counts',()=>{
 const s=ipv6Summary([wan6,lan],dash().snapshot.clients);
 assert.equal(s.delegated[0].prefix,'2001:db8:7a1c::/56');assert.equal(s.lan.length,2);
 assert.equal(s.withV6,2);assert.equal(s.withGlobal,1);assert.equal(s.total,3);assert.ok(s.routable);
});
test('panel shows prefix, lifetime and neighbor status',()=>{
 const html=renderToStaticMarkup(React.createElement(IPv6Panel,{data:dash()}));
 assert.match(html,/Prefix delegated/);assert.match(html,/2001:db8:7a1c::\/56/);assert.match(html,/valid 2 h 0 min/);
 assert.match(html,/2 of 3 devices/);assert.match(html,/ULA/);
});
test('a global WAN address without a delegated prefix is not shown as delegation',()=>{
 const wanOnly=dash();wanOnly.snapshot.interfaces=[{...wan6,ipv6_prefixes:[]},{...lan,addresses6:[],ipv6_assigned:[]}];wanOnly.snapshot.clients=[];
 const html=renderToStaticMarkup(React.createElement(IPv6Panel,{data:wanOnly}));
 assert.doesNotMatch(html,/Prefix delegated/);assert.match(html,/badge amber">WAN address only</);assert.match(html,/2001:db8:ff00::2a7/);
 const local=dash();local.snapshot.interfaces=[{...wan6,addresses6:[],ipv6_prefixes:[]},{...lan,addresses6:[],ipv6_assigned:['fd4e:1c2a:9b30::/64']}];
 assert.match(renderToStaticMarkup(React.createElement(IPv6Panel,{data:local})),/Local only/);
});
test('panel is honest when IPv6 is absent or the read is off or refused',()=>{
 const none=dash();none.snapshot.interfaces=[{...lan,addresses6:[],ipv6_assigned:[]}];none.snapshot.clients=[];none.snapshot.ipv6_neighbors={enabled:false,verified:false,error:null};
 assert.match(renderToStaticMarkup(React.createElement(IPv6Panel,{data:none})),/reported no IPv6/);
 const off=dash();off.snapshot.ipv6_neighbors={enabled:false,verified:false,error:null};
 assert.match(renderToStaticMarkup(React.createElement(IPv6Panel,{data:off})),/connect-router/);
 const bad=dash();bad.snapshot.ipv6_neighbors={enabled:true,verified:false,error:'Router gate does not allow the IPv6 read yet'};
 const html=renderToStaticMarkup(React.createElement(IPv6Panel,{data:bad}));
 assert.match(html,/Not verified: Router gate/);assert.doesNotMatch(html,/class="badge green"[^<]*Local/);
 const old=dash();delete old.snapshot.ipv6_neighbors;
 assert.match(renderToStaticMarkup(React.createElement(IPv6Panel,{data:old})),/Not enabled/);
});
test('CSV appends IPv6 without moving existing columns',()=>{
 const rows=inventoryRows([client('aa:bb:cc:dd:ee:01',['2001:db8::5','fe80::5'])],{},'live',false);
 assert.equal(rows[0][4],'IP address');assert.equal(rows[0].at(-1),'IPv6 addresses');assert.equal(rows[1].at(-1),'2001:db8::5 fe80::5');
});
test('comparison reports a delegated prefix change',()=>{
 const a=dash().snapshot,b=structuredClone(a);b.interfaces[0].ipv6_prefixes[0].prefix='2001:db8:9999::/56';
 assert.ok(differences(a,b).some(r=>r.subject==='wan6 delegated IPv6 prefix'&&r.after==='2001:db8:9999::/56'));
});
