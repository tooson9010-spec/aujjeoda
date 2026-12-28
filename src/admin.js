(function(){
'use strict';
var DEF=['개인별 연습 MR','공연용 MR'],NONE='분류 없음';
var $=function(i){return document.getElementById(i)},enc=new TextEncoder(),dec=new TextDecoder();
var ITER=2000000,MAX=24*1024*1024,OWNER='tooson9010-spec',REPO='aujjeoda',API='https://api.github.com/repos/'+OWNER+'/'+REPO;
var notes=null,old=[];
var token='',branch='main',manifest=null,manifestSha=null,salt=null,key=null,items=[],dirs=[],cur='',before='',busy=false,reset=false;

function say(t,ok){$('msg').textContent=t;$('msg').className=ok?'msg ok':'msg';$('msg').hidden=!t}
function wait(ms){return new Promise(function(r){setTimeout(r,ms)})}
function b64(u){var s='';for(var i=0;i<u.length;i+=32768)s+=String.fromCharCode.apply(null,u.subarray(i,i+32768));return btoa(s)}
function unb64(s){return Uint8Array.from(atob(s.replace(/\s/g,'')),function(c){return c.charCodeAt(0)})}
function rnd(n){return crypto.getRandomValues(new Uint8Array(n))}
function hex(u){return [].map.call(u,function(x){return x.toString(16).padStart(2,'0')}).join('')}

/* ---------- 암호화 ---------- */
async function derive(pw,slt,iter){
  var k=await crypto.subtle.importKey('raw',enc.encode(pw.trim().normalize('NFC')),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:slt,iterations:iter},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
/* 결과 = IV(12바이트) + 암호문. 파일 이름을 함께 묶어 바꿔치기를 막음 */
async function seal(k,data,aad){
  var iv=rnd(12),c=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:iv,additionalData:enc.encode(aad)},k,data));
  var o=new Uint8Array(12+c.length);o.set(iv);o.set(c,12);return o;
}
function unseal(k,u,aad){return crypto.subtle.decrypt({name:'AES-GCM',iv:u.subarray(0,12),additionalData:enc.encode(aad)},k,u.subarray(12))}

/* ---------- GitHub ---------- */
function fail(msg,status){var e=new Error(msg);e.user=msg;e.status=status;return e}
async function gh(method,path,body){
  for(var n=0;;n++){
    var r=null;
    try{r=await fetch(API+path,{method:method,cache:'no-store',headers:Object.assign({Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},body?{'Content-Type':'application/json'}:{}),body:body?JSON.stringify(body):undefined})}
    catch(e){if(n<3){await wait(2000*(n+1));continue}throw fail('GitHub에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.')}
    if(r.ok)return r.status===204?null:r.json();
    var after=+r.headers.get('retry-after')||0,t='';try{t=(await r.json()).message||''}catch(e){}
    if(n<4&&(r.status===429||r.status>=500||(r.status===403&&(after||/rate limit/i.test(t))))){await wait(Math.min(120,after||(r.status>=500?3*(n+1):60))*1000);continue}
    if(r.status===401)throw fail('열쇠가 맞지 않거나 만료되었습니다. GitHub에서 새로 발급해 주세요.',401);
    if(r.status===403)throw fail('이 열쇠로는 저장소에 올릴 수 없습니다. '+REPO+' 저장소의 Contents 권한이 Read and write인지 확인해 주세요.',403);
    throw fail('GitHub에서 오류가 났습니다 ('+r.status+'). 잠시 뒤 다시 시도해 주세요.',r.status);
  }
}
async function readManifest(){
  try{return await gh('GET','/contents/songs/songs.json?ref='+encodeURIComponent(branch))}catch(e){if(e.status===404)return null;throw e}
}

