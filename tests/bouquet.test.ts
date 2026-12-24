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

// ---- Bảng tin: bản tin của game theo mốc (mới nhất ở trên), cảm nghĩ người chơi tách riêng ở DƯỚI CÙNG ----
const labels=(r:any,who:string)=>view(r,who).posts.map((p:any)=>p.number?`#${p.number}`:p.id==='official'?'official':`L${p.slot}:${p.role}`);
// Thứ tự hiển thị theo cặp đôi (tên thật): Lâm Vũ, Lý Trạch Viễn | Diệp Tiêu Tiêu, Tống Bạc Giản | Ôn Ấu Vi, Kiều Dã
// = mã ghế lam-vu, kieu-da | diep-tieu-tieu, ly-trach-vien | on-au-vi, tong-bac-gian
const cast=['lam-vu','kieu-da','diep-tieu-tieu','ly-trach-vien','on-au-vi','tong-bac-gian'];

/** Một buổi chơi mẫu tới mốc 5. Cảm nghĩ cố tình gửi theo thứ tự KHÁC thứ tự nhân vật để thấy bảng tin không theo ai gửi trước. */
function playedTo5(){
  const {r,keys}=setup();
  mutate(r,'dm','stage',{stage:1});mutate(r,'dm','stage',{stage:2});
  [roles[4],roles[1],roles[0]].forEach((p:any)=>mutate(r,keys[p.id],'post',{text:'lượt 1 '+p.id}));
  r.stage=3;r.settlements=[1,2,3,4,5];r.round=4;
  mutate(r,'dm','stage',{stage:4});
  mutate(r,'dm','official',{image:'data:image/png;base64,AAAA'});
  [roles[3],roles[0]].forEach((p:any)=>mutate(r,keys[p.id],'post',{text:'lượt 2 '+p.id}));
  mutate(r,'dm','stage',{stage:5});
  [roles[5],roles[2]].forEach((p:any)=>mutate(r,keys[p.id],'post',{text:'lượt 3 '+p.id}));
  return {r,keys};
}

test('Bảng tin: bản tin của game ở trên (mốc mới trước, số lớn trước), ảnh chung ở mốc 4',()=>{
  const {r,keys}=playedTo5();
  const news=labels(r,keys[roles[0].id]).filter((l:string)=>!l.startsWith('L'));
  const expected=[...Array.from({length:12},(_,i)=>`#${21-i}`),'official','#9','#8','#7','#6','#5','#4','#3','#2','#1'];
  assert.deepEqual(news,expected);
});

test('Bảng tin: cảm nghĩ nằm ở DƯỚI CÙNG, sau mọi bản tin của game; lượt mới trước, trong lượt theo thứ tự nhân vật',()=>{
  const {r,keys}=playedTo5();
  const order=labels(r,keys[roles[0].id]);
  const firstReflection=order.findIndex((l:string)=>l.startsWith('L'));
  assert.ok(firstReflection>0&&order.slice(firstReflection).every((l:string)=>l.startsWith('L')),'sau cảm nghĩ đầu tiên không được còn bản tin nào');
  assert.deepEqual(order.slice(firstReflection),[
    `L3:${cast[1]}`,`L3:${cast[2]}`,              // lượt 3: Lý Trạch Viễn (seat kieu-da) rồi Diệp Tiêu Tiêu, dù gửi ngược lại
    `L2:${cast[0]}`,`L2:${cast[5]}`,              // lượt 2: Lâm Vũ rồi Kiều Dã (seat tong-bac-gian), dù Kiều Dã gửi trước
    `L1:${cast[0]}`,`L1:${cast[3]}`,`L1:${cast[4]}`,  // lượt 1: Lâm Vũ, Tống Bạc Giản (seat ly-trach-vien), Ôn Ấu Vi
  ]);
});

test('Bảng tin: mỗi bài kèm section/group đúng để chia nhóm; DM và mọi người chơi thấy y hệt nhau',()=>{
  const {r,keys}=playedTo5();
  const dm=view(r,'dm').posts;
  for(const p of dm){
    if(p.number)assert.deepEqual([p.section,p.group],['news',p.unlock]);
    else if(p.id==='official')assert.deepEqual([p.section,p.group],['news',4]);
    else assert.deepEqual([p.section,p.group],['reflection',p.slot]);
  }
  for(const p of roles)assert.deepEqual(labels(r,keys[p.id]),labels(r,'dm'),'thứ tự khác nhau giữa các người xem');
  assert.ok(!('stageAt' in view(r,'dm')));
});

test('Bảng tin: thứ tự không phụ thuộc giờ gửi — gửi ngược chiều thì kết quả vẫn y hệt',()=>{
  const build=(order:number[])=>{const {r,keys}=setup();mutate(r,'dm','stage',{stage:1});mutate(r,'dm','stage',{stage:2});order.forEach(i=>mutate(r,keys[roles[i].id],'post',{text:'x'+i}));return labels(r,'dm')};
  assert.deepEqual(build([0,1,2,3,4,5]),build([5,4,3,2,1,0]));
  assert.deepEqual(build([2,0,5,1,4,3]),build([0,1,2,3,4,5]));
});

test('Bảng tin: ở mốc 1 chỉ có bản tin #6 → #1, chưa có cảm nghĩ',()=>{
  const {r,keys}=setup();mutate(r,'dm','stage',{stage:1});
  assert.deepEqual(labels(r,keys[roles[0].id]),['#6','#5','#4','#3','#2','#1']);
});

test('Bản tin 10–21 giữ đủ ảnh đính kèm, và mọi file ảnh đều tồn tại (popup ảnh Weibo đã bỏ)',async()=>{
  const {existsSync}=await import('node:fs');
  const {r,keys}=playedTo5();
  const posts=view(r,keys[roles[0].id]).posts.filter((p:any)=>p.number);
  for(let n=10;n<=21;n++){
    const p=posts.find((x:any)=>x.number===n);
    assert.ok(p.image,`#${n} mất ảnh`);
    assert.ok(existsSync('public'+p.image),`thiếu file ${p.image}`);
  }
  assert.ok(!existsSync('public/g/bouquet/story/three-year'),'thư mục ảnh Weibo tiếng Trung phải được xóa');
  for(let n=1;n<=9;n++)assert.equal(posts.find((x:any)=>x.number===n).image,undefined,`#${n} không có ảnh`);
});
