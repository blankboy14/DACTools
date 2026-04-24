/* ══ CONFIG ══ */
const DACC_CHAIN={
  chainId:'0x5586',chainName:'DAC Testnet',
  nativeCurrency:{name:'DAC Coin',symbol:'DACC',decimals:18},
  rpcUrls:['https://rpctest.dachain.tech'],
  blockExplorerUrls:['https://explorer.dachain.io']
};
const DACC_CHAIN_INT=21894;
const DACC_EXPLORER='https://explorer.dachain.io/Transaction/';

/* Wallets known to support batch (multiple simultaneous requests) */
const BATCH_CAPABLE_RDNS=new Set([
  'io.metamask',
  'io.metamask.flask',
  'com.coinbase.wallet',
  'io.rabby',
  'com.brave.wallet',
]);
/* Single-request wallets (Trust, OKX mobile etc.) */
const SEQUENTIAL_RDNS=new Set([
  'com.trustwallet.app',
  'com.okex.wallet',
  'app.phantom',
]);

/* ══ STATE ══ */
let account=null,_prov=null,daccBal=0,sending=false,_connectedWalletName='',_walletRdns='';
let cancelRequested=false;
let _isBatchCapable=true;

/* ══ EIP-6963 ══ */
const eip6963Providers=new Map();
function setupEIP6963(){
  window.addEventListener('eip6963:announceProvider',(event)=>{
    const detail=event.detail;
    if(!detail?.info?.rdns||!detail?.provider) return;
    eip6963Providers.set(detail.info.rdns,detail);
    if(document.getElementById('step1').classList.contains('active')) renderWallets();
  });
  window.dispatchEvent(new Event('eip6963:requestProvider'));
}

/* ══ LEGACY ══ */
const LEGACY_DEFS=[
  {rdns:'io.metamask',name:'MetaMask',icon:'🦊',desc:'Most popular Web3 wallet',check:p=>!!p?.isMetaMask&&!p?.isOKExWallet&&!p?.isOkxWallet&&!p?.isCoinbaseWallet&&!p?.isBraveWallet&&!p?.isTrust&&!p?.isTrustWallet&&!p?.isRabby&&!p?.isPhantom},
  {rdns:'com.okex.wallet',name:'OKX Wallet',icon:'⬡',desc:'OKX exchange wallet',check:p=>!!(p?.isOKExWallet||p?.isOkxWallet),altKey:'okxwallet'},
  {rdns:'app.phantom',name:'Phantom',icon:'👻',desc:'Phantom EVM wallet',check:p=>!!p?.isPhantom&&!p?.isBraveWallet,altPath:['phantom','ethereum']},
  {rdns:'com.trustwallet.app',name:'Trust Wallet',icon:'🛡️',desc:'Trust Wallet extension',check:p=>!!(p?.isTrust||p?.isTrustWallet),altKey:'trustwallet'},
  {rdns:'com.coinbase.wallet',name:'Coinbase Wallet',icon:'🔵',desc:'Coinbase official wallet',check:p=>!!p?.isCoinbaseWallet},
  {rdns:'com.brave.wallet',name:'Brave Wallet',icon:'🦁',desc:'Built-in Brave wallet',check:p=>!!p?.isBraveWallet},
  {rdns:'io.rabby',name:'Rabby Wallet',icon:'🐰',desc:'Rabby by DeBank',check:p=>!!p?.isRabby},
];
function getLegacyProviders(){
  const set=new Set();
  const add=p=>{if(p&&typeof p.request==='function')set.add(p)};
  if(window.ethereum?.providers?.length) window.ethereum.providers.forEach(add);
  add(window.okxwallet);add(window.trustwallet);
  try{add(window.phantom?.ethereum)}catch(e){}
  add(window.ethereum);
  return[...set];
}
function getLegacyWallets(){
  const provs=getLegacyProviders();const found=[];const claimed=new Set();
  for(const def of LEGACY_DEFS){
    let matched=null;
    if(def.altKey&&window[def.altKey]){const ap=window[def.altKey];if(!claimed.has(ap)&&def.check(ap))matched=ap;}
    if(!matched&&def.altPath){try{let obj=window;for(const k of def.altPath)obj=obj[k];if(obj&&!claimed.has(obj)&&def.check(obj))matched=obj;}catch(e){}}
    if(!matched){for(const p of provs){if(!claimed.has(p)&&def.check(p)){matched=p;break}}}
    if(matched){found.push({...def,provider:matched});claimed.add(matched)}
  }
  return found;
}
function getAllWallets(){
  const wallets=[];const seenRdns=new Set();
  for(const [rdns,detail] of eip6963Providers){
    seenRdns.add(rdns);
    wallets.push({rdns,name:detail.info.name,icon:null,iconUrl:detail.info.icon||null,desc:'EIP-6963 · '+rdns,provider:detail.provider,isEIP6963:true});
  }
  for(const w of getLegacyWallets()){if(!seenRdns.has(w.rdns))wallets.push({...w,isEIP6963:false});}
  return wallets;
}