/* ---------- 열쇠 기억하기: 단원 비밀번호로 암호화해 이 브라우저에만 둠 ---------- */
var SK='mr-admin-key',remember=false;
function saved(){try{return JSON.parse(localStorage.getItem(SK))}catch(e){return null}}
function forget(){remember=false;try{localStorage.removeItem(SK)}catch(e){}}
async function keepToken(pw){
  if(!remember||!token)return;
  try{var sl=rnd(16),k=await derive(pw,sl,ITER);localStorage.setItem(SK,JSON.stringify({salt:b64(sl),iter:ITER,data:b64(await seal(k,enc.encode(token),'token'))}))}
  catch(e){remember=false;say('이 브라우저에 열쇠를 저장하지 못했습니다. 다음에는 다시 입력해야 합니다.')}
}
function showSaved(){$('s1').hidden=true;$('s2old').hidden=false;$('fresh').hidden=true;$('savedBox').hidden=false;$('oldPw').focus()}
function showKey(){token='';$('s2old').hidden=true;$('savedBox').hidden=true;$('fresh').hidden=false;$('s1').hidden=false}
$('forget').onclick=function(){forget();say('');showKey()};
async function connect(){
  if(!/^[\x21-\x7e]+$/.test(token))throw fail('열쇠에 쓸 수 없는 글자가 있습니다. 다시 복사해 붙여 넣어 주세요.');
  branch=(await gh('GET','')).default_branch;
  await gh('POST','/git/blobs',{content:'ok',encoding:'utf-8'});
  var m=await readManifest();
  if(m){manifest=JSON.parse(dec.decode(unb64(m.content)));manifestSha=m.sha}else{manifest=manifestSha=null}
}
$('s1').onsubmit=async function(e){
  e.preventDefault();token=$('tok').value.trim();if(!token)return;
  say('');$('tokGo').disabled=true;$('tokGo').textContent='확인 중';
  try{
    await connect();remember=$('keep').checked;
    if(manifest){$('s2old').hidden=false;$('oldPw').focus()}else showNew();
    $('tok').value='';$('s1').hidden=true;
  }catch(x){token='';say(x.user||'확인하지 못했습니다. 다시 시도해 주세요.')}
  $('tokGo').disabled=false;$('tokGo').textContent='확인';
};
$('s2old').onsubmit=async function(e){
  e.preventDefault();var pw=$('oldPw').value,sv=saved();if(!pw.trim())return;
  say('');$('oldGo').disabled=true;$('oldGo').textContent='확인 중';
  try{
    if(!token){
      var tk=dec.decode(await unseal(await derive(pw,unb64(sv.salt),sv.iter),unb64(sv.data),'token'));
      token=tk;
      try{await connect()}catch(x){token='';if(x.status===401){forget();showKey();throw fail('저장된 열쇠가 만료되었거나 삭제되었습니다. GitHub에서 새 열쇠를 발급해 넣어 주세요.')}throw x}
      remember=true;$('savedBox').hidden=true;$('fresh').hidden=false;
      if(!manifest){$('oldPw').value='';$('s2old').hidden=true;showNew();$('oldGo').disabled=false;$('oldGo').textContent='곡 목록 열기';return}
      sv.used=true;
    }
    var s=unb64(manifest.salt),k=await derive(pw,s,manifest.iter);
    var man=JSON.parse(dec.decode(await unseal(k,unb64(manifest.data),'manifest')));
    items=man.songs;dirs=man.dirs||DEF.slice();notes=man.notes||null;old=man.old||[];
    items.forEach(function(x){if(!x.dir)x.dir=NONE;if(dirs.indexOf(x.dir)<0)dirs.push(x.dir)});cur=dirs[0];
    if(!sv||!sv.used)await keepToken(pw);
    key=k;salt=s;before=snap();$('oldPw').value='';$('s2old').hidden=true;$('s3').hidden=$('bar').hidden=false;render();
  }catch(x){say(x.user||(sv&&sv.used?'단원 비밀번호가 다른 곳에서 바뀌었습니다. 새 비밀번호를 입력해 주세요.':'비밀번호가 맞지 않습니다. 다시 입력해 주세요.'))}
  $('oldGo').disabled=false;$('oldGo').textContent='곡 목록 열기';
};
var ft;
$('fresh').onclick=function(){
  var b=this;
  if(!b.dataset.sure){b.dataset.sure=1;b.textContent='올려 둔 곡을 모두 지우고 새로 올려야 합니다. 계속하려면 한 번 더 누르세요';ft=setTimeout(function(){delete b.dataset.sure;b.textContent='비밀번호를 바꾸거나 잊어버렸습니다'},6000);return}
  clearTimeout(ft);say('');reset=true;$('s2old').hidden=true;showNew();
};
/* ---------- 비밀번호 변경: 기존 곡을 풀어 새 비밀번호로 다시 암호화 ---------- */
var rekey=false,rk=null;
function setRekey(on){
  rekey=on;if(!on){rk=null;items.forEach(function(s){delete s.sha})}
  $('s2new').hidden=!on;$('rkN').hidden=!on;$('rkB').hidden=on;$('pwT').textContent=on?'새 단원 비밀번호':'단원 비밀번호 정하기';
  $('newPw').value='';$('newPw').oninput();render();if(on)$('newPw').focus();
}
$('rkB').onclick=function(){say('');setRekey(true)};
$('rkX').onclick=function(){if(!busy){say('');setRekey(false)}};
/* ---------- 함께 쓰는 메모 연결 ---------- */
var NR=OWNER+'/aujjeoda-notes';
$('ntB').onclick=function(){$('nt').hidden=!$('nt').hidden;$('ntS').textContent=notes?'연결되어 있습니다. 열쇠가 만료되었거나 바꾸고 싶을 때만 새 열쇠를 넣으세요. 메모는 그대로 유지됩니다.':'단원들이 메모를 함께 쓰려면 메모 전용 저장소와 열쇠가 필요합니다. 처음 한 번만 하면 됩니다.'};
$('ntX').onclick=function(){$('nt').hidden=true;$('ntT').value=''};
$('nt').onsubmit=async function(e){
  e.preventDefault();var t=$('ntT').value.trim();if(!t||busy)return;say('');$('ntGo').disabled=true;$('ntGo').textContent='확인 중';
  function call(m,p,b){return fetch('https://api.github.com/repos/'+p,{method:m,cache:'no-store',headers:Object.assign({Authorization:'Bearer '+t,Accept:'application/vnd.github+json'},b?{'Content-Type':'application/json'}:{}),body:b?JSON.stringify(b):undefined}).catch(function(){throw fail('GitHub에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.')})}
  try{
    if(!/^[\x21-\x7e]+$/.test(t))throw fail('열쇠에 쓸 수 없는 글자가 있습니다. 다시 복사해 붙여 넣어 주세요.');
    var r=await call('GET',NR);
    if(r.status===401)throw fail('열쇠가 맞지 않거나 만료되었습니다.');
    if(!r.ok)throw fail('aujjeoda-notes 저장소를 찾지 못했습니다. 저장소를 만들었는지, 열쇠를 만들 때 그 저장소를 골랐는지 확인해 주세요.');
    if((await r.json()).private!==true)throw fail('aujjeoda-notes 저장소가 공개되어 있습니다. GitHub의 Settings 맨 아래에서 Private으로 바꾼 뒤 다시 연결해 주세요.');
    /* 이 열쇠는 단원 모두가 쓰게 되므로 MR 저장소까지 고칠 수 있으면 받지 않음 */
    if((await call('POST',OWNER+'/'+REPO+'/git/blobs',{content:'ok',encoding:'utf-8'})).ok)throw fail('이 열쇠는 MR 저장소도 고칠 수 있어 쓸 수 없습니다. aujjeoda-notes만 고른 열쇠를 새로 만들어 주세요.');
    var g=await call('GET',NR+'/contents/ready.txt'),b={message:'Ready',content:btoa('ok '+Date.now())};if(g.ok)b.sha=(await g.json()).sha;
    if(!(await call('PUT',NR+'/contents/ready.txt',b)).ok)throw fail('이 열쇠로는 메모를 저장할 수 없습니다. Contents 권한이 Read and write인지 확인해 주세요.');
    notes={repo:NR,token:t,key:notes?notes.key:b64(rnd(32))};$('ntT').value='';$('nt').hidden=true;render();say('메모 저장소를 확인했습니다. 아래의 저장하고 올리기를 눌러야 단원들이 쓸 수 있습니다.',true);
  }catch(x){say(x.user||'연결하지 못했습니다. 다시 시도해 주세요.')}
  $('ntGo').disabled=false;$('ntGo').textContent='연결하기';
};
async function original(s){
  var aad='song:'+s.f,p='songs/'+s.f+'.bin';
  try{var r=await fetch(p,{cache:'reload'});if(r.ok)return await unseal(key,new Uint8Array(await r.arrayBuffer()),aad)}catch(e){}
  var head=(await gh('GET','/git/ref/heads/'+branch)).object.sha,base=(await gh('GET','/git/commits/'+head)).tree.sha;
  var f=(await gh('GET','/git/trees/'+base+'?recursive=1')).tree.find(function(x){return x.path===p});
  if(!f)throw fail("'"+s.title+"' 파일을 찾지 못했습니다. 이 곡을 삭제하고 다시 추가해 주세요.");
  return unseal(key,unb64((await gh('GET','/git/blobs/'+f.sha)).content),aad);
}
function showNew(){key=salt=null;items=[];if(!dirs.length)dirs=DEF.slice();cur=dirs[0];before=snap();$('s2new').hidden=$('s3').hidden=$('bar').hidden=false;$('newPw').focus();render()}
$('newPw').oninput=function(){$('len').textContent=this.value.trim().length+'자 입력됨';$('weak').hidden=!/^[\d\s\-.]+$/.test(this.value)};

