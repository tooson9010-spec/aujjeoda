(function(){
'use strict';
var $=function(i){return document.getElementById(i)}, au=$('audio'), cv=$('wave');
var songs=[], cur=null, mem={}, db=null, url=null, loadNo=0;
var playing=false, timer=null, lastT=0, zoom=false, drag=null, view=[0,1], wake=null;
var MIN=0.3, mrs=[], stored=[], key=null, manifest=null, ready=false;
var dir='', dirList=[], lists=[], queue={name:'전체 곡',ids:null}, sel=new Set(), tab='all', openPl=null, nextUp=null, primed=false;
var prefs={mode:'list',gap:0,mvol:70,tab:'list',vvol:75,mrvol:70,adj:null,lat:.06};try{Object.assign(prefs,JSON.parse(localStorage.getItem('loop-prefs')||'{}'))}catch(e){}
if(['sec','one','list'].indexOf(prefs.mode)<0)prefs.mode='list';
function savePrefs(){try{localStorage.setItem('loop-prefs',JSON.stringify(prefs))}catch(e){}}
var notes=null,rec=null,recBusy=false,voice=null,vgain=null,recMem={},KEEP=5;
var enc=new TextEncoder(), dec=new TextDecoder();

/* ---------- 저장소 (기기 안 IndexedDB) ---------- */
function openDB(){return new Promise(function(ok){
  try{var r=indexedDB.open('loop-practice',1);
    r.onupgradeneeded=function(){r.result.createObjectStore('songs',{keyPath:'id'});r.result.createObjectStore('files')};
    r.onsuccess=function(){ok(r.result)}; r.onerror=function(){ok(null)};
  }catch(e){ok(null)}
})}
function tx(stores,mode,fn){return new Promise(function(ok,no){
  var t=db.transaction(stores,mode),q=fn(t);
  t.oncomplete=function(){ok(q&&q.result)}; t.onerror=t.onabort=function(){no(t.error)};
})}
function save(s){if(db&&!mem[s.id])return tx(['songs'],'readwrite',function(t){t.objectStore('songs').put(s)}).catch(function(){say('저장하지 못했습니다. 기기 저장 공간을 확인해 주세요.')})}
function getFile(id){return !db||mem[id]?Promise.resolve(mem[id]):tx(['files'],'readonly',function(t){return t.objectStore('files').get(id)})}

function say(t){$('msg').textContent=t;$('msg').hidden=!t}
function fmt(t){t=Math.max(0,Math.round(t*10)/10);var m=Math.floor(t/60),s=(t-m*60).toFixed(1);return m+':'+(s<10?'0':'')+s}
function clamp(v,a,b){return Math.min(b,Math.max(a,v))}

/* ---------- 곡 목록과 재생목록 ---------- */
function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
function allSongs(){return mrs.concat(songs)}
function dirOf(s){return s.shared?s.dir||'분류 없음':'내 파일'}
function groups(){
  var o=dirList.map(function(n){return {name:n,songs:[]}});
  allSongs().forEach(function(s){var n=dirOf(s),g=o.find(function(x){return x.name===n});if(!g)o.push(g={name:n,songs:[]});g.songs.push(s)});
  return o;
}
function query(){return $('find').value.trim().normalize('NFC').toLowerCase()}
function shown(){
  var q=query();
  return allSongs().filter(function(s){return q?q.split(/\s+/).every(function(w){return s.title.normalize('NFC').toLowerCase().indexOf(w)>=0}):!dir||dirOf(s)===dir});
}
function byId(id){return allSongs().find(function(s){return s.id===id})}
function resolve(ids){return ids?ids.map(byId).filter(Boolean):allSongs()}
function saveLists(){put('__lists',lists).catch(function(){say('재생목록을 저장하지 못했습니다. 이 화면을 닫으면 사라질 수 있습니다.')})}
function songBtn(s,q){
  var b=el('button'),own=s.shared?'':' (내 파일)';
  b.append(el('span','t',s.title+own),el('span','d',fmt(s.dur).split('.')[0]));
  b.setAttribute('aria-current',String(s===cur));
  b.onclick=function(){queue=q;openSong(s,true)};return b;
}
function renderList(){
  songs.sort(function(x,y){return x.order-y.order});
  [].forEach.call($('tabs').children,function(b){b.setAttribute('aria-pressed',String(b.dataset.t===tab))});
  $('allPane').hidden=tab!=='all';$('plPane').hidden=tab!=='pl';
  var ul=$('all');ul.textContent='';
  var gs=groups(),q0=query();
  if(dir&&!gs.some(function(g){return g.name===dir}))dir='';
  var ds=$('dirs');ds.textContent='';
  [{name:'',songs:allSongs()}].concat(gs).forEach(function(g){
    var li=el('li'),b=el('button'),v=document.createElementNS('http://www.w3.org/2000/svg','svg'),u=document.createElementNS('http://www.w3.org/2000/svg','use');
    u.setAttribute('href','#i-dir');v.setAttribute('aria-hidden','true');v.append(u);
    b.append(v,el('span','t',g.name||'전체 곡'),el('span','n',g.songs.length));b.setAttribute('aria-current',String(!q0&&g.name===dir));
    b.onclick=function(){dir=g.name;$('find').value='';renderList()};li.append(b);ds.append(li);
  });
  var show=shown(),heads=!dir&&!q0&&gs.filter(function(g){return g.songs.length}).length>1,prev=null;
  $('dn').textContent=(q0?'찾은 곡':dir||'전체 곡')+' '+show.length;
  $('ckAll').hidden=!show.length;$('ckAll').textContent=show.length&&show.every(function(s){return sel.has(s.id)})?'선택 해제':'모두 선택';
  if(!show.length)ul.append(el('li','none',q0?'맞는 곡이 없습니다.':'이 폴더에는 아직 곡이 없습니다.'));
  var q=q0?{name:'찾은 곡',ids:show.map(function(s){return s.id})}:dir?{name:dir,ids:show.map(function(s){return s.id})}:{name:'전체 곡',ids:null};
  show.forEach(function(s){
    if(heads&&dirOf(s)!==prev){prev=dirOf(s);ul.append(el('li','hd',prev))}
    var li=el('li'),l=el('label','ck'),c=el('input');c.type='checkbox';c.checked=sel.has(s.id);c.setAttribute('aria-label',s.title+' 선택');
    c.onchange=function(){c.checked?sel.add(s.id):sel.delete(s.id);renderBar();$('ckAll').textContent=show.every(function(x){return sel.has(x.id)})?'선택 해제':'모두 선택'};
    l.append(c);li.append(l,songBtn(s,q));ul.append(li);
  });
  ul=$('pls');ul.textContent='';
  if(!openPl)lists.forEach(function(p){
    var li=el('li'),b=el('button'),g=el('button','sm','재생'),n=resolve(p.ids).length;
    b.append(el('span','t',p.name),el('span','d',n+'곡'));b.onclick=function(){showDetail(p)};
    g.disabled=!n;g.setAttribute('aria-label',p.name+' 재생');g.onclick=function(){playList(p)};li.append(b,g);ul.append(li);
  });
  $('plEmpty').hidden=lists.length>0;$('plHead').hidden=!openPl;
  ul=$('plSongs');ul.textContent='';
  if(openPl){
    var arr=resolve(openPl.ids);$('plTitle').textContent=openPl.name;$('plPlay').disabled=!arr.length;
    arr.forEach(function(s,i){
      var li=el('li'),u=el('button','sm','위로'),x=el('button','sm','빼기');u.disabled=!i;
      u.setAttribute('aria-label',s.title+' 위로');x.setAttribute('aria-label',s.title+' 빼기');
      u.onclick=function(){var a=openPl.ids,k=a.indexOf(s.id),j=a.indexOf(arr[i-1].id);a[k]=arr[i-1].id;a[j]=s.id;nextUp=null;saveLists();renderList()};
      x.onclick=function(){openPl.ids.splice(openPl.ids.indexOf(s.id),1);nextUp=null;saveLists();renderList()};
      li.append(songBtn(s,openPl),u,x);ul.append(li);
    });
  }
  renderBar();renderQueue();
}
function renderQueue(){
  if(!cur)return;var a=resolve(queue.ids),ul=$('queue'),on=null;ul.textContent='';
  $('qName').textContent=queue.name;$('qN').textContent=a.length+'곡';
  a.forEach(function(s,i){
    var li=el('li'),b=songBtn(s,queue);b.prepend(el('span','n',s===cur?'▶':String(i+1)));
    if(s===cur)on=li;li.append(b);ul.append(li);
  });
  if(on)ul.scrollTop=on.offsetTop-ul.offsetTop-59;
}
function renderBar(){
  $('bar').hidden=!sel.size;$('selN').textContent=sel.size+'곡 선택';
  var t=$('target'),v=t.value;t.textContent='';
  t.append(new Option('새 재생목록 만들기',''));lists.forEach(function(p){t.append(new Option(p.name+'에 추가',p.id))});
  t.value=v;if(t.selectedIndex<0)t.value='';t.hidden=!lists.length;$('plName').hidden=!!t.value;
}
function playList(p){
  var a=resolve(p.ids);if(!a.length)return;
  queue=p;setMode('list');openSong(a[0],true);
}
[].forEach.call($('tabs').children,function(b){b.onclick=function(){tab=b.dataset.t;openPl=null;if(hv()==='pl')history.replaceState(null,'');resetPlDel();renderList()}});
$('target').onchange=function(){$('plName').hidden=!!this.value};
$('find').oninput=function(){renderList()};
$('ckAll').onclick=function(){var a=shown(),all=a.every(function(s){return sel.has(s.id)});a.forEach(function(s){all?sel.delete(s.id):sel.add(s.id)});renderList()};
$('selX').onclick=function(){sel.clear();renderList()};
$('bar').onsubmit=function(e){
  e.preventDefault();var id=$('target').value,p=lists.find(function(x){return x.id===id});
  if(!p){p={id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),name:$('plName').value.trim()||'재생목록 '+(lists.length+1),ids:[]};lists.push(p)}
  allSongs().forEach(function(s){if(sel.has(s.id)&&p.ids.indexOf(s.id)<0)p.ids.push(s.id)});
  sel.clear();$('plName').value='';$('target').value='';nextUp=null;saveLists();tab='pl';showDetail(p);scrollTo(0,0);
};
$('plBack').onclick=leaveDetail;
$('plPlay').onclick=function(){playList(openPl)};
$('plAdd').onclick=function(){var id=openPl.id;tab='all';openPl=null;if(hv()==='pl')history.replaceState(null,'');renderList();$('target').value=id;$('plName').hidden=true;say('담을 곡을 체크해 주세요.');setTimeout(function(){if($('msg').textContent==='담을 곡을 체크해 주세요.')say('')},4000)};
var plT;function resetPlDel(){clearTimeout(plT);delete $('plDel').dataset.sure;$('plDel').textContent='목록 삭제'}
$('plDel').onclick=function(){
  if(!this.dataset.sure){this.dataset.sure=1;this.textContent='정말 삭제';plT=setTimeout(resetPlDel,3000);return}
  resetPlDel();lists.splice(lists.indexOf(openPl),1);if(queue===openPl){queue={name:'전체 곡',ids:null};nextUp=null;renderFrom()}
  saveLists();leaveDetail();
};

/* ---------- 극단 MR (암호화된 파일) ---------- */
function unb64(x){return Uint8Array.from(atob(x),function(c){return c.charCodeAt(0)})}
async function derive(pw,m){
  var k=await crypto.subtle.importKey('raw',enc.encode(pw.trim().normalize('NFC')),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:unb64(m.salt),iterations:m.iter},k,{name:'AES-GCM',length:256},false,['decrypt']);
}
function unseal(k,u,aad){return crypto.subtle.decrypt({name:'AES-GCM',iv:u.subarray(0,12),additionalData:enc.encode(aad)},k,u.subarray(12))}
function put(id,v){return db?tx(['files'],'readwrite',function(t){t.objectStore('files').put(v,id)}):Promise.reject()}
function drop(id){return db?tx(['files'],'readwrite',function(t){t.objectStore('files').delete(id)}).catch(function(){}):Promise.resolve()}
async function unlock(k){
  var man=JSON.parse(dec.decode(await unseal(k,unb64(manifest.data),'manifest'))),list=man.songs;
  key=k;dirList=man.dirs||[];notes=man.notes||null;nkey=null;
  var left=stored.filter(function(x){return !list.some(function(m){return 'r-'+m.f===x.id})});
  mrs=list.map(function(m,i){
    var id='r-'+m.f,s=stored.find(function(x){return x.id===id});
    if(!s){
      s={id:id,shared:true,f:m.f,dur:m.dur,type:m.type,a:0,b:m.dur,rate:1,gap:0,secs:[],peaks:null};
      /* 관리자가 지웠다가 다시 올린 곡이면 구간, 박자, 메모, 녹음을 이어받음 */
      var o=left.find(function(x){return x.title===m.title&&Math.abs(x.dur-m.dur)<1});
      if(o){
        left.splice(left.indexOf(o),1);['rate','key','secs','met','note','marks','memo','memoC','ops','recs'].forEach(function(k){if(o[k]!=null)s[k]=o[k]});
        s.a=Math.min(o.a,m.dur-MIN);s.b=o.b>=o.dur-.05?m.dur:Math.min(o.b,m.dur);
        lists.forEach(function(p){p.ids=p.ids.map(function(x){return x===o.id?id:x})});if(lists.length)saveLists();
        if(db)tx(['songs','files'],'readwrite',function(t){t.objectStore('songs').delete(o.id);t.objectStore('files').delete(o.id)}).catch(function(){});
      }
    }
    delete s.gone;s.title=m.title;s.n=m.n;s.order=i;s.dir=m.dir||'';save(s);return s;
  });
  /* 없어진 곡: 내가 만든 기록이 있으면 남겨 두고, 없으면 지움 */
  left=left.filter(function(x){
    var keepIt=(x.recs&&x.recs.length)||x.note||(x.marks&&x.marks.length)||(x.memo&&x.memo.length)||(x.ops&&x.ops.length)||(x.secs&&x.secs.length);
    if(db)tx(['songs','files'],'readwrite',function(t){if(!keepIt)t.objectStore('songs').delete(x.id);t.objectStore('files').delete(x.id)}).catch(function(){});
    if(keepIt&&!x.gone){x.gone=true;save(x)}return keepIt;
  });
  stored=mrs.concat(left);showApp();flushAll();
}
function showApp(){$('login').hidden=true;$('app').hidden=false;loginSay('');renderList()}
function showLogin(t){history.replaceState(null,'');openPl=null;$('app').hidden=true;$('mini').hidden=true;$('login').hidden=false;$('pwForm').hidden=!manifest;loginSay(t||'')}
function loginSay(t){$('loginMsg').textContent=t;$('loginMsg').hidden=!t}
async function initShared(){
  if(!window.crypto||!crypto.subtle){showLogin('이 브라우저에서는 열 수 없습니다. 최신 사파리나 크롬에서 열어 주세요.');return}
  var saved=null;
  if(db)try{saved=await getFile('__key');lists=await getFile('__lists')||[]}catch(e){}
  try{var r=await fetch('songs/songs.json',{cache:'no-cache'});if(r.ok)manifest=await r.json();else if(r.status===404){showLogin('아직 등록된 MR이 없습니다. 관리자가 곡을 올리면 로그인할 수 있습니다.');return}else throw 0}
  catch(e){
    if(saved){key=saved.key;mrs=stored.filter(function(x){return !x.gone}).sort(function(x,y){return x.order-y.order});showApp()}
    else showLogin('서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.');
    return;
  }
  if(saved&&saved.salt===manifest.salt)try{await unlock(saved.key);return}catch(e){}
  showLogin();
}
$('pwForm').onsubmit=async function(e){
  e.preventDefault();if(!$('pw').value.trim())return;
  loginSay('');$('pwGo').disabled=true;$('pwGo').textContent='확인 중';
  try{
    var k=await derive($('pw').value,manifest);await unlock(k);$('pw').value='';
    if($('keep').checked)put('__key',{key:k,salt:manifest.salt}).catch(function(){});
    if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(function(){});
  }catch(x){loginSay('비밀번호가 맞지 않습니다. 대문자와 소문자, 한/영 자판 상태를 확인해 주세요.')}
  $('pwGo').disabled=false;$('pwGo').textContent='로그인';
};
$('logout').onclick=async function(){
  closeSong();sel.clear();notes=null;nkey=null;stored.forEach(function(s){if(s.memoC){delete s.memoC;save(s)}});$('find').value='';dir='';dirList=[];key=null;nextUp=null;var old=mrs;mrs=[];
  await drop('__key');for(var i=0;i<old.length;i++)await drop(old[i].id);
  if(manifest)showLogin();else location.reload();
};
async function getShared(s,prog,again){
  var aad='song:'+s.f,c=null;
  try{c=db&&await getFile(s.id)}catch(e){}
  if(c)try{return new Blob([await unseal(key,new Uint8Array(c),aad)],{type:s.type})}catch(e){}
  var r=await fetch('songs/'+s.f+'.bin',{cache:again?'reload':'default'});if(!r.ok)throw new Error('http');
  var total=+r.headers.get('content-length')||0,rd=r.body.getReader(),parts=[],n=0;
  for(;;){var x=await rd.read();if(x.done)break;parts.push(x.value);n+=x.value.length;if(total)prog(Math.min(99,Math.round(n/total*100)))}
  var u=new Uint8Array(n),o=0;parts.forEach(function(p){u.set(p,o);o+=p.length});
  var plain;try{plain=await unseal(key,u,aad)}catch(e){if(again)throw e;return getShared(s,prog,true)}
  put(s.id,u.buffer).catch(function(){});
  return new Blob([plain],{type:s.type});
}
/* ---------- 브라우저의 이전 버튼 ----------
   화면을 옮길 때 기록을 남겨, 이전을 누르면 페이지를 나가지 않고 앞 화면으로 감 */