/* ══ DETECT BATCH CAPABILITY ══ */
function detectBatchCapability(rdns){
  if(BATCH_CAPABLE_RDNS.has(rdns)) return true;
  if(SEQUENTIAL_RDNS.has(rdns)) return false;
  // Unknown wallet: check if it has providers array (multi-provider = usually batch capable)
  if(window.ethereum?.providers?.length>0) return true;
  return true; // optimistic default
}

/* ══ BROWSER ══ */
function detectBrowser(){
  const ua=navigator.userAgent;
  if(ua.includes('Brave')||navigator.brave) return{name:'Brave',icon:'🦁'};
  if(ua.includes('OPR')||ua.includes('Opera')) return{name:'Opera',icon:'🔴'};
  if(ua.includes('Edg')) return{name:'Microsoft Edge',icon:'🌀'};
  if(ua.includes('Chrome')&&!ua.includes('Chromium')) return{name:'Google Chrome',icon:'🟡'};
  if(ua.includes('Firefox')) return{name:'Firefox',icon:'🦊'};
  if(ua.includes('Safari')&&!ua.includes('Chrome')) return{name:'Safari',icon:'🧭'};
  return{name:'Browser',icon:'🌐'};
}

/* ══ RENDER WALLETS ══ */
function renderWallets(){
  const br=detectBrowser();
  $('browserRow').innerHTML=`<span style="font-size:14px">${br.icon}</span><span><b>${br.name}</b> detected — Extensions scanned ✅</span>`;
  const wallets=getAllWallets();window.__wallets=wallets;
  const eipCount=wallets.filter(w=>w.isEIP6963).length;
  $('eipBadge').textContent=`⚡ EIP-6963 · ${eipCount} isolated provider${eipCount!==1?'s':''} detected`;
  let html='';
  if(wallets.length===0){
    html=`<div style="text-align:center;padding:1.5rem 0;color:var(--mu);font-size:13px">😕 No wallet extension found.<br><a href="https://metamask.io" target="_blank" style="color:var(--a)">Install MetaMask 🦊</a> Then reload 🔄</div>`;
  } else {
    html=wallets.map((w,i)=>{
      const iconHtml=w.iconUrl?`<img src="${w.iconUrl}" style="width:24px;height:24px;border-radius:6px;object-fit:contain" onerror="this.style.display='none'">`:`<span style="font-size:20px">${w.icon||'💼'}</span>`;
      const badge=w.isEIP6963?`<span class="bdg bdg-g">EIP-6963</span>`:`<span class="bdg bdg-o">legacy</span>`;
      const batchBadge=detectBatchCapability(w.rdns)?`<span class="bdg bdg-g">batch</span>`:`<span class="bdg" style="background:rgba(139,127,255,0.1);color:var(--pu);border:1px solid rgba(139,127,255,0.2)">sequential</span>`;
      return `<button class="wbtn" id="wb${i}" onclick="connectWallet(${i})">
        <div class="wico">${iconHtml}</div>
        <div class="winf">
          <div class="wname">${w.name} ${badge} ${batchBadge}</div>
          <div class="wdesc">${w.isEIP6963?w.name+' · isolated provider':w.desc}</div>
        </div>
        <span class="warr" id="wa${i}">→</span>
      </button>`;
    }).join('');
  }
  html+=`<div class="wdiv">or</div>
  <button class="wbtn" id="wbWC" onclick="connectWC()">
    <div class="wico"><span style="font-size:20px">🔗</span></div>
    <div class="winf">
      <div class="wname">WalletConnect <span class="bdg bdg-p">QR Code</span></div>
      <div class="wdesc">MetaMask Mobile, Trust Mobile &amp; 540+ wallets</div>
    </div>
    <span class="warr" id="waWC">→</span>
  </button>`;
  $('wlist').innerHTML=html;
}