/* ---------- 곡 목록 ---------- */
function live(){return items.filter(function(s){return !s.del})}
function pack(){
  var out=[];
  dirs.forEach(function(d){live().forEach(function(s){if(s.dir===d)out.push({f:s.f,title:s.title.trim()||'제목 없음',dur:s.dur,type:s.type,dir:d,n:s.n})})});
  /* 지운 곡의 메모 번호를 기억해 두었다가, 같은 제목으로 다시 올리면 메모를 이어 줌 */
  var used=out.map(function(x){return x.n||x.f}),o=old.concat(items.filter(function(s){return s.del}).map(function(s){return {t:s.title,n:s.n||s.f}})).filter(function(x){return used.indexOf(x.n)<0}).slice(-300);
  var p={dirs:dirs,songs:out};if(notes)p.notes=notes;if(o.length)p.old=o;return p;
}
function snap(){return JSON.stringify(pack())}
/* ---------- 폴더 ---------- */
var editing=null;
function showDir(old){
  editing=old;$('dirForm').hidden=false;$('dirName').value=old||'';$('dirOk').textContent=old?'변경':'만들기';$('dirName').focus();
}
$('dirNo').onclick=function(){$('dirForm').hidden=true};
$('dirForm').onsubmit=function(e){
  e.preventDefault();if(busy)return;var n=$('dirName').value.trim().normalize('NFC');if(!n)return;say('');
  if(n!==editing&&dirs.indexOf(n)>=0){say('같은 이름의 폴더가 이미 있습니다.');return}
  if(editing){dirs[dirs.indexOf(editing)]=n;items.forEach(function(s){if(s.dir===editing)s.dir=n})}else dirs.push(n);
  go(n);
};
$('dirNew').onclick=function(){showDir(null)};
$('dirRen').onclick=function(){showDir(cur)};
$('dirDel').onclick=function(){
  say('');if(live().some(function(s){return s.dir===cur})){say('곡이 들어 있는 폴더는 지울 수 없습니다. 곡을 먼저 다른 폴더로 옮기거나 삭제해 주세요.');return}
  if(dirs.length<2){say('폴더는 하나 이상 있어야 합니다.');return}
  var i=dirs.indexOf(cur),to=dirs[i?i-1:1];items.forEach(function(s){if(s.dir===cur)s.dir=to});dirs.splice(i,1);go(to);
};
var TYPES={mp3:'audio/mpeg',m4a:'audio/mp4',aac:'audio/aac',wav:'audio/wav',flac:'audio/flac'};
function probe(blob){return new Promise(function(ok,no){
  var a=new Audio(),u=URL.createObjectURL(blob),t=setTimeout(function(){end();no()},15000);
  function end(){clearTimeout(t);URL.revokeObjectURL(u)}
  a.preload='metadata';a.onloadedmetadata=function(){var d=a.duration;end();isFinite(d)&&d>0?ok(d):no()};a.onerror=function(){end();no()};a.src=u;
})}
$('file').onchange=function(){var f=[].slice.call(this.files);this.value='';addFiles(f,cur)};
async function addFiles(fs,into){
  if(busy)return;say('');var bad=[],big=[];
  fs.sort(function(x,y){return byName(x.name,y.name)});
  for(var f of fs){
    if(f.size>MAX){big.push(f.name);continue}
    var type=f.type||TYPES[(f.name.split('.').pop()||'').toLowerCase()]||'';
    try{var d=await probe(new Blob([f],{type:type}));items.push({f:hex(rnd(8)),title:f.name.replace(/\.[^.]+$/,'').normalize('NFC'),dur:d,type:type,file:f,dir:dirs.indexOf(into)<0?cur:into,n:heir(f.name.replace(/\.[^.]+$/,'').normalize('NFC'))});render()}
    catch(e){bad.push(f.name)}
  }
  say([big.length?'24MB가 넘어 넣지 못했습니다: '+big.join(', ')+'. mp3로 바꿔 주세요.':'',bad.length?'재생할 수 없는 파일입니다: '+bad.join(', '):''].join(' ').trim());
}
function heir(title){
  var used=live().map(function(s){return s.n||s.f}),c=old.concat(items.filter(function(s){return s.del}).map(function(s){return {t:s.title,n:s.n||s.f}})).filter(function(x){return x.t===title&&used.indexOf(x.n)<0});
  return c.length?c[c.length-1].n:undefined;
}
function byName(a,b){return a.normalize('NFC').localeCompare(b.normalize('NFC'),'ko',{numeric:true})}