var keepPlaying=false;
function narrow(){return matchMedia('(max-width:819px)').matches}
function hv(){return history.state&&history.state.v||''}
function enter(v){if(hv()!==v)history.pushState({v:v},'')}
function showPlayer(){if(narrow())enter('play');document.body.classList.add('open');scrollTo(0,0)}
function showDetail(p){openPl=p;enter('pl');renderList()}
function leaveDetail(){if(hv()==='pl')history.back();else{openPl=null;resetPlDel();renderList()}}
addEventListener('popstate',function(){
  var keep=keepPlaying,v=hv();keepPlaying=false;
  if(document.body.classList.contains('open')&&v!=='play'){
    if(narrow()&&!keep)closeSong();
    document.body.classList.remove('open');
  }else if(v==='play'){
    if(cur)document.body.classList.add('open');else{history.back();return}
  }
  if(v===''&&openPl){openPl=null;resetPlDel()}
  if(key)renderList();
});
function closeSong(){
  pause();loadNo++;cur=null;ready=false;au.removeAttribute('src');au.load();cueNow='';$('cue').hidden=true;
  $('player').hidden=true;$('empty').hidden=false;document.body.classList.remove('open','has');$('mini').hidden=true;
}
function renderFrom(){var a=resolve(queue.ids),i=a.indexOf(cur);$('from').textContent=queue.name+(i<0?'':' '+(i+1)+' / '+a.length)}
function beginAt(){return prefs.mode==='sec'?cur.a:0}
function fetchSong(s,prog){return s.shared?getShared(s,prog):getFile(s.id)}
/* iOS는 손가락으로 누른 순간에 한 번 재생해 두어야 이후 자동 재생을 허용함 */
function prime(){
  if(primed)return;primed=true;
  var h=new Uint8Array(44+80),d=new DataView(h.buffer);h.fill(128,44);
  h.set(enc.encode('RIFF'),0);d.setUint32(4,116,true);h.set(enc.encode('WAVEfmt '),8);d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,8000,true);d.setUint32(28,8000,true);d.setUint16(32,1,true);d.setUint16(34,8,true);h.set(enc.encode('data'),36);d.setUint32(40,80,true);
  au.src=URL.createObjectURL(new Blob([h],{type:'audio/wav'}));var p=au.play();if(p)p.catch(function(){});
}
async function openSong(s,play,stay){
  if(!stay)showPlayer();
  if(s===cur&&ready){renderFrom();renderList();if(play){seek(beginAt());start()}return}
  pause();if(play&&!stay){prime();if(s.met&&(s.met.on||s.met.cnt))metInit()}
  if(play&&s.key)keyRoute();
  var no=++loadNo;cur=s;zoom=false;ready=false;lastT=beginAt();ui();say('');
  $('zoom').setAttribute('aria-pressed','false');
  $('empty').hidden=true;$('player').hidden=false;$('title').textContent=$('miniT').textContent=s.title;
  $('mini').hidden=false;document.body.classList.add('has');
  $('rate').value=String(s.rate);if(!$('rate').value)$('rate').value='1';
  metStop();taps=[];tapNote();renderMet();renderRecs();renderNote();renderFrom();renderList();renderSecs();renderAB();
  var blob;
  try{blob=nextUp&&nextUp.id===s.id?nextUp.blob:await fetchSong(s,function(p){if(no===loadNo)$('play').textContent='받는 중 '+p+'%'})}catch(e){}
  if(no!==loadNo)return;
  if(!blob){closeSong();renderList();say(s.shared?'MR을 불러오지 못했습니다. 인터넷 연결을 확인하고 곡을 다시 눌러 주세요.':'저장된 파일을 찾지 못했습니다. 파일을 다시 추가해 주세요.');return}
  nextUp=null;if(url)URL.revokeObjectURL(url);
  url=URL.createObjectURL(blob);
  au.onloadedmetadata=function(){if(no!==loadNo||ready)return;ready=true;ui();applyRate();seek(beginAt());media();showKey();if(keyRt||s.key)keyRoute().then(function(ok){if(ok)applyKey(s.key||0)});if(play)start();prefetch()};
  au.src=url;au.load();
  if(!s.peaks){var p=await makePeaks(blob);if(p){s.peaks=p;save(s)}draw()}
}
function neighbor(d){var a=resolve(queue.ids),i=a.indexOf(cur);return a.length?a[i<0?0:(i+d+a.length)%a.length]:null}
async function prefetch(){
  if(prefs.mode!=='list'||!cur)return;var n=neighbor(1);if(!n||n===cur||(nextUp&&nextUp.id===n.id))return;
  try{var b=await fetchSong(n,function(){});if(b&&neighbor(1)===n)nextUp={id:n.id,blob:b}}catch(e){}
}
function advance(d){var n=neighbor(d);if(!n)return pause();if(n===cur){seek(beginAt());start()}else openSong(n,true,true)}
function media(){
  var m=navigator.mediaSession;if(!m||!window.MediaMetadata)return;
  try{m.metadata=new MediaMetadata({title:cur.title,artist:queue.name});
    m.setActionHandler('play',start);m.setActionHandler('pause',pause);
    m.setActionHandler('previoustrack',function(){$('prev').click()});m.setActionHandler('nexttrack',function(){advance(1)})}catch(e){}
}
async function makePeaks(blob){
  try{
    var C=window.OfflineAudioContext||window.webkitOfflineAudioContext;
    var buf=await new C(1,1,8000).decodeAudioData(await blob.arrayBuffer());
    var x=buf.getChannelData(0),n=1600,o=new Array(n),step=x.length/n,mx=0.01;
    for(var i=0;i<n;i++){var m=0;for(var j=Math.floor(i*step),e=Math.floor((i+1)*step);j<e;j++){var v=Math.abs(x[j]);if(v>m)m=v}o[i]=m;if(m>mx)mx=m}
    return o.map(function(v){return Math.round(v/mx*100)/100});
  }catch(e){return null}
}

