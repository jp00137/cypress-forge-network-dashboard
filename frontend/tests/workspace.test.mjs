import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {restore,csvCell,differences,Ports,Events,Alerts,mergeDeviceLabels,DeviceLabelImport,setDeviceType} from '../.test-build/workspace.mjs';
import {PortTelemetry,portState,portSpeed} from '../.test-build/PortTelemetry.mjs';
import {FirewallPanel,configuredSummary,PortForwards} from '../.test-build/FirewallView.mjs';
import {DHCPPanel,poolRange} from '../.test-build/DHCPView.mjs';
const prefs=()=>({profiles:{},manual:{},ports:{},filters:[],alerts:{enabled:true,memory:85,failures:3,newDevices:true}});
const backup=()=>({version:2,mode:'demo',preferences:prefs()});
const snapshot=()=>({mode:'live',timestamp:1000,router:{name:'MX64',model:'MX64',ip:'192.168.1.1',release:'test',uptime:100,memory:25,load:.2},interfaces:[{name:'lan',device:'br-lan',up:true,addresses:['192.168.1.1'],counters:{rx:123,tx:456}}],clients:[{id:'a',mac:'aa:bb:cc:dd:ee:ff',name:'Laptop',ip:'192.168.1.2',state:'STALE',source:'Neighbor table',evidence:'confirmed'}],rx_mbps:null,tx_mbps:null});
const data=()=>({mode:'demo',snapshot:snapshot(),history:[],events:[],devices:[],failures:0,verified:false,stale:false,retention_days:7});
test('restores valid profiles without mixing modes',()=>{const f=backup();f.preferences.profiles['aa:bb:cc:dd:ee:ff']={name:'Office',icon:'computer',notes:'Local note',tag:'Work',trusted:true,attachment:'Deco 1'};assert.equal(restore(f,'demo').profiles['aa:bb:cc:dd:ee:ff'].name,'Office');assert.throws(()=>restore(f,'live'),/cannot be mixed/)});
test('setting a device type keeps the rest of the profile and survives a backup',()=>{
 const mac='aa:bb:cc:dd:ee:ff',p=prefs();p.profiles[mac]={name:'Office',icon:'device',notes:'Mine',tag:'Work',trusted:true,attachment:'Deco 1'};
 const before=structuredClone(p),next=setDeviceType(p,mac,'computer');
 assert.deepEqual(next.profiles[mac],{...before.profiles[mac],icon:'computer'});assert.deepEqual(p,before);
 const fresh=setDeviceType(prefs(),mac,'tv');assert.deepEqual(fresh.profiles[mac],{name:'',icon:'tv',notes:'',tag:'',trusted:false,attachment:''});
 const f=backup();f.preferences=fresh;assert.equal(restore(f,'demo').profiles[mac].icon,'tv');
 assert.equal(setDeviceType(next,mac,'device').profiles[mac].icon,'device');assert.equal(setDeviceType(p,mac,'constructor'),p);
});
test('rejects cyclic topology and malformed thresholds',()=>{const f=backup();f.preferences.manual={'deco-1':{name:'A',notes:'',parent:'deco-2'},'deco-2':{name:'B',notes:'',parent:'deco-1'}};assert.throws(()=>restore(f,'demo'),/loop/);const b=backup();b.preferences.alerts.memory=101;assert.throws(()=>restore(b,'demo'),/thresholds/)});
test('rejects unknown object keys and oversized notes',()=>{const f=backup();f.preferences.profiles=JSON.parse('{"__proto__":{"name":"bad"}}');assert.throws(()=>restore(f,'demo'),/profile/);const b=backup();b.preferences.ports.Internet={interface:'wan',label:'WAN',connected:'ISP',notes:'x'.repeat(2001)};assert.throws(()=>restore(b,'demo'),/oversized/)});
test('CSV neutralizes spreadsheet formulas and escapes quoted text',()=>{assert.equal(csvCell('=HYPERLINK("bad")'),'"\'=HYPERLINK(""bad"")"');assert.equal(csvCell('a,"b"'),'"a,""b"""')});
test('comparison detects IP and interface changes without claiming offline',()=>{const a=snapshot(),b=structuredClone(a);b.clients=[];b.interfaces[0].up=false;const result=differences(a,b);assert.ok(result.some(x=>x.after.includes('not necessarily offline')));assert.ok(result.some(x=>x.subject==='lan state'&&x.after==='Down'));assert.deepEqual(differences(a,a),[])});
test('port view keeps bridge and physical evidence separate',()=>{const p=prefs();p.ports.Internet={interface:'lan',label:'Manual uplink',notes:'',connected:''};const html=renderToStaticMarkup(React.createElement(Ports,{data:data(),prefs:p,save(){}}));assert.ok(html.includes('Unknown · not collected'));assert.ok(html.includes('NAME-MATCHED SOCKET VIEW'));assert.ok(html.includes('Sample readings only'));assert.ok(html.includes('br-lan'));assert.ok(!html.includes('1 Gbps'))});
test('demo does not produce live attention notices or invented events',()=>{const d=data();d.failures=20;d.snapshot.router.memory=99;assert.equal(renderToStaticMarkup(React.createElement(Alerts,{data:d,prefs:prefs()})),'');assert.ok(renderToStaticMarkup(React.createElement(Events,{data:d})).includes('Live events will appear after SSH access is verified'))});
test('live alerts honor trust and configured thresholds',()=>{const d=data();d.mode='live';d.verified=true;d.failures=3;const p=prefs();const html=renderToStaticMarkup(React.createElement(Alerts,{data:d,prefs:p}));assert.ok(html.includes('3 consecutive'));assert.ok(html.includes('not marked recognized'));p.alerts.enabled=false;assert.equal(renderToStaticMarkup(React.createElement(Alerts,{data:d,prefs:p})), '')});
test('label import fills missing fields without changing saved annotations or recognition',()=>{const p=prefs(),mac='aa:bb:cc:dd:ee:ff';p.profiles[mac]={name:'My saved name',icon:'computer',notes:'My note',tag:'Work',trusted:true,attachment:''};const original=structuredClone(p);const file={kind:'cypress-device-labels',version:1,mode:'live',devices:[{mac:mac.toUpperCase().replaceAll(':','-'),name:'Imported name',notes:'Imported note',attachment:'Office · observed 2026-11-14',trusted:false}]};const result=mergeDeviceLabels(file,p,'live');assert.deepEqual(p,original);assert.equal(result.preferences.profiles[mac].name,'My saved name');assert.equal(result.preferences.profiles[mac].notes,'My note');assert.equal(result.preferences.profiles[mac].icon,'computer');assert.equal(result.preferences.profiles[mac].trusted,true);assert.deepEqual(result.changes[0].fields,['attachment']);assert.equal(result.preferences.manual,p.manual);assert.equal(mergeDeviceLabels(file,result.preferences,'live').changes.length,0)});
test('label imports reject duplicates, invalid MACs, excessive text and wrong mode',()=>{const file={kind:'cypress-device-labels',version:1,mode:'live',devices:[{mac:'aa:bb:cc:dd:ee:ff',name:'Office'}]};assert.throws(()=>mergeDeviceLabels(file,prefs(),'demo'),/live|demo/);assert.throws(()=>mergeDeviceLabels({...file,devices:[...file.devices,...file.devices]},prefs(),'live'),/duplicate/);assert.throws(()=>mergeDeviceLabels({...file,devices:[{mac:'__proto__',name:'x'}]},prefs(),'live'),/MAC/);assert.throws(()=>mergeDeviceLabels({...file,devices:[{mac:'aa:bb:cc:dd:ee:ff',notes:'x'.repeat(2001)}]},prefs(),'live'),/oversized/)});
test('label import screen explains additive import and historical evidence',()=>{const html=renderToStaticMarkup(React.createElement(DeviceLabelImport,{mode:'live',prefs:prefs(),save(){}}));assert.ok(html.includes('Bulk device labels'));assert.ok(html.includes('preserve existing values'));assert.ok(html.includes('does not mark devices recognized'))});
const systemPort=(name='lan4')=>({name,present:true,up:true,carrier:true,speed_mbps:1000,duplex:'Full',autoneg:true,bridge:'br-lan',conduit:'eth0',counters:{rx:1234,tx:4321,rx_errors:0,rx_dropped:21,tx_errors:0,tx_dropped:0},rx_mbps:null,tx_mbps:null});
test('system port states distinguish administrative up from actual carrier',()=>{const p=systemPort();assert.equal(portSpeed(p),'1 Gbps');p.carrier=false;assert.equal(portState(p),'No link detected');assert.equal(portSpeed(p),'Unknown');p.carrier=null;assert.equal(portState(p),'Unknown');p.present=false;assert.equal(portState(p),'Not present')});
test('port telemetry renders reported speeds and bridge evidence with stale warning',()=>{const d=data();d.mode='live';d.stale=true;d.snapshot.ports=[systemPort()];const html=renderToStaticMarkup(React.createElement(PortTelemetry,{data:d}));assert.ok(html.includes('1 Gbps'));assert.ok(html.includes('full duplex'));assert.ok(html.includes('br-lan'));assert.ok(html.includes('STALE / retained data'));assert.ok(html.includes('owner-confirmed cable labels'));assert.ok(html.includes('not an extra external socket'))});
test('old six-read snapshots do not manufacture physical observations',()=>{const html=renderToStaticMarkup(React.createElement(PortTelemetry,{data:data()}));assert.ok(html.includes('NOT COLLECTED'));assert.ok(html.includes('six-read collector'));assert.ok(!html.includes('1 Gbps'))});
test('integrated schematic displays real link data and preserves owner labels',()=>{const p=prefs();p.ports.Internet={interface:'wan',label:'ISP WAN',notes:'Owner note',connected:'ISP gateway'};const d=data();d.mode='live';d.snapshot.ports=[systemPort('wan')];const html=renderToStaticMarkup(React.createElement(Ports,{data:d,prefs:p,save(){}}));assert.ok(html.includes('data-link="up"'));assert.ok(html.includes('ISP WAN'));assert.ok(html.includes('ISP gateway'));assert.ok(html.includes('1 Gbps'));assert.ok(html.includes('name-based mapping'));assert.ok(html.includes('Owner note'))});
test('disabled firewall view never suggests missing collection means no firewall',()=>{const d={mode:'live',enabled:false,verified:false,stale:true,interval:300,error:null,failures:0,snapshot:null};const html=renderToStaticMarkup(React.createElement(FirewallPanel,{data:d}));assert.ok(html.includes('Firewall collection is not enabled'));assert.ok(html.includes('does not mean the router has no firewall'));assert.ok(!html.includes('>0</strong>'))});
test('configuration explanations retain unknown fields and do not simulate access',()=>{const section={id:'s1',order:1,type:'rule',name:'https',label:'HTTPS',enabled:false,options:{src:'lan',dest:'wan',target:'ACCEPT',proto:['tcp','udp'],dest_port:'443'}};assert.ok(configuredSummary(section).includes('tcp, udp'));const d={mode:'live',enabled:true,verified:true,stale:false,interval:300,error:null,failures:0,snapshot:{timestamp:1000,config:[section],config_raw:'config rule',active:{rules:[],chains:[],objects:[],raw:{nftables:[]}}}};const html=renderToStaticMarkup(React.createElement(FirewallPanel,{data:d}));assert.ok(html.includes('Committed /etc/config/firewall'));assert.ok(html.includes('Disabled'));assert.ok(html.includes('does not simulate packet traversal'));assert.ok(html.includes('dest_port'))});
test('DHCP range derives from subnet and explicit offsets without inventing unknown values',()=>{const interfaces=[{name:'lan',ipv4:[{address:'192.168.1.1',mask:24}]}];assert.deepEqual(poolRange({interface:'lan',start:'100',limit:'150'},interfaces),{first:'192.168.1.100',last:'192.168.1.249',count:150,interface:'lan'});assert.equal(poolRange({interface:'lan',start:'100',limit:'150'},[]),null);assert.equal(poolRange({interface:'lan',start:'100',limit:'200'},interfaces),null);assert.equal(poolRange({interface:'lan',start:'0',limit:'5'},interfaces),null);assert.equal(poolRange({interface:'lan'},interfaces),null)});
test('DHCP view distinguishes staged configuration from disabled service',()=>{const d={mode:'live',enabled:false,verified:false,stale:true,interval:300,error:null,failures:0,snapshot:null};const html=renderToStaticMarkup(React.createElement(DHCPPanel,{data:d,network:data(),prefs:prefs()}));assert.ok(html.includes('collection is not enabled'));assert.ok(html.includes('does not mean DHCP or DNS is disabled'));assert.ok(!html.includes('192.168.1.100'))});
test('DHCP configured pool, ignored WAN and external references remain distinct',()=>{const section=(name,options)=>({id:name,type:'dhcp',name,label:name,order:1,enabled:true,options});const d={mode:'live',enabled:true,verified:true,stale:false,interval:300,error:null,failures:0,snapshot:{timestamp:1000,config:[],config_raw:'config dhcp',pools:[section('lan',{interface:'lan',start:'100',limit:'150',leasetime:'12h',dhcpv6:'server',ra:'server'}),section('wan',{interface:'wan',ignore:'1'})],dnsmasq:[section('dnsmasq',{domain:'lan',readethers:'1',resolvfile:'/tmp/resolv.conf.d/resolv.conf.auto'})],reservations:[],records:[],odhcpd:[]}};const network=data();network.snapshot.interfaces=[{name:'lan',device:'br-lan',up:true,addresses:['192.168.1.1'],ipv4:[{address:'192.168.1.1',mask:24}],counters:{}}];const html=renderToStaticMarkup(React.createElement(DHCPPanel,{data:d,network,prefs:prefs()}));assert.ok(html.includes('192.168.1.100'));assert.ok(html.includes('192.168.1.249'));assert.ok(html.includes('Ignored by DHCP configuration'));assert.ok(html.includes('their contents and DNS query logs are not read'));assert.ok(html.includes('12h'))});