/* ══ CONNECT ══ */
async function connectWallet(i){
  setAlert('connErr','','ae');
  const w=(window.__wallets||[])[i];
  if(!w) return;
  setBusy('wb'+i,'wa'+i,true);
  try{
    const accounts=await w.provider.request({method:'eth_requestAccounts'});
    if(!accounts?.length) throw new Error('No accounts returned');
    account=accounts[0];_prov=w.provider;
    _connectedWalletName=w.name;_walletRdns=w.rdns||'';
    _isBatchCapable=detectBatchCapability(w.rdns||'');
    await afterConnect(w.name);
  }catch(e){
    setBusy('wb'+i,'wa'+i,false);
    if(e.code===4001||e.code===-32603) setAlert('connErr','⚠️ Connection cancel kora hoyeche. Wallet-e "Connect" dao.','ae');
    else if(e.message?.includes('already pending')) setAlert('connErr','⚠️ Wallet-e already request pending. Wallet open koro.','aw');
    else setAlert('connErr','❌ '+(e.message||'Unknown error').slice(0,100),'ae');
  }
}
function setBusy(btnId,arrId,busy){
  const b=$(btnId),a=$(arrId);
  if(b) b.classList.toggle('loading',busy);
  if(a) a.textContent=busy?'⏳':'→';
}

/* ══ WALLETCONNECT ══ */
async function connectWC(){
  setAlert('connErr','','ae');setBusy('wbWC','waWC',true);
  try{
    if(!window.EthereumProvider){
      await loadScript('https://unpkg.com/@walletconnect/ethereum-provider@2.17.0/dist/umd/index.min.js');
      window.EthereumProvider=window['@walletconnect/ethereum-provider']?.EthereumProvider;
    }
    if(!window.EthereumProvider) throw new Error('WalletConnect load fail');
    const wcp=await window.EthereumProvider.init({
      projectId:'b4c27f5e0ab28a49b7fa1c7d2ad1d0c3',chains:[DACC_CHAIN_INT],
      optionalChains:[1,56,137],showQrModal:true,
    });
    await wcp.connect();
    account=wcp.accounts[0];_prov=wcp;
    _connectedWalletName='WalletConnect';_walletRdns='walletconnect';
    _isBatchCapable=false; // WalletConnect mobile wallets: sequential is safer
    await afterConnect('WalletConnect');
  }catch(e){
    setBusy('wbWC','waWC',false);
    if(e.message?.includes('User rejected')||e.message?.includes('closed')) setAlert('connErr','⚠️ QR scan cancel kora hoyeche.','aw');
    else setAlert('connErr','❌ WalletConnect: '+(e.message||'').slice(0,80),'ae');
  }
}
function loadScript(src){
  return new Promise((res,rej)=>{
    const s=document.createElement('script');s.src=src;s.onload=res;s.onerror=()=>rej(new Error('Script load fail'));
    document.head.appendChild(s);
  });
}

/* ══ AFTER CONNECT ══ */
async function afterConnect(walletName){
  const rawChain=await _prov.request({method:'eth_chainId'});
  const chainInt=parseInt(rawChain,16);
  $('waddr').textContent=sh(account);
  $('wnet').textContent=chainInt===DACC_CHAIN_INT?'DAC Testnet · Chain 21894':'Chain '+chainInt+' (Wrong network!)';
  $('connWalletName').textContent=walletName;
  $('netLabel').textContent=chainInt===DACC_CHAIN_INT?'DAC Testnet':'Wrong Network';
  setStep(2);
  if(chainInt!==DACC_CHAIN_INT){$('netWarn').style.display='flex';$('goBtn').disabled=true;}
  else{$('netWarn').style.display='none';$('goBtn').disabled=false;loadBalance();}
  _prov.on?.('accountsChanged',accs=>{
    if(!accs.length){disconnectWallet();}
    else{account=accs[0];$('waddr').textContent=sh(account);loadBalance();}
  });
  _prov.on?.('chainChanged',newChain=>{
    const ci=parseInt(newChain,16);
    $('wnet').textContent=ci===DACC_CHAIN_INT?'DAC Testnet · Chain 21894':'Chain '+ci+' (Wrong network!)';
    if(ci===DACC_CHAIN_INT){$('netWarn').style.display='none';$('goBtn').disabled=false;loadBalance();}
    else{$('netWarn').style.display='flex';$('goBtn').disabled=true;}
  });
}