/* ---------- 재생과 반복 ---------- */
function applyRate(){metStop();au.preservesPitch=au.webkitPreservesPitch=true;au.defaultPlaybackRate=au.playbackRate=cur.rate}
function seek(t){metStop();lastT=clamp(t,0,cur.dur);try{au.currentTime=lastT}catch(e){}draw()}
var goAt=null,goPos=0,cntNo=0,count=null;
function start(){
  if(!cur||!ready)return;clearTimeout(timer);timer=null;cntNo++;count=null;playing=true;ui();
  var m=cur.met&&met(),c=m&&m.cnt&&!(rec&&rec.phase==='play');
  if(m&&(m.on||c))metInit();
  if(au.ended||au.currentTime>=cur.dur-.05)seek(beginAt());
  lock();
  if(c&&ac&&Math.abs(au.currentTime-beginAt())<.06)countIn();else go();
}
function go(){
  if(keyRt&&ac&&ac.state!=='running')ac.resume().catch(function(){});
  goAt=ac&&ac.state==='running'?ac.currentTime:null;goPos=au.currentTime;
  var p=au.play();if(p)p.catch(function(e){if(e&&e.name==='AbortError')return;pause();say('재생을 시작하지 못했습니다. 재생 버튼을 다시 눌러 주세요.')});
}
/* 예비박: 노래의 박자선을 앞으로 이어 붙여, 마지막 박 다음에 노래가 정확히 시작됨 */
async function countIn(){
  var no=cntNo;timer=setTimeout(function(){},9e5);
  if(ac.state!=='running')await Promise.race([ac.resume().catch(function(){}),new Promise(function(f){setTimeout(f,600)})]);
  if(no!==cntNo||!playing)return;
  clearTimeout(timer);
  if(ac.state!=='running'){timer=null;go();return}
  metStop();
  var m=cur.met,r=cur.rate,per=60/m.bpm,a=au.currentTime,lat=Math.min(.3,ac.outputLatency||ac.baseLatency||0);
  var k0=Math.ceil((a-.05-m.off)/per),n=m.cnt,T0=ac.currentTime+.1+lat+(a-(m.off+(k0-n)*per))/r;count=[];
  for(var k=k0-n;k<k0;k++){var at=T0+(m.off+k*per-a)/r;click(at-lat+kD);count.push({at:at,n:k-k0+n+1})}
  timer=setTimeout(function(){timer=null;count=null;if(playing)go()},Math.max(0,(T0-ac.currentTime-prefs.lat)*1000));
}
function pause(){
  var x=rec,end=au.ended&&cur?cur.dur:au.currentTime;rec=null;
  clearTimeout(timer);timer=null;cntNo++;count=null;goAt=null;playing=false;metStop();voiceStop();au.pause();ui();
  if(wake){wake.release().catch(function(){});wake=null}
  if(x)x.phase==='rec'?finishRec(x,end):endListen(x);
}
function ui(){$('play').disabled=$('miniP').disabled=!ready;var on=!!rec&&rec.phase==='rec';document.body.classList.toggle('rec',on);$('play').textContent=!ready?'불러오는 중':on?'녹음 끝내기':playing?'멈춤':'재생';renderRecB();$('miniP').textContent=playing?'멈춤':'재생'}
/* 끝에 닿았을 때: 구간 처음 / 곡 처음 / 다음 곡 */
function wrap(){
  if(rec){if(rec.phase==='rec')rec.auto=true;pause();return}
  var list=prefs.mode==='list';
  if(prefs.gap>0){
    au.pause();if(!list)seek(beginAt());clearTimeout(timer);
    timer=setTimeout(function(){timer=null;if(playing)list?advance(1):start()},prefs.gap*1000);
  }else if(list)advance(1);
  else if(cur.met&&cur.met.cnt){au.pause();seek(beginAt());start()}
  else{seek(beginAt());if(au.paused)au.play().catch(function(){pause()})}
}
function tick(){
  if(!cur||!ready||!playing||timer||au.seeking)return;
  var t=au.currentTime;
  /* 재생 명령부터 소리가 나기까지 걸리는 시간을 재서 다음 예비박에 반영 */
  if(goAt!==null&&t>goPos+.08&&ac){var L=ac.currentTime-(t-goPos)/au.playbackRate-goAt;if(L>0&&L<.6){prefs.lat=prefs.lat*.5+L*.5;savePrefs()}goAt=null}
  if(rec){recTick(t);lastT=t;return}
  if(prefs.mode==='sec'&&lastT<cur.b&&t>=cur.b-.015){wrap();return}
  lastT=t;
}
function frame(){tick();if(playing)draw();if(cur){drawMet();drawCue()}requestAnimationFrame(frame)}
setInterval(tick,40);
au.onended=function(){if(playing&&ready&&!timer)wrap()};
au.onpause=function(){if(playing&&!timer&&!au.ended)setTimeout(function(){if(playing&&!timer&&au.paused&&!au.ended)pause()},200)};
async function lock(){try{if(navigator.wakeLock&&!wake){wake=await navigator.wakeLock.request('screen');wake.onrelease=function(){wake=null};if(!playing)pause()}}catch(e){}}
document.addEventListener('visibilitychange',function(){if(!document.hidden&&playing)lock()});

