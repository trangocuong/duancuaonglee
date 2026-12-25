import React from 'react';
import {createRoot} from 'react-dom/client';
import Home from './app/page';
import './app/globals.css';
import './host.css';
const scope=new URLSearchParams(location.search).get("scope");
if(scope==='mdl'||scope==='ssd')sessionStorage.setItem("evaluationPart",scope);
const part=sessionStorage.getItem('evaluationPart');
if(part && ['mdl','ssd','legacy'].includes(part)){
  const original=window.fetch.bind(window);
  window.fetch=(input,init)=>{
    if(typeof input!=='string'||!input.startsWith('/api/evaluation/'))return original(input,init);
    const headers=new Headers(init?.headers);
    headers.set('X-Eval-Part',part);
    return original(input,{...init,headers});
  };
}
createRoot(document.getElementById('evaluation-root')!).render(<Home />);

// The site page hosting this frame enlarges it to the whole window while a dialog is open,
// because the dialogs are wider than the area beside the site sidebar.
if (window.parent !== window) {
  let open = false;
  const report = () => {
    const next = Boolean(document.querySelector('.modal-backdrop'));
    if (next === open) return;
    open = next;
    window.parent.postMessage({type: 'qeval:dialog', open}, location.origin);
  };
  new MutationObserver(report).observe(document.body, {childList: true, subtree: true});
}