/* ══ DISCONNECT ══ */
function disconnectWallet(){
  try{if(_prov?.disconnect)_prov.disconnect();if(_prov?.removeAllListeners)_prov.removeAllListeners();}catch(e){}
  account=null;_prov=null;daccBal=0;sending=false;cancelRequested=false;_connectedWalletName='';_walletRdns='';
  $('Transactionlog').innerHTML='';$('finalA').className='alert';$('backBtn').style.display='none';$('cancelBtn').style.display='none';
  $('pFill').style.width='0%';$('toAddr').value='';$('amt').value='0.001';$('Transactioncnt').value='10';
  $('sumBox').style.display='none';setAlert('s2err','','ae');
  setStep(1);setTimeout(renderWallets,150);
}

/* ══ SWITCH NETWORK ══ */
async function switchToDACC(){
  try{
    await _prov.request({method:'wallet_switchEthereumChain',params:[{chainId:DACC_CHAIN.chainId}]});
  }catch(e){
    if(e.code===4902||e.code===-32603){
      try{await _prov.request({method:'wallet_addEthereumChain',params:[DACC_CHAIN]});}
      catch(e2){setAlert('s2err','❌ Network add korte parini: '+(e2.message||'').slice(0,60),'ae');}
    }
  }
}

/* ══ BALANCE ══ */
async function loadBalance(){
  $('tokWrap').innerHTML='<div style="display:flex;align-items:center;gap:10px;color:var(--mu);font-size:13px;padding:.5rem 0"><div class="spin"></div> Checking balance… 💰🔍</div>';
  try{
    const hex=await _prov.request({method:'eth_getBalance',params:[account,'latest']});
    daccBal=parseInt(hex,16)/1e18;renderBalance();
  }catch(e){
    $('tokWrap').innerHTML='<div style="color:var(--mu);font-size:13px;padding:.5rem 0">❌ Balance load korte parini.</div>';
  }
}
function renderBalance(){
  const disp=daccBal<0.000001?'0':daccBal.toFixed(6);
  $('tokWrap').innerHTML=`<div class="bal-card sel"><div><div class="bal-sym">DACC</div><div class="bal-amount">${disp} DAC Coin</div></div><div class="bal-check">✓</div></div>`;
  updSum();
}

/* ══ SUMMARY ══ */
function updSum(){
  const to=$('toAddr').value.trim(),amt=parseFloat($('amt').value)||0,cnt=parseInt($('Transactioncnt').value)||0;
  $('sRcv').textContent=to?sh(to):'—';
  $('sAmt').textContent=amt?amt+' DACC':'—';
  $('sCnt').textContent=cnt?cnt+' transactions':'—';
  $('sTotal').textContent=(amt&&cnt)?(amt*cnt).toFixed(6)+' DACC':'—';
  $('sumBox').style.display='flex';
}