/* ---------- 구간 ---------- */
function region(a,b){
  var inside=lastT<cur.b;
  cur.a=clamp(a,0,cur.dur-MIN);cur.b=clamp(b,cur.a+MIN,cur.dur);
  renderAB();
  if(prefs.mode==='sec'&&playing&&inside&&au.currentTime>=cur.b)seek(cur.a);
  draw();
}
function moveA(t){t=clamp(t,0,cur.dur-MIN);region(t,cur.b-t<MIN?cur.dur:cur.b)}
function moveB(t){t=clamp(t,MIN,cur.dur);region(t-cur.a<MIN?0:cur.a,t)}
function renderAB(){$('aV').textContent=fmt(cur.a);$('bV').textContent=fmt(cur.b);$('dur').textContent='전체 '+fmt(cur.dur);cv.setAttribute('aria-valuemax',Math.round(cur.dur));if(!drag)setView()}
function setView(){
  if(!zoom){view=[0,cur.dur];return}
  var p=Math.max(1.5,(cur.b-cur.a)*.25);view=[Math.max(0,cur.a-p),Math.min(cur.dur,cur.b+p)];
}
$('setA').onclick=function(){moveA(au.currentTime);save(cur)};
$('setB').onclick=function(){moveB(au.currentTime);seek(cur.a);save(cur)};
[].forEach.call(document.querySelectorAll('.nudge'),function(box){
  [-1,-.1,.1,1].forEach(function(d){
    var b=document.createElement('button');b.textContent=(d>0?'+':'−')+Math.abs(d);
    b.setAttribute('aria-label',(box.dataset.k==='a'?'시작점 ':'끝점 ')+Math.abs(d)+'초 '+(d>0?'뒤로':'앞으로'));
    b.onclick=function(){box.dataset.k==='a'?region(Math.min(cur.a+d,cur.b-MIN),cur.b):region(cur.a,cur.b+d);save(cur)};
    box.append(b);
  });
});
function toggle(){if(rec&&rec.phase==='rec')rec.auto=true;playing?pause():start()}
$('play').onclick=toggle;
$('toA').onclick=function(){seek(cur.a);if(playing)start()};
function setMode(m){
  prefs.mode=m;savePrefs();
  [].forEach.call($('modes').children,function(b){b.setAttribute('aria-pressed',String(b.dataset.m===m))});
  $('secTools').hidden=m!=='sec';$('secOff').hidden=m==='sec';renderRecB();if(m!=='sec')zoom=false;$('zoom').setAttribute('aria-pressed',String(zoom));
  if(cur){setView();draw();if(ready)prefetch()}
}
[].forEach.call($('modes').children,function(b){b.onclick=function(){setMode(b.dataset.m);if(b.dataset.m==='sec')setTab('sec')}});
/* 연습 도구 메뉴 */
function setTab(p){
  prefs.tab=p;savePrefs();
  [].forEach.call($('tools').children,function(b){var on=b.dataset.p===p;b.setAttribute('aria-pressed',String(on));$('p-'+b.dataset.p).hidden=!on});
  if(cur&&p==='list')renderQueue();if(cur&&p==='note')refreshMemo();
}
function badges(){[].forEach.call($('tools').children,function(b){
  var p=b.dataset.p,m=cur&&cur.met;b.classList.toggle('has',!!cur&&(p==='met'?!!m&&(m.on||!!m.cnt):p==='rec'?!!(cur.recs&&cur.recs.length):p==='note'?view2.length>0:false))})}
[].forEach.call($('tools').children,function(b){b.onclick=function(){setTab(b.dataset.p)}});
if(!$('p-'+prefs.tab))prefs.tab='list';setTab(prefs.tab);
$('secOn').onclick=function(){setMode('sec')};
$('gap').value=String(prefs.gap);if(!$('gap').value){prefs.gap=0;$('gap').value='0'}
setMode(prefs.mode);
$('prev').onclick=function(){if(ready&&au.currentTime-beginAt()>3){seek(beginAt());return}advance(-1)};
$('next').onclick=function(){advance(1)};
$('miniP').onclick=toggle;
$('miniT').onclick=function(){showPlayer();draw()};
$('zoom').onclick=function(){zoom=!zoom;this.setAttribute('aria-pressed',String(zoom));setView();draw()};
$('whole').onclick=function(){region(0,cur.dur);save(cur)};
$('rate').onchange=function(){cur.rate=+this.value;applyRate();save(cur)};
$('gap').onchange=function(){prefs.gap=+this.value;savePrefs()};
$('back').onclick=function(){if(hv()==='play'){keepPlaying=true;history.back()}else document.body.classList.remove('open')};

