// @ts-nocheck — kiểm thử luật cũ, dữ liệu game là .mjs không kiểu
import {test} from 'node:test';
import assert from 'node:assert/strict';
// Chuyển từ muvie-bouquet/tests/game.test.mjs: khóa (token) giờ do nền tảng quản lý, engine nhận thẳng id người chơi.
import {createState,join,mutate,view,rank} from '../lib/scenarios/bouquet/engine';
import {roles,catalog} from '../lib/scenarios/bouquet/game-data.mjs';
function setup(){const r:any=createState('12345678'),keys:any={};roles.forEach((p:any)=>{join(r,p.id,p.name);keys[p.id]=p.id});return {r,keys}}
test('Phân vai duy nhất, bảo vệ DM và không lộ khóa người chơi',()=>{const {r,keys}=setup();assert.throws(()=>mutate(r,keys[roles[0].id],'stage',{stage:1}));const v=view(r,keys[roles[0].id]);assert.equal(v.dm,undefined);assert.equal(v.players[roles[1].id].token,undefined);assert.equal(v.posts.length,0);});
test('Mở nội dung đúng mốc, không nhảy cóc và đợi đủ sáu bài',()=>{const {r,keys}=setup();assert.throws(()=>mutate(r,'dm','stage',{stage:2}));mutate(r,'dm','stage',{stage:1});assert.equal(view(r,keys[roles[0].id]).posts.length,6);mutate(r,'dm','stage',{stage:2});assert.equal(view(r,keys[roles[0].id]).posts.length,9);roles.forEach((p:any)=>mutate(r,keys[p.id],'post',{text:'Kỷ niệm <3'}));assert.throws(()=>mutate(r,keys[roles[0].id],'post',{text:'Lần hai'}));mutate(r,'dm','stage',{stage:3});assert.throws(()=>mutate(r,'dm','stage',{stage:2}));});
test('DM có thể mở mốc tiếp dù còn thiếu bài cảm nghĩ',()=>{const {r}=setup();mutate(r,'dm','stage',{stage:1});mutate(r,'dm','stage',{stage:2});mutate(r,'dm','stage',{stage:3});assert.equal(r.posts.filter((p:any)=>p.slot===1).length,0);r.stage=4;mutate(r,'dm','stage',{stage:5});mutate(r,'dm','stage',{stage:6});assert.equal(r.posts.filter((p:any)=>p.slot===2||p.slot===3).length,0);});
test('Chọn trùng miễn phí; chọn khác cộng cả hai khoản; không tính hai lần',()=>{const {r,keys}=setup();r.stage=3;assert.throws(()=>mutate(r,'dm','settle'));roles.forEach((p:any)=>{const memberIndex=roles.filter((x:any)=>x.pair===p.pair).findIndex((x:any)=>x.id===p.id);mutate(r,keys[p.id],'choose',{round:0,choices:[p.pair===1?memberIndex:0]})});const secret=view(r,keys[roles[0].id]);assert.equal(secret.answers[0].mine[0],0);assert.equal(secret.answers[0][roles[1].id],undefined);mutate(r,'dm','settle');assert.equal(r.balances[0],100000);assert.equal(r.balances[1],100000-catalog[0][0][1]-catalog[0][1][1]);const before=[...r.balances];assert.throws(()=>mutate(r,'dm','settle'));assert.deepEqual(r.balances,before);mutate(r,'dm','round');assert.equal(r.round,1);});
test('Vòng nhiều lựa chọn: giao tài trợ, hiệu đối xứng tính phí',()=>{const {r,keys}=setup();r.stage=3;r.round=3;roles.forEach((p:any,i:number)=>mutate(r,keys[p.id],'choose',{round:3,choices:i%2?[1,2]:[0,1]}));mutate(r,'dm','settle');assert.deepEqual(r.balances,[96700,96700,96700]);});
test('Mua nhanh: mỗi người có giờ riêng; quá hạn không mua được; nộp rỗng được',()=>{const {r,keys}=setup();r.stage=3;r.round=4;assert.throws(()=>mutate(r,keys[roles[0].id],'shop-open'));mutate(r,'dm','shop-start');const k=keys[roles[0].id];mutate(r,k,'shop-open');mutate(r,k,'buy',{item:0});assert.throws(()=>mutate(r,k,'buy',{item:0}));r.shopping[roles[0].id].started=Date.now()-10001;assert.throws(()=>mutate(r,k,'buy',{item:1}));mutate(r,k,'shop-done');assert.deepEqual(r.answers[4][roles[0].id],[0]);const k2=keys[roles[1].id];mutate(r,k2,'shop-open');mutate(r,k2,'shop-done');assert.deepEqual(r.answers[4][roles[1].id],[]);});
test('Mua nhanh chốt danh sách chọn cục bộ trong một lần gửi',()=>{const {r,keys}=setup();r.stage=3;r.round=4;mutate(r,'dm','shop-start');const k=keys[roles[0].id];mutate(r,k,'shop-open');mutate(r,k,'shop-done',{choices:[0,1,1]});assert.deepEqual(r.answers[4][roles[0].id],[0,1]);assert.equal(r.shopping[roles[0].id].done,true);});
test('Xếp hạng: dương ít nhất thắng; âm ít nhất khi tất cả âm; đồng hạng',()=>{assert.deepEqual(rank([100,20,-1]).map((p:any)=>p.pair),[1,0,2]);assert.deepEqual(rank([-100,-20,-1]).map((p:any)=>p.pair),[2,1,0]);assert.equal(rank([0,2,3])[0].pair,1);assert.equal(rank([20,20,100])[0].balance,20);});
test('Phòng đóng chặn ghi, vẫn xem và không lộ token trong xuất phòng',()=>{const {r,keys}=setup();mutate(r,'dm','close');assert.throws(()=>mutate(r,keys[roles[0].id],'like',{id:'story-1'}));assert.throws(()=>join(r,'sai','tên'));assert.equal(view(r,'dm').closed,true);});