/* ══ GO STEP 3 ══ */
function goStep3(){
  setAlert('s2err','','ae');
  const to=$('toAddr').value.trim(),amt=parseFloat($('amt').value),cnt=parseInt($('Transactioncnt').value);
  if(!to||!to.startsWith('0x')||to.length!==42) return setAlert('s2err','❌ Valid 0x receiver address dao','ae');
  if(!amt||amt<=0) return setAlert('s2err','❌ Amount thik karo','ae');
  if(!cnt||cnt<1||cnt>50) return setAlert('s2err','❌ Transaction count 1–50 er modhye rako','ae');
  if(to.toLowerCase()===account.toLowerCase()) return setAlert('s2err','⚠️ Nijer address-e pathachho!','aw');
  if(daccBal<amt*cnt) return setAlert('s2err',`⚠️ Balance kom! Balance: ${daccBal.toFixed(6)} DACC, Dorkar: ${(amt*cnt).toFixed(6)} DACC`,'aw');
  setStep(3);
  $('pTo').textContent=to;
  $('pTotal').textContent=cnt+' × '+amt+' DACC = '+(amt*cnt).toFixed(6)+' DACC';
  $('pCnt').textContent='0/'+cnt;
  // Show wallet mode info
  const modeEl=$('walletModeInfo');
  if(!_isBatchCapable){
    modeEl.textContent='ℹ️ '+_connectedWalletName+' ek sate multiple request nete pare na. Tai transactions gulo ekti ekti kore pathano hobe (sequential mode).';
    modeEl.style.display='block';modeEl.className='alert ai show';
  } else {
    modeEl.textContent='⚡ '+_connectedWalletName+' batch mode support kore — sob transactions ek sate pathano hochhe.';
    modeEl.style.display='block';modeEl.className='alert as show';
  }
  cancelRequested=false;
  $('cancelBtn').style.display='flex';
  $('backBtn').style.display='none';
  startBatch(to,amt,cnt);
}

function goBack(){
  sending=false;cancelRequested=false;
  $('Transactionlog').innerHTML='';$('finalA').className='alert';$('backBtn').style.display='none';$('cancelBtn').style.display='none';
  $('pFill').style.width='0%';$('walletModeInfo').style.display='none';
  setStep(2);loadBalance();
}

/* ══ CANCEL ══ */
function cancelAllTransaction(){
  if(!sending) return;
  cancelRequested=true;
  $('cancelBtn').disabled=true;
  $('cancelBtn').textContent='🔄 Cancelling...';
  setAlertEl('finalA','⚠️ Cancel request pathano hoyeche. Pending wallet requests gulo wallet-e manually reject koro.','aw');
  $('finalA').style.display='block';
}

/* ══ BATCH SEND ══ */
async function startBatch(to,amt,cnt){
  if(sending) return;
  sending=true;
  for(let i=0;i<cnt;i++) addRow(i+1,'p','Wallet-e confirm karo...');
  const valueHex='0x'+Math.floor(amt*1e18).toString(16);
  let done=0,fail=0,cancelled=0;

  if(_isBatchCapable){
    /* ── BATCH MODE: all requests fired simultaneously ── */
    setProg(0,cnt,'Sob '+cnt+'ta request ek sathe pathachhi...');
    const jobs=Array.from({length:cnt},(_,i)=>
      _prov.request({method:'eth_sendTransaction',params:[{from:account,to,value:valueHex}]})
        .then(h=>({i,hash:h,ok:true}))
        .catch(e=>({i,err:e,ok:false}))
    );
    const results=await Promise.allSettled(jobs);
    for(const r of results){
      if(cancelRequested){
        const v=r.status==='fulfilled'?r.value:{i:0,ok:false};
        if(v.ok){updRow(v.i+1,'ok','Sent!',v.hash);done++;}
        else{updRow(v.i+1,'skip','Cancelled / Rejected');cancelled++;}
      } else {
        const v=r.status==='fulfilled'?r.value:{i:0,ok:false,err:r.reason};
        if(v.ok){updRow(v.i+1,'ok','Sent!',v.hash);done++;}
        else{const msg=v.err?.code===4001?'User rejected':(v.err?.message||'').slice(0,50);updRow(v.i+1,'fail','Failed: '+msg);fail++;}
      }
      setProg(done+fail+cancelled,cnt,(done+fail+cancelled)+'/'+cnt+' complete');
    }
  } else {
    /* ── SEQUENTIAL MODE: one at a time ── */
    setProg(0,cnt,'Sequential mode: ekti ekti pathachhi...');
    for(let i=0;i<cnt;i++){
      if(cancelRequested){
        // Cancel all remaining
        for(let j=i;j<cnt;j++){updRow(j+1,'skip','Cancelled');cancelled++;}
        setProg(done+fail+cancelled,cnt,'Cancelled!');
        break;
      }
      updRow(i+1,'p','Wallet-e confirm karo ('+(i+1)+'/'+cnt+')...');
      try{
        const hash=await _prov.request({method:'eth_sendTransaction',params:[{from:account,to,value:valueHex}]});
        updRow(i+1,'ok','Sent!',hash);done++;
      }catch(e){
        const msg=e?.code===4001?'User rejected':(e?.message||'').slice(0,50);
        updRow(i+1,'fail','Failed: '+msg);fail++;
        // If user rejected, ask if we should continue or stop
        if(e?.code===4001&&i<cnt-1){
          cancelRequested=true;
          // Cancel rest silently
          for(let j=i+1;j<cnt;j++){updRow(j+1,'skip','Cancelled (user rejected previous)');cancelled++;}
          setProg(done+fail+cancelled,cnt,'Stopped after rejection');
          break;
        }
      }
      setProg(done+fail,cnt,(done+fail)+'/'+cnt+' complete');
    }
  }

  sending=false;
  $('cancelBtn').style.display='none';
  $('backBtn').style.display='flex';

  if(cancelled>0&&done===0&&fail===0){
    setAlertEl('finalA','🚫 Sob '+cnt+'ta transaction cancel kora hoyeche.','ae');
  } else if(cancelled>0){
    setAlertEl('finalA',`⚠️ ${done}ta sent, ${fail}ta failed, ${cancelled}ta cancelled.`,'ai');
  } else if(fail===0){
    setAlertEl('finalA','✅ Sob '+cnt+'ta transaction successfully sent!','as');
  } else if(done===0){
    setAlertEl('finalA','❌ Sob '+cnt+'ta fail/rejected hoyeche.','ae');
  } else {
    setAlertEl('finalA',`⚠️ ${done}ta sent, ${fail}ta fail/rejected.`,'ai');
  }
  $('finalA').style.display='block';
}

