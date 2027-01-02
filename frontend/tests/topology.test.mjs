import {test} from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {wanFlow,clientGroups,ClientTypes} from '../.test-build/topology.mjs';

const client=(mac,name)=>({id:mac,mac,name,ip:'192.168.1.9',source:'x',state:'STALE',evidence:'confirmed'});
const live={mode:'live',verified:true,stale:false,snapshot:{rx_mbps:20,tx_mbps:2}};

test('WAN flow needs a current verified reading',()=>{
 assert.ok(wanFlow(live,false));
 assert.equal(wanFlow(null,false),null);
 assert.equal(wanFlow({...live,stale:true},false),null);
 assert.equal(wanFlow({...live,verified:false},false),null);
 assert.equal(wanFlow(live,true),null);
 assert.equal(wanFlow({...live,snapshot:{rx_mbps:null,tx_mbps:null}},false),null);
 assert.ok(wanFlow({...live,mode:'demo',verified:false},false));
});
test('WAN flow is faster and thicker with more traffic, and still when idle',()=>{
 const f=wanFlow(live,false);
 assert.ok(f.rx.seconds<f.tx.seconds);assert.ok(f.rx.width>f.tx.width);
 const idle=wanFlow({...live,snapshot:{rx_mbps:0,tx_mbps:null}},false);
 assert.equal(idle.rx,null);assert.equal(idle.tx,null);
 const huge=wanFlow({...live,snapshot:{rx_mbps:1e9,tx_mbps:1}},false);
 assert.ok(huge.rx.seconds>=.4);assert.ok(huge.rx.width<=6);
});
test('client groups prefer the saved icon, then the name hint, then not sorted',()=>{
 const clients=[client('aa:bb:cc:dd:ee:01','iPhone-12'),client('aa:bb:cc:dd:ee:02','iPhone-13'),client('aa:bb:cc:dd:ee:03','mystery'),client('aa:bb:cc:dd:ee:04','Roku-4')];
 const groups=clientGroups(clients,{'aa:bb:cc:dd:ee:02':{icon:'server'},'aa:bb:cc:dd:ee:04':{icon:'device'}});
 assert.deepEqual(groups.map(g=>[g.type,g.clients.length]),[['phone',1],['tv',1],['server',1],['device',1]]);
 assert.equal(groups.reduce((n,g)=>n+g.clients.length,0),clients.length);
 assert.deepEqual(clientGroups([],{}),[]);
 assert.equal(clientGroups([client('aa:bb:cc:dd:ee:05','x')],{'aa:bb:cc:dd:ee:05':{icon:'constructor'}})[0].type,'device');
});
test('client types render as labelled toggle buttons with one line each',()=>{
 const groups=clientGroups([client('aa:bb:cc:dd:ee:01','iPhone-12'),client('aa:bb:cc:dd:ee:03','mystery')],{});
 const html=renderToStaticMarkup(React.createElement(ClientTypes,{groups,selected:'phone',onSelect(){},icons:{}}));
 assert.equal((html.match(/<path/g)||[]).length,2);assert.equal((html.match(/aria-pressed="true"/g)||[]).length,1);
 assert.match(html,/Phones &amp; tablets/);assert.match(html,/Not sorted/);assert.match(html,/1 device</);
});