// ---- Bảng tin: một dòng thời gian duy nhất, mới nhất ở trên (giao diện lật ngược mảng từ cũ → mới) ----
import {mock} from 'node:test';
const labels=(r:any,who:string)=>view(r,who).posts.map((p:any)=>p.number?`#${p.number}`:p.id==='official'?'official':`L${p.slot}:${p.role}`);
const tick=(ms=10)=>mock.timers.tick(ms);

test('Bảng tin: bản tin mở ở mốc 5 nằm SAU (mới hơn) cảm nghĩ viết ở mốc 2 và 4, không bị chôn dưới chúng',()=>{
  mock.timers.enable({apis:['Date'],now:1_000_000});
  try{
    const {r,keys}=setup();const a=roles[0].id,b=roles[1].id;
    tick();mutate(r,'dm','stage',{stage:1});tick();mutate(r,'dm','stage',{stage:2});
    tick();mutate(r,keys[a],'post',{text:'lượt 1'});
    tick();mutate(r,'dm','stage',{stage:3});r.settlements=[1,2,3,4,5];r.round=4;
    tick();mutate(r,'dm','stage',{stage:4});
    tick();mutate(r,keys[b],'post',{text:'lượt 2'});
    tick();mutate(r,'dm','stage',{stage:5});
    tick();mutate(r,keys[a],'post',{text:'lượt 3'});
    const order=labels(r,keys[a]);                       // từ cũ → mới
    const idx=(l:string)=>order.indexOf(l);
    assert.ok(idx('#6')<idx(`L1:${a}`),'bản tin 1–6 (mở ở mốc 1) cũ hơn cảm nghĩ lượt 1');
    assert.ok(idx('#7')<idx(`L1:${a}`)&&idx('#9')<idx(`L1:${a}`),'bản tin 7–9 (mở ở mốc 2) cũ hơn cảm nghĩ lượt 1 viết sau đó');
    assert.ok(idx(`L2:${b}`)<idx('#10'),'cảm nghĩ lượt 2 (mốc 4) cũ hơn bản tin 10–21 (mở ở mốc 5)');
    assert.ok(idx('#21')<idx(`L3:${a}`),'bản tin 10–21 cũ hơn cảm nghĩ lượt 3 viết sau khi mở');
    assert.deepEqual(order.filter((l:string)=>l.startsWith('#')),Array.from({length:21},(_,i)=>`#${i+1}`),'bản tin luôn theo số thứ tự tăng dần (lật ngược thì #21 ở trên)');
  }finally{mock.timers.reset()}
});

test('Bảng tin: mọi người (DM và người chơi) thấy cùng một thứ tự',()=>{
  mock.timers.enable({apis:['Date'],now:1_000_000});
  try{
    const {r,keys}=setup();tick();mutate(r,'dm','stage',{stage:1});tick();mutate(r,'dm','stage',{stage:2});
    roles.forEach((p:any)=>{tick();mutate(r,keys[p.id],'post',{text:'x '+p.id})});
    const dm=labels(r,'dm');
    for(const p of roles)assert.deepEqual(labels(r,keys[p.id]),dm,'thứ tự khác nhau giữa các người xem');
  }finally{mock.timers.reset()}
});

test('Bảng tin: ảnh chung đăng lại thì nằm ở vị trí mới nhất; view không lộ stageAt',()=>{
  mock.timers.enable({apis:['Date'],now:1_000_000});
  try{
    const {r,keys}=setup();r.stage=3;r.settlements=[1,2,3,4,5];
    tick();mutate(r,'dm','stage',{stage:4});
    tick();mutate(r,'dm','official',{image:'data:image/png;base64,AAAA'});
    tick();mutate(r,'dm','stage',{stage:5});tick();mutate(r,keys[roles[0].id],'post',{text:'lượt 3'});
    assert.ok(!('stageAt' in view(r,'dm')),'không gửi stageAt xuống trình duyệt');
    assert.ok(labels(r,'dm').indexOf('official')<labels(r,'dm').indexOf('#10'),'ảnh chung (mốc 4) cũ hơn bản tin mở ở mốc 5');
  }finally{mock.timers.reset()}
});

test('Bảng tin: phòng cũ chưa có stageAt vẫn xem được, bản tin xếp trước (cũ hơn) bài người chơi như trước',()=>{
  const {r,keys}=setup();mutate(r,'dm','stage',{stage:1});mutate(r,'dm','stage',{stage:2});
  mutate(r,keys[roles[0].id],'post',{text:'cũ'});
  delete (r as any).stageAt;                       // mô phỏng dữ liệu phòng tạo trước khi có stageAt
  const order=labels(r,'dm');
  assert.deepEqual(order.slice(0,9),Array.from({length:9},(_,i)=>`#${i+1}`));
  assert.equal(order[9],`L1:${roles[0].id}`);
});