test('port forwards distinguish saved redirects, disabled entries and unknown defaults',()=>{
 const section={id:'r1',order:1,type:'redirect',label:'Camera',enabled:false,options:{src:'wan',src_dport:'8443',dest:'lan',dest_ip:'192.168.1.10',dest_port:'443',proto:['tcp','udp']}};
 const html=renderToStaticMarkup(React.createElement(PortForwards,{sections:[section]}));
 assert.ok(html.includes('Camera'));assert.ok(html.includes('Disabled'));assert.ok(html.includes('8443'));assert.ok(html.includes('192.168.1.10'));assert.ok(html.includes('tcp, udp'));assert.ok(html.includes('Defaults and effective behavior are not inferred'));
 const empty=renderToStaticMarkup(React.createElement(PortForwards,{sections:[{...section,type:'rule'}]}));assert.ok(empty.includes('does not prove there are no active NAT mappings'));assert.ok(!empty.includes('Camera'));
});

import {identifyDevice,IdentificationFacts} from '../.test-build/identification.mjs';
test('offline registry skips private, multicast and invalid MAC addresses',()=>{
 const c={mac:'30:68:93:00:00:01',name:'ap-node',ip:'192.168.1.20'};
 assert.match(identifyDevice(c).vendor,/TP.LINK/i);
 for(const mac of ['32:68:93:00:00:01','ff:ff:ff:ff:ff:ff','garbage','00:00:00:00:00:00'])assert.equal(identifyDevice({...c,mac}).vendor,null);
 assert.equal(identifyDevice({...c,mac:'FE-00-00-00-00-03'}).privateMac,true);
 assert.equal(identifyDevice({...c,mac:'ce:00:00:00:00:85'}).vendor,null);
});
test('hostname hints do not modify profiles, observations or recognition',()=>{
 const c={mac:'ce:00:00:00:00:85',name:'Sam-s-Tab-S9-FE',ip:'192.168.1.50'};
 const original=structuredClone(c),p=prefs();p.profiles[c.mac]={name:'Keep me',trusted:true};const saved=structuredClone(p);
 const hint=identifyDevice(c);assert.equal(hint.friendlyName,"Sam's Tab S9 FE");assert.equal(hint.icon,'phone');
 assert.deepEqual(c,original);assert.deepEqual(p,saved);
 assert.equal(identifyDevice({...c,name:c.ip}).friendlyName,null);
 assert.ok(renderToStaticMarkup(React.createElement(IdentificationFacts,{client:c})).includes('Lookup skipped'));
});
test('hostname words suggest a category only as whole words',()=>{
 const icon=name=>identifyDevice({mac:'ce:00:00:00:00:85',name,ip:'192.168.1.50'}).icon;
 const expected={tv:['Living room TV','TV2','bedroom_tv','Chromecast','Android-TV','58HisenseRokuTV'],phone:['Mobile device','Tablet','Kitchen-Tablet','Work-Phone','iPhone-12','Galaxy-S24'],
  computer:['Workstation','Office-PC','PC1','iMac','Chromebook','DESKTOP-4F2K','LAPTOP-9Q1'],server:['media-server','NAS','home_nas','DiskStation'],
  camera:['Front-Cam','cam2','Driveway camera'],iot:['Smart speaker','Echo-Dot','Thermostat','smart-plug-3','wiz_ab12cd'],printer:['Print-Server-Brother','HP-LaserJet']};
 for(const [type,names] of Object.entries(expected))for(const name of names)assert.equal(icon(name),type,name);
 for(const name of ['Home office','Titan','lwip0','Nashville','Campbell','Camille','automobile','upcoming','gramophone','observer','tvar','echoes','unknown','192.168.1.50'])assert.equal(icon(name),null,name);
});