/* ---------- 파일 탐색기 ---------- */
var sel=new Set(),last=null,renaming=null,dragging=null,query='';
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
function icon(n){var S='http://www.w3.org/2000/svg',v=document.createElementNS(S,'svg'),u=document.createElementNS(S,'use');v.setAttribute('class','ic');v.setAttribute('aria-hidden','true');u.setAttribute('href','#i-'+n);v.append(u);return v}
function time(d){d=Math.round(d);return Math.floor(d/60)+':'+String(d%60).padStart(2,'0')}
function view(){return items.filter(function(s){return query?s.title.normalize('NFC').toLowerCase().indexOf(query)>=0:s.dir===cur})}
function picked(){return view().filter(function(s){return sel.has(s)&&!s.del})}
function go(d){cur=d;sel.clear();last=renaming=null;query='';$('find').value='';$('dirForm').hidden=true;render()}
function moveDir(list,d){
  list=list.filter(function(s){return s.dir!==d});if(!list.length)return;
  items=items.filter(function(s){return list.indexOf(s)<0});list.forEach(function(s){s.dir=d;items.push(s)});sel.clear();render();
}
/* 같은 폴더 안에서 ref 앞(또는 뒤)으로 옮김 */
function place(list,ref,after){
  if(list.indexOf(ref)>=0)return;
  items=items.filter(function(s){return list.indexOf(s)<0});
  Array.prototype.splice.apply(items,[items.indexOf(ref)+(after?1:0),0].concat(list));render();
}
function shift(d){
  var v=view(),p=picked();if(!p.length||query)return;
  var i=d<0?v.indexOf(p[0])-1:v.indexOf(p[p.length-1])+1;
  i=Math.max(0,Math.min(v.length-1,i));if(p.indexOf(v[i])<0)place(p,v[i],d>0);
}
function remove(){
  picked().forEach(function(s){if(s.file)items.splice(items.indexOf(s),1);else s.del=true});sel.clear();render();
}
function rename(s){if(busy||!s||s.del)return;renaming=s;render();var i=$('list').querySelector('input[type=text]');if(i){i.focus();i.select()}}
function endRename(s,v,ok){if(renaming!==s)return;renaming=null;v=v.trim();if(ok&&v)s.title=v;render();$('list').focus({preventScroll:true})}
function pick(s,e){
  var v=view(),touch=e.pointerType==='touch';
  if(e.shiftKey&&last&&v.indexOf(last)>=0){var a=v.indexOf(last),b=v.indexOf(s);v.slice(Math.min(a,b),Math.max(a,b)+1).forEach(function(x){if(!x.del)sel.add(x)});paint();return}
  if(e.ctrlKey||e.metaKey||touch){sel.has(s)?sel.delete(s):sel.add(s)}else{sel.clear();sel.add(s)}
  last=s;paint();
}
/* 선택 표시만 갱신 (다시 그리면 더블클릭이 끊김) */
function paint(){
  [].forEach.call($('list').children,function(li){if(!li.song)return;var on=sel.has(li.song);li.classList.toggle('sel',on);var c=li.querySelector('input[type=checkbox]');if(c)c.checked=on});
  var p=picked(),n=p.length,all=view().filter(function(s){return !s.del});
  $('selN').textContent=n?n+'곡 선택':'모두 선택';$('allCk').checked=n>0&&n===all.length;$('allCk').indeterminate=n>0&&n<all.length;$('allCk').disabled=busy||!all.length;
  $('bRen').disabled=busy||n!==1;$('bDel').disabled=$('bMove').disabled=busy||!n;$('bUp').disabled=$('bDown').disabled=busy||!n||!!query;$('bSort').disabled=busy||all.length<2||!!query;
}
function render(){
  Array.from(sel).forEach(function(s){if(items.indexOf(s)<0||s.del)sel.delete(s)});
  var ul=$('dirs');ul.textContent='';
  dirs.forEach(function(d){
    var li=el('li'),b=el('button');b.type='button';b.append(icon('dir'),el('span','',d),el('span','n',String(live().filter(function(s){return s.dir===d}).length)));
    b.setAttribute('aria-current',String(d===cur&&!query));b.disabled=busy;b.onclick=function(){go(d)};
    b.ondragover=function(e){if(busy)return;e.preventDefault();e.stopPropagation();b.classList.add('over')};
    b.ondragleave=function(){b.classList.remove('over')};
    b.ondrop=function(e){e.preventDefault();e.stopPropagation();b.classList.remove('over');$('files').classList.remove('over');if(busy)return;if(dragging)moveDir(dragging,d);else addFiles([].slice.call(e.dataTransfer.files),d)};
    li.append(b);ul.append(li);
  });
  var v=view();
  $('cur').textContent=query?'찾은 곡':cur;$('count').textContent=v.filter(function(s){return !s.del}).length+'곡'+(query?'':' (전체 '+live().length+'곡)');
  $('dirRen').hidden=$('dirDel').hidden=!!query;$('dirRen').disabled=$('dirDel').disabled=$('dirOk').disabled=$('dirNew').disabled=busy;
  var mv=$('bMove');mv.textContent='';mv.append(new Option('폴더로 이동',''));dirs.forEach(function(d){if(query||d!==cur)mv.append(new Option(d,d))});
  ul=$('list');ul.textContent='';
  if(!v.length)ul.append(el('li','empty',query?'제목이 맞는 곡이 없습니다.':'이 폴더는 비어 있습니다. 곡 추가를 누르거나 MR 파일을 여기로 끌어다 놓으세요.'));
  v.forEach(function(s){ul.append(row(s))});
  $('file').disabled=busy;$('newPw').disabled=busy||!!rk||(!!key&&!rekey);$('rkB').disabled=$('rkX').disabled=$('ntB').disabled=$('ntGo').disabled=busy;$('rkB').hidden=rekey||!key;paint();summary();
}
function row(s){
  var li=el('li',s.del?'del':'');li.song=s;
  if(s.del){
    var u=el('button','','되돌리기');u.type='button';u.disabled=busy;u.setAttribute('aria-label',s.title+' 되돌리기');u.onclick=function(){s.del=false;render()};
    li.append(icon('song'),el('span','t',s.title),el('span','d','삭제 예정'),u);return li;
  }
  var c=el('input');c.type='checkbox';c.disabled=busy;c.setAttribute('aria-label',s.title+' 선택');
  c.onclick=function(e){e.stopPropagation()};c.onchange=function(){c.checked?sel.add(s):sel.delete(s);last=s;paint()};
  li.append(c,icon('song'));
  if(renaming===s){
    var t=el('input');t.type='text';t.maxLength=80;t.value=s.title;t.setAttribute('aria-label','곡 제목');
    t.onclick=t.ondblclick=function(e){e.stopPropagation()};
    t.onkeydown=function(e){e.stopPropagation();if(e.isComposing)return;if(e.key==='Enter')endRename(s,t.value,true);else if(e.key==='Escape')endRename(s,'',false)};
    t.onblur=function(){endRename(s,t.value,true)};li.append(t);return li;
  }
  li.append(el('span','t',s.title));if(query)li.append(el('span','w',s.dir));if(s.file)li.append(el('span','new','새 곡'));li.append(el('span','d',time(s.dur)));
  if(busy)return li;
  li.onclick=function(e){pick(s,e)};li.ondblclick=function(){rename(s)};
  li.draggable=true;
  li.ondragstart=function(e){if(!sel.has(s)){sel.clear();sel.add(s);last=s;paint()}dragging=picked();e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',s.title);setTimeout(function(){[].forEach.call($('list').children,function(x){if(x.song&&sel.has(x.song))x.classList.add('drag')})})};
  li.ondragend=function(){dragging=null;[].forEach.call($('list').children,function(x){x.classList.remove('drag','before','after')})};
  li.ondragover=function(e){if(!dragging||query||dragging.indexOf(s)>=0)return;e.preventDefault();var q=li.getBoundingClientRect(),a=e.clientY>q.top+q.height/2;li.classList.toggle('after',a);li.classList.toggle('before',!a)};
  li.ondragleave=function(){li.classList.remove('before','after')};
  li.ondrop=function(e){if(!dragging||query)return;e.preventDefault();e.stopPropagation();var a=li.classList.contains('after');place(dragging,s,a)};
  return li;
}
$('bRen').onclick=function(){rename(picked()[0])};
$('bDel').onclick=remove;
$('bUp').onclick=function(){shift(-1)};
$('bDown').onclick=function(){shift(1)};
$('bMove').onchange=function(){var d=this.value;if(d)moveDir(picked(),d)};
$('bSort').onclick=function(){var v=view().slice().sort(function(a,b){return byName(a.title,b.title)});items=items.filter(function(s){return s.dir!==cur}).concat(v);render()};
$('allCk').onchange=function(){sel.clear();if(this.checked)view().forEach(function(s){if(!s.del)sel.add(s)});paint()};
$('find').oninput=function(){query=this.value.trim().normalize('NFC').toLowerCase();sel.clear();renaming=null;render()};
$('list').onkeydown=function(e){
  if(busy||e.target.type==='text')return;
  if(e.key==='F2'){e.preventDefault();if(picked().length===1)rename(picked()[0])}
  else if(e.key==='Delete'){e.preventDefault();remove()}
  else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'){e.preventDefault();view().forEach(function(s){if(!s.del)sel.add(s)});paint()}
  else if(e.key==='Escape'){sel.clear();paint()}
  else if(e.altKey&&(e.key==='ArrowUp'||e.key==='ArrowDown')){e.preventDefault();shift(e.key==='ArrowUp'?-1:1)}
};
function hasFiles(e){return !dragging&&e.dataTransfer&&[].indexOf.call(e.dataTransfer.types,'Files')>=0}
$('files').ondragover=function(e){if(hasFiles(e)&&!busy){e.preventDefault();this.classList.add('over')}};
$('files').ondragleave=function(e){if(!this.contains(e.relatedTarget))this.classList.remove('over')};
$('files').ondrop=function(e){this.classList.remove('over');if(hasFiles(e)){e.preventDefault();addFiles([].slice.call(e.dataTransfer.files),cur)}};
/* 빗나가게 놓아도 브라우저가 파일을 열어 화면을 떠나지 않게 함 */
addEventListener('dragover',function(e){if(hasFiles(e))e.preventDefault()});
addEventListener('drop',function(e){if(hasFiles(e))e.preventDefault()});
function changed(){return snap()!==before||reset||rekey}
function summary(){
  var a=items.filter(function(s){return s.file}),d=items.length-live().length,p=[];if(rekey)p.push('비밀번호 변경');if(JSON.stringify(notes)!==JSON.stringify(JSON.parse(before||'{}').notes||null))p.push('메모 연결');
  if(a.length)p.push('추가 '+a.length+'곡 ('+Math.ceil(a.reduce(function(n,s){return n+s.file.size},0)/1048576)+'MB)');
  if(d)p.push('삭제 '+d+'곡');
  if(!busy)$('sum').textContent=p.length?p.join(', '):changed()?'제목, 순서 또는 폴더가 바뀌었습니다':'바뀐 내용이 없습니다';
  $('go').disabled=busy||!changed()||(!manifest&&!live().length);
}

/* ---------- 올리기 ---------- */
function step(t,pct){$('sum').textContent=t;$('prog').value=pct}
$('go').onclick=async function(){
  if(busy)return;say('');
  if((!key||rekey)&&/[^\x20-\x7e]/.test($('newPw').value)){say('비밀번호에 한글은 쓸 수 없습니다. 영문 자판으로 바꿔 영문, 숫자, 기호만 입력해 주세요.');$('newPw').focus();return}
  if((!key||rekey)&&$('newPw').value.trim().length<8){say('비밀번호를 8자 이상 입력해 주세요.');$('newPw').focus();return}
  busy=true;renaming=null;$('prog').hidden=false;render();
  try{
    if(!key){salt=rnd(16);key=await derive($('newPw').value,salt,ITER);needSave=true;$('newPw').disabled=true}
    if(rekey&&!rk){
      var sl=rnd(16);rk={salt:sl,key:await derive($('newPw').value,sl,ITER)};items.forEach(function(s){delete s.sha});needSave=true;$('newPw').disabled=true;
    }
    var useKey=rk?rk.key:key,useSalt=rk?rk.salt:salt,fresh=live().filter(function(s){return s.file||rk}),i=0;
    for(var s of fresh){
      i++;step('올리는 중 '+i+' / '+fresh.length+'곡. 창을 닫지 마세요.',Math.round((i-1)/fresh.length*94));
      if(!s.sha)s.sha=(await gh('POST','/git/blobs',{content:b64(await seal(useKey,s.file?await s.file.arrayBuffer():await original(s),'song:'+s.f)),encoding:'base64'})).sha;
    }
    step('마무리하는 중',96);
    var text=JSON.stringify({v:1,iter:manifest&&!reset&&!rk?manifest.iter:ITER,salt:b64(useSalt),data:b64(await seal(useKey,enc.encode(snap()),'manifest'))});
    var newSha=null;
    for(var tries=0;;tries++){
      var m=await readManifest();
      if((m?m.sha:null)!==manifestSha)throw fail('다른 창이나 다른 사람이 먼저 곡 목록을 바꿨습니다. 새로고침한 뒤 다시 해 주세요.');
      var head=(await gh('GET','/git/ref/heads/'+branch)).object.sha,base=(await gh('GET','/git/commits/'+head)).tree.sha;
      var old=(await gh('GET','/git/trees/'+base+'?recursive=1')).tree,keep=new Set(live().map(function(x){return 'songs/'+x.f+'.bin'}));
      var tree=fresh.map(function(x){return {path:'songs/'+x.f+'.bin',mode:'100644',type:'blob',sha:x.sha}});
      old.forEach(function(x){if(/^songs\/[0-9a-f]{16}\.bin$/.test(x.path)&&!keep.has(x.path))tree.push({path:x.path,mode:'100644',type:'blob',sha:null})});
      tree.push({path:'songs/songs.json',mode:'100644',type:'blob',content:text});
      var tr=await gh('POST','/git/trees',{base_tree:base,tree:tree}),c=await gh('POST','/git/commits',{message:'Update songs',tree:tr.sha,parents:[head]});
      try{await gh('PATCH','/git/refs/heads/'+branch,{sha:c.sha,force:false});break}
      catch(e){if(tries<2&&(e.status===422||e.status===409))continue;throw e}
    }
    manifest=JSON.parse(text);reset=false;key=useKey;salt=useSalt;if(needSave){await keepToken($('newPw').value);needSave=false;rekey=false;rk=null;$('rkN').hidden=true;$('pwT').textContent='단원 비밀번호 정하기';$('newPw').value='';$('s2new').hidden=true}
    old=pack().old||[];items=live();sel.clear();items.forEach(function(x){delete x.file;delete x.sha});before=snap();
    var chk=await readManifest();manifestSha=chk&&chk.sha;
    step('',100);say('저장했습니다. 연습실에 반영되기를 기다리는 중입니다. 보통 1~2분 걸립니다.',true);
    published(text);
  }catch(e){say(e.user||'올리지 못했습니다. 버튼을 다시 누르면 이어서 올립니다.')}
  busy=false;$('prog').hidden=true;render();
};
var needSave=false,pubNo=0;
async function published(text){
  var no=++pubNo;
  for(var i=0;i<60;i++){
    await wait(i?10000:3000);if(no!==pubNo)return;
    try{var r=await fetch('songs/songs.json?t='+Date.now(),{cache:'no-store'});if(r.ok&&(await r.text())===text){if(no===pubNo&&!busy)say('연습실에 반영되었습니다. 단원들은 새로고침하면 바뀐 목록이 보입니다.',true);return}}catch(e){}
  }
  if(no===pubNo&&!busy)say('저장은 됐지만 연습실 반영이 늦어지고 있습니다. GitHub 저장소의 Actions 탭을 확인해 주세요.');
}
addEventListener('beforeunload',function(e){if(busy||(!$('s3').hidden&&changed()&&items.length))e.preventDefault()});
if(!window.crypto||!crypto.subtle){say('이 브라우저에서는 쓸 수 없습니다. 최신 크롬이나 사파리에서 https 주소로 열어 주세요.');$('s1').hidden=true}
else if(saved())showSaved();
})();