/* ---------- 메트로놈 (노래 위치에 맞춰 울림) ---------- */
var ac=null,gain=null,ticks=[],anchor=null,nextK=null,taps=[];
function met(){
  var m=cur.met||(cur.met={on:false,bpm:120,off:0,cnt:0});
  /* 예전에는 예비박을 마디 수로 저장했음 */
  if(m.beats){if(m.cnt===1||m.cnt===2)m.cnt=[3,4,6,8].reduce(function(p,x){return Math.abs(x-m.cnt*m.beats)<Math.abs(p-m.cnt*m.beats)?x:p});delete m.beats}
  return m;
}
function mkAC(){
  if(ac)return true;
  try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch(e){}
  var C=window.AudioContext||window.webkitAudioContext;if(!C)return false;
  ac=new C();gain=ac.createGain();gain.connect(ac.destination);setVol();return true;
}
function metInit(){
  if(!mkAC())return;
  if(ac.state!=='running')ac.resume().catch(function(){});
}
/* 키 바꾸기: MR을 음높이 처리 경로로 한 번 연결해 두고, 키 값만 바꿔 씀 (속도는 그대로) */
var keyP=null,keyRt=null,kD=0;
function keyRoute(){
  if(!keyP)keyP=buildRoute();
  return keyP;
}
async function buildRoute(){
  if(!mkAC())return false;
  try{
    await ac.audioWorklet.addModule('src/vendor/soundtouch-processor.js');
    var node=new AudioWorkletNode(ac,'soundtouch-processor',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],processorOptions:{sampleBufferType:'circular'}});
    node.parameters.get('playbackRate').value=1;
    var out=ac.createGain(),src=ac.createMediaElementSource(au);
    src.connect(node);node.connect(out);out.connect(ac.destination);
    keyRt={node:node,out:out};
    mrOut();applyKey(cur?cur.key||0:0);
    return true;
  }catch(e){keyP=null;return false}
}
/* 음높이 처리 경로를 거치면 MR이 그만큼 늦게 들리므로, 메트로놈 클릭 시각을 그 지연만큼 보정 */
function applyKey(v){
  if(!keyRt)return;
  keyRt.node.parameters.get('pitchSemitones').value=v;
  kD=.133-.0026*v;
}
function mrOut(){if(keyRt){au.volume=1;keyRt.out.gain.value=rec&&rec.phase==='play'?prefs.mrvol/100:1}}
function showKey(){var v=cur&&cur.key||0;$('keyV').textContent=v?(v>0?'+':'−')+Math.abs(v):'원래'}
function setKey(v){
  if(!cur)return;
  cur.key=Math.max(-6,Math.min(6,Math.round(v)));save(cur);showKey();
  var s=cur;keyRoute().then(function(ok){if(ok&&cur===s)applyKey(s.key||0)});
}
$('keyD').onclick=function(){if(cur)setKey((cur.key||0)-1)};
$('keyU').onclick=function(){if(cur)setKey((cur.key||0)+1)};
function setVol(){if(gain){var v=prefs.mvol/100;gain.gain.value=v*v*1.6}}
function metStop(){
  if(ac)ticks.forEach(function(x){if(x.at>ac.currentTime)try{x.o.stop(0)}catch(e){}});
  ticks=[];anchor=null;nextK=null;
}
function click(at){
  var o=ac.createOscillator(),g=ac.createGain();o.type='square';o.frequency.value=1400;
  g.gain.setValueAtTime(0.42,at);g.gain.exponentialRampToValueAtTime(.001,at+.05);
  o.connect(g);g.connect(gain);o.start(at);o.stop(at+.06);ticks.push({o:o,at:at});
}
function metTick(){
  if(!cur||!cur.met||!cur.met.on||!ac||ac.state!=='running'||!playing||!ready||timer||au.paused||au.seeking||au.readyState<3){if(anchor!==null)metStop();return}
  var m=cur.met,now=ac.currentTime,t=au.currentTime,r=au.playbackRate,per=60/m.bpm,lat=Math.min(.3,ac.outputLatency||ac.baseLatency||0);
  /* anchor = 노래 0초에 해당하는 오디오 시계. 흔들림은 부드럽게, 이동은 즉시 반영 */
  var a=now-t/r;
  if(anchor===null||Math.abs(a-anchor)>.06){metStop();anchor=a;nextK=Math.ceil((t-.03-m.off)/per)}
  else anchor+=(a-anchor)*.08;
  var end=t+((document.hidden?1.3:.13)+lat)*r,lim=prefs.mode==='sec'&&t<cur.b?cur.b-.02:cur.dur;
  for(var n=0;n<40;n++){
    var b=m.off+nextK*per;if(b>end||b>=lim)break;
    if(b>=0)click(Math.max(now,anchor+b/r-lat+kD));
    nextK++;
  }
  if(ticks.length>60)ticks=ticks.filter(function(x){return x.at>now-.2});
}
setInterval(metTick,25);
function renderMet(){
  var m=met();$('metOn').textContent=m.on?'켜짐':'꺼짐';$('metOn').setAttribute('aria-pressed',String(m.on));$('cnt').value=String(m.cnt||0);badges();
  $('bpm').value=m.bpm;$('mvol').value=prefs.mvol;
  var d=$('dots');d.textContent='';if(m.on)d.append(el('i'));
}
function drawMet(){
  var d=$('dots').firstChild;if(!d)return;var on=false;
  if(playing&&!timer&&!au.paused){var k=(au.currentTime-cur.met.off)*cur.met.bpm/60;on=k-Math.floor(k)<.35}
  if((d.className==='on')!==on)d.className=on?'on':'';
}
function metSet(o){Object.assign(met(),o);metStop();renderMet();save(cur)}
function setBpm(v){if(!isFinite(v)||v<=0){renderMet();return}metSet({bpm:Math.round(clamp(v,30,300)*10)/10})}
$('metOn').onclick=function(){metInit();metSet({on:!met().on});taps=[];tapNote()};
$('bpm').onchange=function(){setBpm(+this.value)};
$('bpmD').onclick=function(){setBpm(met().bpm-1)};
$('bpmU').onclick=function(){setBpm(met().bpm+1)};
$('cnt').onchange=function(){metInit();metSet({cnt:+this.value})};
$('offD').onclick=function(){metSet({off:met().off-.02})};
$('offU').onclick=function(){metSet({off:met().off+.02})};
$('one').onclick=function(){metSet({off:au.currentTime})};
$('mvol').oninput=function(){prefs.mvol=+this.value;setVol();savePrefs()};
function tapNote(t){$('tapN').textContent=t||'8번 이상 누르면 빠르기가 자동으로 맞춰집니다.'}
function tapNow(){
  metInit();if(!playing||timer){tapNote('노래를 재생한 다음, 들리는 박자에 맞춰 눌러 주세요.');taps=[];return}
  var t=au.currentTime,l=taps[taps.length-1];if(taps.length&&(t<=l||t-l>2.5))taps=[];
  taps.push(t);var n=taps.length;if(n<4){tapNote(n+'번 눌렀습니다. 계속 눌러 주세요.');return}
  var mx=(n-1)/2,my=taps.reduce(function(p,x){return p+x},0)/n,u=0,v=0;
  taps.forEach(function(x,i){u+=(i-mx)*(x-my);v+=(i-mx)*(i-mx)});
  var bpm=60/(u/v),q=Math.round(bpm);if(n<16||Math.abs(bpm-q)<.25)bpm=q;
  bpm=clamp(Math.round(bpm*10)/10,30,300);metSet({bpm:bpm,off:my-mx*60/bpm});
  tapNote(n<8?n+'번 눌렀습니다. 더 누를수록 정확해집니다.':bpm+' BPM으로 맞췄습니다. 더 눌러도 됩니다.');
}
$('tap').addEventListener('pointerdown',function(e){if(e.button===0)tapNow()});
$('tap').addEventListener('click',function(e){if(e.detail===0)tapNow()});