import {reviewMatch,inventoryRows} from '../.test-build/identification.mjs';
test('inventory review separates owner recognition, private addresses and missing registrants',()=>{
 const c={mac:'ce:00:00:00:00:85',name:'Tablet',ip:'192.168.1.2',state:'STALE',source:'DHCP lease'};
 assert.equal(reviewMatch(c,{},'private'),true);assert.equal(reviewMatch(c,{},'unknown-vendor'),false);assert.equal(reviewMatch(c,{},'unrecognized'),true);
 assert.equal(reviewMatch(c,{[c.mac]:{trusted:true}},'unrecognized'),false);
 assert.equal(reviewMatch({...c,mac:'00:00:00:00:00:00'},{},'unknown-vendor'),true);
});
test('inventory export preserves annotations separately from observed facts and labels stale evidence',()=>{
 const c={mac:'ce:00:00:00:00:85',name:'Observed',ip:'192.168.1.2',state:'STALE',source:'DHCP lease',last_seen:1000};
 const p={[c.mac]:{name:'My label',trusted:false,attachment:'Office (manual)',notes:'=formula',tag:'Home'}};
 const rows=inventoryRows([c],p,'live',true);assert.equal(rows.length,2);assert.equal(rows[1][1],'Stale / retained');assert.equal(rows[1][2],'My label');assert.equal(rows[1][3],'Observed');assert.equal(rows[1][6],'');assert.equal(rows[1][8],'No');assert.equal(rows[1][14],new Date(1000000).toISOString());assert.ok(csvCell(rows[1][11]).startsWith('"\''));
});