/* ══ UTILS ══ */
const $=id=>document.getElementById(id);
const sh=a=>a.slice(0,6)+'…'+a.slice(-4);
function setAlert(id,msg,cls){
  const el=$(id);
  if(!msg){el.className='alert';el.style.display='none';return;}
  el.textContent=msg;el.className='alert '+cls+' show';
}
function setAlertEl(id,msg,cls){const el=$(id);el.textContent=msg;el.className='alert '+cls+' show';}
function setStep(n){
  for(let i=1;i<=3;i++){
    $('step'+i).classList.remove('active');
    const sc=$('sc'+i),sl=$('sl'+i);
    sc.classList.remove('on','done');sl.classList.remove('on','done');
    if(i<n){sc.classList.add('done');sl.classList.add('done');}
    else if(i===n){sc.classList.add('on');sl.classList.add('on');}
    const sln=$('sln'+(i));
    if(sln){sln.classList.toggle('done',i<n);}
  }
  $('step'+n).classList.add('active');
}
function setProg(done,total,lbl){
  $('pFill').style.width=Math.round(done/total*100)+'%';
  $('pCnt').textContent=done+'/'+total;
  $('pLbl').textContent=lbl;
}
function addRow(n,status,msg){
  const log=$('Transactionlog'),d=document.createElement('div');
  d.className='Transactionrow';d.id='tr'+n;
  d.innerHTML=`<span class="Transactionn">Transaction ${n}</span><span class="Transactiond ${status}" id="td${n}"></span><span class="Transactionm" id="tm${n}">${msg}</span>`;
  log.appendChild(d);log.scrollTop=log.scrollHeight;
}
function updRow(n,status,msg,hash){
  const dot=$('td'+n),m=$('tm'+n);
  if(dot) dot.className='Transactiond '+status;
  if(m){
    if(hash) m.innerHTML=`${msg} <a class="Transactionh" href="${DACC_EXPLORER}${hash}" target="_blank">${hash.slice(0,14)}…</a>`;
    else m.textContent=msg;
  }
  const log=$('Transactionlog');if(log) log.scrollTop=log.scrollHeight;
}

/* ══ INIT ══ */
window.addEventListener('load',()=>{
  setupEIP6963();
  setTimeout(renderWallets,400);
});