/* ---------- 녹음 (이 기기에만 저장) ---------- */
function recs(s){return s.recs||(s.recs=[])}
function recName(r){var x=cur.secs.find(function(q){return Math.abs(q.a-r.from)<.06&&Math.abs(q.b-r.to)<.3});return x?x.n:fmt(r.from).split('.')[0]+' ~ '+fmt(r.to).split('.')[0]}
function when(t){var d=new Date(t),n=new Date(),h=d.getHours()+':'+String(d.getMinutes()).padStart(2,'0');return (d.toDateString()===n.toDateString()?'오늘':(d.getMonth()+1)+'월 '+d.getDate()+'일')+' '+h}
function renderRecB(){
  var b=$('recB'),on=rec&&rec.phase==='rec';b.disabled=!ready||recBusy;
  b.textContent=recBusy?'마이크 준비 중':on?'녹음 끝내기':prefs.mode==='sec'?'이 구간 녹음하기':'처음부터 녹음하기';
}
async function putRec(id,buf){if(db)try{await put('rec:'+id,buf);return}catch(e){}recMem[id]=buf;say('녹음을 기기에 저장하지 못했습니다. 이 화면을 닫으면 사라집니다. 필요하면 지금 파일로 저장해 주세요.')}
async function getRec(id){return recMem[id]||(db?tx(['files'],'readonly',function(t){return t.objectStore('files').get('rec:'+id)}):null)}
function dropRec(s,r){recs(s).splice(recs(s).indexOf(r),1);delete recMem[r.id];save(s);return drop('rec:'+r.id)}
function session(t){try{if(navigator.audioSession)navigator.audioSession.type=t}catch(e){}}
$('recB').onclick=async function(){
  if(recBusy)return;if(rec&&rec.phase==='rec'){rec.auto=true;pause();return}
  if(!cur||!ready)return;say('');
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia||!window.MediaRecorder){say('이 브라우저에서는 녹음할 수 없습니다. 사파리나 크롬에서 열어 주세요.');return}
  pause();metInit();var s=cur,no=loadNo,st=null;recBusy=true;renderRecB();
  try{
    session('play-and-record');
    st=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
    if(no!==loadNo||playing)throw 0;
    var ty=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(function(t){return MediaRecorder.isTypeSupported(t)});
    var m=new MediaRecorder(st,ty?{mimeType:ty,audioBitsPerSecond:128000}:{}),x={phase:'rec',s:s,mr:m,st:st,parts:[],from:beginAt(),to:prefs.mode==='sec'?cur.b:cur.dur,rate:cur.rate,leads:[],auto:false};
    m.ondataavailable=function(e){if(e.data&&e.data.size)x.parts.push(e.data)};
    await new Promise(function(ok,bad){m.onstart=function(){x.t0=performance.now();ok()};m.onerror=bad;m.start();setTimeout(bad,5000)});
    if(no!==loadNo||playing){m.stop();throw 0}
    recBusy=false;rec=x;applyRate();seek(x.from);start();
  }catch(e){
    if(st)st.getTracks().forEach(function(t){t.stop()});session('playback');
    if(e&&e.name==='NotAllowedError')say('마이크 사용이 허용되지 않았습니다. 주소창 왼쪽의 설정에서 이 사이트의 마이크를 허용한 뒤 다시 눌러 주세요.');
    else if(e&&e.name==='NotFoundError')say('마이크를 찾지 못했습니다. 마이크 연결을 확인해 주세요.');
    else if(e!==0)say('녹음을 시작하지 못했습니다. 다른 앱이 마이크를 쓰고 있는지 확인하고 다시 눌러 주세요.');
  }
  recBusy=false;renderRecB();
};
function recTick(t){
  if(rec.phase==='rec'){
    /* 녹음 파일의 어느 지점이 노래의 시작인지 여러 번 재서 가운데 값을 씀 */
    if(t>rec.from+.1&&rec.leads.length<60)rec.leads.push((performance.now()-rec.t0)/1000-(t-rec.from)/rec.rate);
    if(t>=rec.to-.015){rec.auto=true;pause()}
  }else{
    if(t>=rec.r.to-.02||t<rec.r.from-.3){pause();return}
    voiceTick(t);
  }
}
function finishRec(x,end){
  var s=x.s,no=loadNo,m=x.mr;
  m.onstop=async function(){
    x.st.getTracks().forEach(function(t){t.stop()});session('playback');
    var to=Math.min(end,x.to);if(to-x.from<1||!x.leads.length||!x.parts.length){if(cur===s)say('녹음이 너무 짧아 저장하지 않았습니다.');return}
    var bl=new Blob(x.parts,{type:m.mimeType}),l=x.leads.sort(function(a,b){return a-b});
    if(prefs.adj===null){var c=x.st.getAudioTracks()[0].getSettings();prefs.adj=Math.round(Math.min(.25,(c.latency||.02)+(ac&&ac.outputLatency||.02))*50)/50;savePrefs()}
    var r={id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),at:Date.now(),from:x.from,to:to,rate:x.rate,lead:l[Math.floor(l.length/2)],type:bl.type,size:bl.size,star:false};
    recs(s).unshift(r);await putRec(r.id,await bl.arrayBuffer());
    recs(s).filter(function(q){return !q.star}).slice(KEEP).forEach(function(q){dropRec(s,q)});save(s);
    if(cur===s){renderRecs();if(x.auto&&no===loadNo&&!playing&&ready)listen(r)}
  };
  try{m.stop()}catch(e){x.st.getTracks().forEach(function(t){t.stop()})}
}
/* 다시 듣기: MR은 원래대로 재생하고, 목소리를 노래 위치에 맞춰 함께 냄 */
async function listen(r){
  pause();metInit();var s=cur,no=loadNo,buf=null;if(!ac)return;
  try{var raw=await getRec(r.id);buf=await ac.decodeAudioData(raw.slice(0))}catch(e){}
  if(no!==loadNo||cur!==s||playing)return;
  if(!buf){say('녹음을 열지 못했습니다. 이 녹음을 지우고 다시 녹음해 주세요.');return}
  if(!vgain){vgain=ac.createGain();vgain.connect(ac.destination)}
  rec={phase:'play',r:r,buf:buf};mixVol();au.defaultPlaybackRate=au.playbackRate=r.rate;seek(r.from);start();renderRecs();
}
function endListen(x){au.volume=1;mrOut();if(cur&&ready){applyRate();seek(x.r.from)}renderRecs()}
function mixVol(){var v=prefs.vvol/100;if(vgain)vgain.gain.value=v*v*3;if(rec&&rec.phase==='play')au.volume=prefs.mrvol/100;mrOut()}
function voiceStop(){if(voice){try{voice.n.stop()}catch(e){}voice=null}}
function voiceTick(t){
  if(!ac||ac.state!=='running'||au.seeking||au.readyState<3){voiceStop();return}
  var r=rec.r,lat=Math.min(.3,ac.outputLatency||ac.baseLatency||0),now=ac.currentTime,want=r.lead+(prefs.adj||0)+(t-r.from)/r.rate+lat;
  if(voice){
    voice.d=voice.d*.9+(voice.off+(now-voice.at)-want)*.1;
    if(Math.abs(voice.off+(now-voice.at)-want)<.25&&Math.abs(voice.d)<.03)return;
    if(now-voice.at<.4)return;voiceStop();
  }
  if(want+.03<0||want>rec.buf.duration)return;
  var n=ac.createBufferSource();n.buffer=rec.buf;n.connect(vgain);n.start(now+.03,want+.03);voice={n:n,at:now+.03,off:want+.03,d:0};
}
function renderRecs(){
  var ul=$('recs'),a=recs(cur);ul.textContent='';
  a.forEach(function(r){
    var on=rec&&rec.phase==='play'&&rec.r===r,li=el('li',on?'on':''),pl=el('button','pl',on?'■':'▶'),g=el('button','go',when(r.at)),st=el('button','s star',r.star?'★':'☆'),dl=el('button','s','저장'),x=el('button','s','삭제');
    g.append(el('small','',recName(r)+' · '+fmt((r.to-r.from)/r.rate).split('.')[0]+(r.rate!==1?' · '+r.rate+'배':'')));pl.setAttribute('aria-label',when(r.at)+' 녹음 '+(on?'멈추기':'듣기'));g.tabIndex=-1;
    pl.onclick=g.onclick=function(){if(rec&&rec.phase==='rec')return;on?pause():listen(r)};
    st.setAttribute('aria-pressed',String(r.star));st.setAttribute('aria-label','지워지지 않게 하기');dl.title='내 목소리를 파일로 저장';st.onclick=function(){r.star=!r.star;save(cur);renderRecs()};
    dl.onclick=function(){exportRec(r)};
    x.onclick=function(){if(x.dataset.sure){if(on)pause();dropRec(cur,r);renderRecs()}else{x.dataset.sure=1;x.textContent='확인';x.classList.add('sure');setTimeout(function(){delete x.dataset.sure;x.textContent='삭제';x.classList.remove('sure')},3000)}};
    li.append(pl,g,st,dl,x);ul.append(li);
  });
  $('mix').hidden=!a.length;$('vvol').value=prefs.vvol;$('mrvol').value=prefs.mrvol;
  var ms=Math.round((prefs.adj||0)*1000);$('adjV').textContent=ms?'('+(ms>0?'+':'−')+(Math.abs(ms)/1000).toFixed(2)+'초)':'';
  var all=stored.reduce(function(o,s){(s.recs||[]).forEach(function(q){o.n++;o.b+=q.size;if(!q.star)o.u++});return o},{n:0,b:0,u:0});
  $('recN').textContent=a.length?'▶를 누르면 MR과 함께 들립니다. 최근 '+KEEP+'개까지 남고, ★ 녹음은 지워지지 않습니다.':'이어폰으로 MR을 들으며 불러 주세요. 끝나면 바로 들려줍니다.';
  $('recU').textContent=all.n?'이 기기의 전체 녹음: '+all.n+'개, '+(all.b/1048576).toFixed(1)+'MB. 다른 단원에게는 보이지 않습니다.':'';
  $('recClr').hidden=!all.u;badges();
}
async function exportRec(r){
  var raw=null;try{raw=await getRec(r.id)}catch(e){}if(!raw){say('녹음을 찾지 못했습니다.');return}
  var ext=/mp4/.test(r.type)?'m4a':/ogg/.test(r.type)?'ogg':'webm',d=new Date(r.at),n=(cur.title+' '+(d.getMonth()+1)+'-'+d.getDate()+' '+d.getHours()+'시'+d.getMinutes()+'분').replace(/[\\/:*?"<>|]/g,' ')+'.'+ext;
  var f=new File([raw],n,{type:r.type.split(';')[0]});
  if(navigator.canShare&&navigator.canShare({files:[f]})&&matchMedia('(pointer:coarse)').matches)try{await navigator.share({files:[f]});return}catch(e){if(e&&e.name==='AbortError')return}
  var a=document.createElement('a');a.href=URL.createObjectURL(f);a.download=n;document.body.append(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(a.href)},60000);
}
$('recClr').onclick=function(){
  var b=this;if(!b.dataset.sure){b.dataset.sure=1;b.textContent='한 번 더 누르면 모두 지워집니다';setTimeout(function(){delete b.dataset.sure;b.textContent='별표 없는 녹음 모두 지우기'},4000);return}
  delete b.dataset.sure;b.textContent='별표 없는 녹음 모두 지우기';if(rec)pause();
  stored.forEach(function(s){(s.recs||[]).filter(function(q){return !q.star}).forEach(function(q){dropRec(s,q)})});renderRecs();
};
$('vvol').oninput=function(){prefs.vvol=+this.value;mixVol();savePrefs()};
$('mrvol').oninput=function(){prefs.mrvol=+this.value;mixVol();savePrefs()};
function adj(d){prefs.adj=clamp(Math.round(((prefs.adj||0)+d)*50)/50,-.5,.8);savePrefs();voiceStop();renderRecs()}
$('adjD').onclick=function(){adj(.02)};
$('adjU').onclick=function(){adj(-.02)};
/* 아이폰은 웹에서 음악 크기를 바꿀 수 없어 조절 칸을 숨김 */
(function(){var t=new Audio();t.volume=.5;if(t.volume!==.5)$('mrvL').hidden=true})();

/* ---------- 함께 쓰는 메모 ----------
   메모 전용 저장소에 MR마다 파일 하나(notes/<곡 번호>.json)를 둠.
   고친 내용은 먼저 기기에 줄 세워 두고(ops) 최신 파일 위에 덧입혀 올리므로 여럿이 동시에 써도 사라지지 않음 */
var nkey=null,markT=null,editing=null,view2=[],flushing={},memoErr='',memoNo=0;
function rid(){return Date.now().toString(36)+Math.random().toString(36).slice(2,7)}
function nid(s){return s.n||s.f}
function b64(u){var x='';for(var i=0;i<u.length;i+=8192)x+=String.fromCharCode.apply(null,u.subarray(i,i+8192));return btoa(x)}
async function noteApi(method,s,body){
  var r;
  try{r=await fetch('https://api.github.com/repos/'+notes.repo+'/contents/notes/'+nid(s)+'.json',{method:method,cache:'no-store',headers:Object.assign({Authorization:'Bearer '+notes.token,Accept:'application/vnd.github+json'},body?{'Content-Type':'application/json'}:{}),body:body?JSON.stringify(body):undefined})}
  catch(e){throw {net:true}}
  if(!r.ok)throw {status:r.status};return r.json();
}
async function memoKey(){return nkey||(nkey=await crypto.subtle.importKey('raw',unb64(notes.key),'AES-GCM',false,['decrypt']))}
async function memoGet(s){
  var f;try{f=await noteApi('GET',s)}catch(e){if(e.status===404)return {sha:null,items:[]};throw e}
  var d=JSON.parse(dec.decode(unb64(f.content.replace(/\s/g,''))));
  if(d.items)return {sha:f.sha,items:d.items};
  /* 암호화해 저장하던 때의 파일 */
  return {sha:f.sha,items:JSON.parse(dec.decode(await unseal(await memoKey(),unb64(d.data),'note:'+nid(s))))};
}
/* 메모 저장소는 비공개라 내용을 그대로 저장함. GitHub에서 바로 읽을 수 있게 곡 제목도 넣음 */
async function memoPut(s,items,sha){
  var b={message:'Update note',content:b64(enc.encode(JSON.stringify({v:2,title:s.title,items:items.map(function(m){return {id:m.id,t:m.t,x:m.x,by:m.by||'',at:m.at}})},null,2)))};if(sha)b.sha=sha;
  return noteApi('PUT',s,b);
}
function applyOps(items,ops){
  var o=items.slice();
  ops.forEach(function(p){var i=o.findIndex(function(x){return x.id===(p.id||p.i.id)});if(p.id){if(i>=0)o.splice(i,1)}else if(i>=0)o[i]=p.i;else o.push(p.i)});
  return o;
}
/* 예전 방식의 메모를 새 모양으로 옮김 */
function oldMemo(s){
  if(!s.marks&&!s.note)return;s.memo=s.memo||[];
  (s.marks||[]).forEach(function(m){s.memo.push({id:rid(),t:m.t,x:m.x,at:Date.now(),by:''})});
  if(s.note&&s.note.trim())s.memo.push({id:rid(),t:null,x:s.note.trim().slice(0,1000),at:Date.now(),by:''});
  delete s.marks;delete s.note;save(s);
}
function memoList(s){
  var a=notes?applyOps(s.memoC||[],s.ops||[]):(s.memo||[]);
  return a.slice().sort(function(x,y){return (x.t===null?-1:x.t)-(y.t===null?-1:y.t)||x.at-y.at});
}
function change(s,op){
  if(notes){(s.ops=s.ops||[]).push(op);save(s);flush(s)}
  else{s.memo=applyOps(s.memo||[],[op]);save(s)}
  if(s===cur)renderMemo();
}
async function flush(s){
  if(!notes||flushing[s.id]||!(s.ops||[]).length)return;flushing[s.id]=true;renderMemoS();
  try{
    for(var n=0;(s.ops||[]).length;n++){
      var got=await memoGet(s),k=s.ops.length,items=applyOps(got.items,s.ops);
      try{await memoPut(s,items,got.sha)}
      catch(e){if((e.status===409||e.status===422||e.status>=500)&&n<8){await new Promise(function(f){setTimeout(f,300+Math.random()*900*(n+1))});continue}throw e}
      s.memoC=items;s.ops.splice(0,k);n=0;save(s);
    }
    memoErr='';
  }catch(e){memoErr=errText(e)}
  flushing[s.id]=false;if(s===cur)renderMemo();
}
function errText(e){
  return e&&e.net?'인터넷이 연결되면 저장됩니다.':e&&(e.status===401||e.status===403||e.status===404)?'메모 저장소에 연결할 수 없습니다. 관리자에게 알려 주세요.':'메모를 불러오거나 저장하지 못했습니다. 잠시 뒤 다시 시도합니다.';
}
async function refreshMemo(){
  var s=cur,no=++memoNo;if(!s||!notes)return;
  if((s.ops||[]).length)return flush(s);
  try{var g=await memoGet(s);if(no!==memoNo||(s.ops||[]).length)return;memoErr='';if(JSON.stringify(g.items)!==JSON.stringify(s.memoC||[])){s.memoC=g.items;save(s)}}
  catch(e){memoErr=e&&e.net?'인터넷에 연결되지 않아 저장해 둔 메모를 보여 줍니다.':errText(e)}
  if(s===cur)renderMemo();
}
function flushAll(){if(notes)stored.forEach(function(s){if(!s.gone&&(s.ops||[]).length)flush(s)})}
addEventListener('online',function(){flushAll();refreshMemo()});
setInterval(function(){if(document.hidden||!notes)return;flushAll();if(cur&&prefs.tab==='note')refreshMemo()},30000);
function markTime(){return markT===null?au.currentTime:markT}
function renderNote(){oldMemo(cur);$('memoX').value='';markT=editing=null;memoErr='';renderMemo();refreshMemo()}
function renderMemoS(){
  var t=memoErr||(notes?flushing[cur&&cur.id]?'저장하는 중입니다.':'로그인한 모두가 함께 보고 고칠 수 있습니다.':'지금은 이 기기에만 저장됩니다.');$('memoS').textContent=t;
}
function renderMemo(){
  if(!cur)return;view2=memoList(cur);badges();draw();renderMemoS();
  var lo=notes?(cur.memo||[]).length:0;$('memoUp').hidden=!lo;$('memoUp').textContent='이 기기에만 있던 메모 '+lo+'개를 함께 보기로 옮기기';$('whoB').hidden=!notes;
  if(editing)return;
  var ul=$('memos');ul.textContent='';
  view2.forEach(function(m){
    var s=cur,li=el('li'),b=el(m.t===null?'span':'button','tm',m.t===null?'전체':fmt(m.t).split('.')[0]),bd=el('div','bd',m.x),ac=el('div','ac'),ed=el('button','','수정'),x=el('button','','삭제');
    if(m.t!==null){b.setAttribute('aria-label',fmt(m.t)+'부터 재생');b.onclick=function(){if(rec&&rec.phase==='rec')return;if(rec)pause();seek(Math.max(0,m.t-2));start()}}
    if(notes)bd.append(el('small','',(m.by?m.by+' · ':'')+when(m.at)));
    ed.onclick=function(){editMemo(s,m,li)};
    x.onclick=function(){if(x.dataset.sure)change(s,{id:m.id});else{x.dataset.sure=1;x.textContent='정말 삭제';setTimeout(function(){delete x.dataset.sure;x.textContent='삭제'},3000)}};
    ac.append(ed,x);li.append(b,bd,ac);ul.append(li);
  });
}
function editMemo(s,m,li){
  editing=m.id;li.textContent='';
  var t=el('textarea'),ac=el('div','ac'),ok=el('button','primary','저장'),no=el('button','','취소'),at=m.t,tm=el('button','','시간: '+(m.t===null?'없음':fmt(m.t)));
  t.rows=3;t.maxLength=1000;t.value=m.x;t.setAttribute('aria-label','메모 수정');
  tm.onclick=function(){at=at===null?Math.round(au.currentTime*10)/10:null;tm.textContent='시간: '+(at===null?'없음':fmt(at))};
  ok.onclick=function(){var v=t.value.trim();editing=null;if(v&&(v!==m.x||at!==m.t))change(s,{i:{id:m.id,t:at,x:v,at:Date.now(),by:prefs.name||m.by||''}});else renderMemo()};
  no.onclick=function(){editing=null;renderMemo()};
  ac.append(tm,no,ok);li.append(t,ac);t.focus();
}
$('who').value=prefs.name||'';
$('who').onchange=function(){prefs.name=this.value.trim();savePrefs()};
/* 적기 시작한 순간의 시간을 붙임 */
$('memoX').oninput=function(){if(this.value&&markT===null)markT=au.currentTime;if(!this.value)markT=null};
$('memoF').onsubmit=function(e){
  e.preventDefault();var x=$('memoX').value.trim();if(!x)return;prefs.name=$('who').value.trim();savePrefs();
  var t=$('memoAt').checked?Math.round(markTime()*10)/10:null;$('memoX').value='';markT=null;$('memoX').blur();
  change(cur,{i:{id:rid(),t:t,x:x,at:Date.now(),by:notes?prefs.name||'':''}});
};
$('memoUp').onclick=function(){var s=cur,a=s.memo||[];s.memo=[];a.forEach(function(m){(s.ops=s.ops||[]).push({i:Object.assign({},m,{by:prefs.name||''})})});save(s);flush(s);renderMemo()};
/* 예비박 숫자와 시간 메모를 화면 아래에 크게 띄움 */
var cueNow='';
function drawCue(){
  var x='',num=false;
  if(count&&ac){var t=ac.currentTime;count.forEach(function(c){if(t>=c.at-.02){x=String(c.n);num=true}})}
  else if(playing&&!timer){var p=au.currentTime;view2.forEach(function(m){if(m.t!==null&&p>=m.t-1&&p<m.t+3)x=m.x})}
  if(x!==cueNow){cueNow=x;$('cue').textContent=x;$('cue').hidden=!x;$('cue').className=num?'num':''}
  if(prefs.tab==='note'&&$('markAt').textContent!==fmt(markTime()))$('markAt').textContent=fmt(markTime());
}

/* ---------- 저장한 구간 ---------- */
$('secForm').onsubmit=function(e){
  e.preventDefault();var n=$('secName').value.trim()||'구간 '+(cur.secs.length+1);
  cur.secs.push({n:n,a:cur.a,b:cur.b,m:met().on||met().cnt?Object.assign({},met()):null});$('secName').value='';$('secName').blur();renderSecs();save(cur);
};
function renderSecs(){
  var ul=$('secs');ul.textContent='';var s=cur;$('secBox').hidden=!s.secs.length;
  s.secs.forEach(function(x,i){
    var li=document.createElement('li'),g=document.createElement('button'),sm=document.createElement('small'),d=document.createElement('button');
    g.className='go';g.textContent=x.n;sm.textContent=fmt(x.a)+' ~ '+fmt(x.b)+(x.m?' · '+x.m.bpm+' BPM':'');g.append(sm);
    g.onclick=function(){if(x.m){metInit();s.met=Object.assign({},x.m);metStop();renderMet()}region(x.a,x.b);seek(x.a);save(s);start()};
    d.textContent='삭제';d.setAttribute('aria-label',x.n+' 구간 삭제');
    d.onclick=function(){if(d.dataset.sure){s.secs.splice(i,1);renderSecs();save(s)}else{d.dataset.sure=1;d.textContent='정말 삭제';setTimeout(function(){delete d.dataset.sure;d.textContent='삭제'},3000)}};
    li.append(g,d);ul.append(li);
  });
}

/* ---------- 파형 ---------- */
var col={};function colors(){var c=getComputedStyle(document.documentElement);['mark','wave','wave-in','pen'].forEach(function(k){col[k]=c.getPropertyValue('--'+k).trim()})}
colors();matchMedia('(prefers-color-scheme:dark)').addEventListener('change',function(){colors();draw()});
function X(t,w){return (t-view[0])/(view[1]-view[0])*w}
function draw(){
  if(!cur)return;
  var w=cv.clientWidth,h=cv.clientHeight,r=devicePixelRatio||1;if(!w)return;
  if(cv.width!==Math.round(w*r)||cv.height!==Math.round(h*r)){cv.width=Math.round(w*r);cv.height=Math.round(h*r)}
  var g=cv.getContext('2d');g.setTransform(r,0,0,r,0,0);g.clearRect(0,0,w,h);
  var a=X(cur.a,w),b=X(cur.b,w),mid=h/2;
  var on=prefs.mode==='sec';if(on){g.fillStyle=col.mark;g.fillRect(a,16,b-a,h-32)}
  for(var x=0;x<w;x+=3){
    var t=view[0]+x/w*(view[1]-view[0]),p=cur.peaks?cur.peaks[Math.min(cur.peaks.length-1,Math.floor(t/cur.dur*cur.peaks.length))]:.06;
    var y=Math.max(1,p*(h/2-22));g.fillStyle=(on?t>=cur.a&&t<=cur.b:t<=au.currentTime)?col['wave-in']:col.wave;g.fillRect(x,mid-y,2,y*2);
  }
  if(on){
    g.fillStyle=col['wave-in'];g.fillRect(a-1,8,2,h-16);g.fillRect(b-1,8,2,h-16);
    g.beginPath();g.arc(clamp(a,8,w-8),8,8,0,7);g.arc(clamp(b,8,w-8),h-8,8,0,7);g.fill();
  }
  g.fillStyle=col.pen;view2.forEach(function(m){if(m.t===null)return;var x=X(m.t,w);if(x<-5||x>w+5)return;g.beginPath();g.moveTo(x-5,h);g.lineTo(x+5,h);g.lineTo(x,h-9);g.fill()});
  var c=drag==='seek'||!au.seeking?au.currentTime:lastT;
  g.fillStyle=col.pen;g.fillRect(X(c,w)-1,0,2,h);
  $('cur').textContent=fmt(c);cv.setAttribute('aria-valuenow',Math.round(c));cv.setAttribute('aria-valuetext',fmt(c));
}
function at(e){var q=cv.getBoundingClientRect();return {x:e.clientX-q.left,y:e.clientY-q.top,w:q.width,h:q.height}}
cv.onpointerdown=function(e){
  if(!cur)return;var q=at(e),da=Math.abs(q.x-X(cur.a,q.w)),dbb=Math.abs(q.x-X(cur.b,q.w));
  /* 시작점 손잡이는 위쪽, 끝점 손잡이는 아래쪽에서 잡힘 */
  var on=prefs.mode==='sec';drag=(on&&q.y<44&&da<26)?'a':(on&&q.y>q.h-44&&dbb<26)?'b':'seek';
  cv.setPointerCapture(e.pointerId);mv(e);
};
function mv(e){
  if(!drag)return;var q=at(e),t=clamp(view[0]+q.x/q.w*(view[1]-view[0]),0,cur.dur);
  if(drag==='a')region(Math.min(t,cur.b-MIN),cur.b);else if(drag==='b')region(cur.a,t);else seek(t);
}
cv.onpointermove=mv;
cv.onpointerup=cv.onpointercancel=function(){if(!drag)return;var d=drag;drag=null;if(d!=='seek')save(cur);setView();draw()};
addEventListener('resize',draw);au.onseeked=draw;
document.addEventListener('keydown',function(e){
  if(!cur||$('player').hidden||/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key===' '&&e.target.tagName!=='BUTTON'){e.preventDefault();toggle()}
  else if(e.key==='ArrowLeft'){e.preventDefault();seek(au.currentTime-2)}
  else if(e.key==='ArrowRight'){e.preventDefault();seek(au.currentTime+2)}
  else if(prefs.mode!=='sec')return;
  else if(e.key==='['){$('setA').click()}
  else if(e.key===']'){$('setB').click()}
});

history.replaceState(null,'');
openDB().then(async function(d){
  db=d;if(db)try{songs=await tx(['songs'],'readonly',function(t){return t.objectStore('songs').getAll()})||[]}catch(e){}
  stored=songs.filter(function(s){return s.shared});var own=songs.filter(function(s){return !s.shared});songs=[];
  /* 없앤 '내 파일' 기능이 남긴 파일 정리 */
  if(own.length)tx(['songs','files'],'readwrite',function(t){own.forEach(function(s){t.objectStore('songs').delete(s.id);t.objectStore('files').delete(s.id)})}).catch(function(){});
  requestAnimationFrame(frame);initShared();
});
})();