import {deviceEvents,DeviceActivity} from '../.test-build/DeviceActivity.mjs';
test('device activity matches exact MAC identities and hides live events in demo',()=>{
 const d=data();d.mode='live';d.events=[{id:1,ts:10,subject:'AA-BB-CC-DD-EE-FF',kind:'address_changed',message:'IP changed',severity:'info'},{id:2,ts:20,subject:'aa:bb:cc:dd:ee:ff',kind:'device_missing',message:'Connectivity unknown',severity:'info'},{id:3,ts:30,subject:'router',kind:'router_reboot',message:'aa:bb:cc:dd:ee:ff in unrelated text',severity:'info'}];
 assert.deepEqual(deviceEvents(d,'aa:bb:cc:dd:ee:ff').map(e=>e.id),[2,1]);d.mode='demo';assert.deepEqual(deviceEvents(d,'aa:bb:cc:dd:ee:ff'),[]);
});
test('device timeline explains limited event window and retained status without inventing events',()=>{
 const d=data();d.mode='live';d.stale=true;const html=renderToStaticMarkup(React.createElement(DeviceActivity,{data:d,client:snapshot().clients[0]}));assert.ok(html.includes('Collection is stale'));assert.ok(html.includes('up to 200'));assert.ok(html.includes('No matching events in the loaded window'));assert.ok(html.includes('private MAC change'));assert.ok(!html.includes('IP changed'));
});
