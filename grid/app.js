const $ = id => document.getElementById(id);
const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
const paths = {
  canvas:'M4 4h16v16H4zM4 9h16M9 4v16',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  pencil:'m4 16 11-11 4 4L8 20l-5 1zM13 7l4 4',
  axis:'M12 3v18M3 12h18m-11-7 2-2 2 2m5 5 2 2-2 2',
  move:'M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3m14-6 3 3-3 3',
  grid:'M8 3v18M16 3v18M3 8h18M3 16h18',
  tag:'M3 4h8l10 10-7 7L3 10zM7.5 7.5h.1',
  layers:'m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5',
  person:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 8 0 0 1 16 0v2',
  sliders:'M4 7h6m4 0h6M4 17h10m4 0h2M10 4v6m6 4v6',
  search:'M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  more:'M4 12h1m6 0h1m6 0h1',plus:'M12 5v14M5 12h14',close:'m6 6 12 12M18 6 6 18',
};
const ns = 'http://www.w3.org/2000/svg';
function svg(tag, attrs={}, text) {
  const node = document.createElementNS(ns,tag);
  for (const [key,value] of Object.entries(attrs)) node.setAttribute(key,value);
  if (text !== undefined) node.textContent = text;
  return node;
}
function icon(name) {
  const s = svg('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':true});
  s.append(svg('path',{d:paths[name]})); return s;
}
for (const i of document.querySelectorAll('[data-icon]')) i.append(icon(i.dataset.icon));
const titleLabels = {title:'Map title',top:'Vertical axis · top',bottom:'Vertical axis · bottom',left:'Horizontal axis · left',right:'Horizontal axis · right'};
const storageKey = 'nikhilrado-grid-v1';
let state;
try { state = JSON.parse(localStorage.getItem(storageKey)); } catch {}
if (!state || !Array.isArray(state.brands) || !state.axes) {
  state = {title:'San Francisco coffee', axes:{top:'Aura',bottom:'Cringe',left:'Bad coffee',right:'Good coffee'},grid:true,names:true,brands:await (await fetch('/grid/sample.json')).json()};
}
state.people ??= [];
const mapItems = () => [...state.brands, ...state.people];
function positionNew(item) {
  const spots=[[.58,.37],[.42,.64],[.27,.36],[.73,.62],[.42,.17],[.76,.83],[.2,.78],[.68,.33]];
  const others=mapItems();
  const distance=s=>Math.min(...others.map(a=>Math.hypot((s[0]-a.x)*size.w,(s[1]-a.y)*size.h)),Infinity);
  [item.x,item.y]=spots.sort((a,b)=>distance(b)-distance(a))[0];
}
function initials(name) {
  const words=name.trim().split(/\s+/);
  return (words[0][0]+(words.length>1?words.at(-1)[0]:'')).toLocaleUpperCase();
}
function openMarker(item){
  if(item.kind==='person') showPerson(item);
  else choose(item,true);
}
function save() {
  try {localStorage.setItem(storageKey,JSON.stringify(state));}
  catch { $('saved').textContent='Local save unavailable'; }
}
let toastTimer;
function toast(message) {
  $('toast').textContent=message; $('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3500);
}
async function api(path,signal) {
  const r=await fetch(path,{signal});
  if (!r.ok) throw new Error((await r.json()).error || 'The request failed. Try again.');
  return r.json();
}
const tileColor = option => option.mode === 'dark' ? '#302e38' : '#ffffff';
const choiceFor = brand => brand.options[brand.selected] || brand.options[0];
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const chart=$('chart');
let size={w:0,h:0};
let drag=null;
const markerName=b=>b.caption || b.name;
const emptyAxes={top:'Top label',bottom:'Bottom label',left:'Left label',right:'Right label'};
const plotFields=new Map();
const labelMeasure=document.createElement('canvas').getContext('2d');

// Leave the text control in place so the browser owns the caret, selection and undo history.
function bindEditing(field,preview,commit,restoreFocus){
  let original='';
  field.addEventListener('focus',()=>{original=field.value;});
  field.addEventListener('input',preview);
  field.addEventListener('blur',()=>{
    const value=field.value.trim();
    if(value!==original.trim()){commit(value);save();}
    field.value=value || field.dataset.fallback || '';
    preview();
  });
  field.addEventListener('keydown',event=>{
    if(event.isComposing || event.keyCode===229 || !['Enter','Escape'].includes(event.key))return;
    event.preventDefault();
    if(event.key==='Escape')field.value=original;
    field.blur();
    restoreFocus?.();
  });
}

const titleField=$('chart-title');
function sizeTitle(){
  $('title-measure').textContent=(titleField.value || titleField.placeholder)+'\u200b';
}
bindEditing(titleField,sizeTitle,value=>{
  state.title=value;
  $('field-title').value=value;
},()=>$('edit-title').focus({preventScroll:true}));
titleField.addEventListener('input',()=>{
  if(/[\r\n]/.test(titleField.value)){
    titleField.value=titleField.value.replace(/[\r\n]+/g,' ');
    sizeTitle();
  }
});

function sizePlotField(field){
  labelMeasure.font=field.classList.contains('axis-field')?'550 12px Arial':'650 12px Arial';
  field.style.setProperty('--text-width',Math.ceil(labelMeasure.measureText(field.value || field.placeholder).width+8)+'px');
}
function plotField(key,id,value,description){
  const axis=typeof key==='string';
  let field=plotFields.get(key);
  if(!field){
    field=el('input',undefined,'plot-field '+(axis?'axis-field':'caption-field'));
    field.type='text';field.autocomplete='off';field.spellcheck=false;
    field.maxLength=axis?30:70;field.setAttribute('aria-label',description);
    if(axis)field.placeholder=emptyAxes[key];
    else field.dataset.fallback=key.name;
    bindEditing(field,()=>sizePlotField(field),next=>{
      if(axis){
        state.axes[key]=next;
        $('field-'+key).value=next;
      }else key.caption=next;
    },()=>{if(!axis)$(field.id+'-marker')?.focus({preventScroll:true});});
    plotFields.set(key,field);
    $('plot-fields').append(field);
  }
  field.id=id;
  if(document.activeElement!==field)field.value=value;
  sizePlotField(field);
  return field;
}
function placeField(field,x,baseline,anchor,maxWidth){
  field.dataset.anchor=anchor;
  field.style.left=x+'px';
  field.style.top=(baseline-13)+'px';
  field.style.setProperty('--max-width',Math.max(20,maxWidth)+'px');
}
function placeCaption(field,x,y){
  const radius=size.w<480?19:26;
  placeField(field,x,y+radius+15,'middle',Math.min(size.w*.65,2*Math.min(x,size.w-x)));
}
function coords(b) { return [b.x*size.w,b.y*size.h]; }
function place(node,b) {
  const [x,y]=coords(b);
  node.setAttribute('transform','translate('+x+' '+y+')');
  const caption=plotFields.get(b);
  if(caption)placeCaption(caption,x,y);
}
function label(text,x,y,anchor='middle') {
  return svg('text',{x,y,'text-anchor':anchor,'font-family':'Arial, sans-serif','font-size':12,'font-weight':650,fill:'#25231e','paint-order':'stroke',stroke:'#fffefa','stroke-width':4,'stroke-linejoin':'round'},text);
}
function shorten(text,max) {return text.length>max ? text.slice(0,max-1)+'…' : text;}
function draw() {
  const w=chart.clientWidth,h=chart.clientHeight;
  if (!w || !h) return;
  size={w,h};
  const cx=w/2,cy=h/2;
  chart.setAttribute('viewBox','0 0 '+w+' '+h);
  const defs=svg('defs');
  const step=w<480?22:28;
  const pat=svg('pattern',{id:'graph-grid',width:step,height:step,patternUnits:'userSpaceOnUse',x:cx%step,y:cy%step});
  pat.append(svg('path',{d:'M0 '+step+'V0H'+step,fill:'none',stroke:'#e8e3d9','stroke-width':1}));
  const shadow=svg('filter',{id:'shadow',x:'-40%',y:'-40%',width:'180%',height:'200%'});
  shadow.append(svg('feDropShadow',{dx:0,dy:2,stdDeviation:2,'flood-color':'#2b402b','flood-opacity':.13}));
  defs.append(pat,shadow);
  chart.replaceChildren(defs,svg('rect',{width:w,height:h,fill:'#fffefa'}));
  if(state.grid) chart.append(svg('rect',{width:w,height:h,fill:'url(#graph-grid)'}));
  const p=w<480?12:20;
  const axis=svg('g',{stroke:'#969183','stroke-width':1,fill:'none','stroke-linejoin':'round'});
  axis.append(svg('path',{d:'M'+p+' '+cy+'H'+(w-p)+' M'+cx+' '+(p+19)+'V'+(h-p-19)}));
  const arrows=[[p,cy,1,0],[w-p,cy,-1,0],[cx,p+19,0,1],[cx,h-p-19,0,-1]];
  for(const [x,y,dx,dy] of arrows) axis.append(svg('path',{d:'M'+(x+dx*5+dy*3)+' '+(y+dy*5+dx*3)+'L'+x+' '+y+'L'+(x+dx*5-dy*3)+' '+(y+dy*5-dx*3)}));
  for(let d=step;d<cx-p-8;d+=step) for(const x of [cx-d,cx+d]) axis.append(svg('path',{d:'M'+x+' '+(cy-2.5)+'v5'}));
  for(let d=step;d<cy-p-23;d+=step) for(const y of [cy-d,cy+d]) axis.append(svg('path',{d:'M'+(cx-2.5)+' '+y+'h5'}));
  chart.append(axis,svg('circle',{cx,cy,r:3.5,fill:'#fff',stroke:'#716d62'}));
  const horizontalLabelY = w < 480 ? cy+16 : cy-12;
  const axisLabels=[['top',cx,p+6,'middle'],['bottom',cx,h-p-1,'middle'],['left',p,horizontalLabelY,'start'],['right',w-p,horizontalLabelY,'end']];
  for(const [key,x,y,anchor] of axisLabels){
    const field=plotField(key,'axis-'+key,state.axes[key],titleLabels[key]);
    placeField(field,x,y,anchor,w*(anchor==='middle'?0.8:0.4));
  }
  const visibleFields=new Set(Object.keys(state.axes));
  for(const [index,b] of mapItems().entries()) {
    const person=b.kind==='person';
    const side=w<480?38:52;
    const g=svg('g',{class:'brand-node',role:'button',tabindex:0,'aria-label':b.name+'. Use arrow keys to move, Enter for details, or F2 to edit the label.'});
    place(g,b);
    g.append(svg('title',{},b.name));
    if(person){
      const radius=side/2;
      g.append(svg('circle',{class:'tile',r:radius,fill:'#eee8d9',stroke:'#ccc4b6',filter:'url(#shadow)'}),
        svg('text',{'text-anchor':'middle',y:6,'font-family':'Arial, sans-serif','font-size':17,'font-weight':700,fill:'#514939'},initials(b.name)));
      if(b.photo){
        const clip=svg('clipPath',{id:'portrait-'+index});
        clip.append(svg('circle',{r:radius-1}));defs.append(clip);
        const image=svg('image',{href:b.photo,x:-radius,y:-radius,width:side,height:side,preserveAspectRatio:'xMidYMid slice','clip-path':'url(#portrait-'+index+')','data-person-photo':''});
        image.addEventListener('error',()=>image.remove());g.append(image);
      }
    }else{
      const option=choiceFor(b);
      const radius=option.type==='icon'?side/2:11;
      const clip=svg('clipPath',{id:'logo-'+index});
      clip.append(svg('rect',{x:1-side/2,y:1-side/2,width:side-2,height:side-2,rx:radius-1}));
      defs.append(clip);
      g.append(svg('rect',{class:'tile',x:-side/2,y:-side/2,width:side,height:side,rx:radius,fill:tileColor(option),stroke:'#d6cfc1',filter:'url(#shadow)'}),
        svg('image',{href:option.url,x:5-side/2,y:5-side/2,width:side-10,height:side-10,preserveAspectRatio:'xMidYMid meet','clip-path':'url(#logo-'+index+')'}));
    }
    const captionId='caption-'+index;
    g.id=captionId+'-marker';
    if(state.names){
      const field=plotField(b,captionId,markerName(b),'Map label for '+b.name);
      visibleFields.add(b);
      placeCaption(field,...coords(b));
    }
    g.addEventListener('pointerdown',e=>{
      if(e.button!==0 || drag)return;
      const [x,y]=coords(b),r=chart.getBoundingClientRect();
      drag={g,b,id:e.pointerId,dx:e.clientX-r.left-x,dy:e.clientY-r.top-y,startX:e.clientX,startY:e.clientY,moved:false};
      chart.append(g);g.setPointerCapture(e.pointerId);g.classList.add('dragging');
    });
    g.addEventListener('keydown',e=>{
      if(e.key==='F2' && state.names){e.preventDefault();plotFields.get(b).focus({preventScroll:true});return;}
      if (['Enter',' '].includes(e.key)){e.preventDefault();openMarker(b);return;}
      const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
      if(!delta)return;
      e.preventDefault();const [x,y]=coords(b),step=e.shiftKey?16:4;
      move(b,x+delta[0]*step,y+delta[1]*step);place(g,b);save();
    });
    chart.append(g);
  }
  for(const [key,field] of plotFields){
    if(!visibleFields.has(key)){field.remove();plotFields.delete(key);}
  }
}
function move(b,x,y){
  const pad=state.names?Math.min(size.w*.19,shorten(markerName(b),size.w<480?13:21).length*3.7+4):28;
  b.x=clamp(x,Math.max(26,pad),size.w-Math.max(26,pad))/size.w;
  b.y=clamp(y,27,size.h-(state.names?43:27))/size.h;
}
chart.addEventListener('pointermove',e=>{
  if(!drag || drag.id!==e.pointerId)return;
  if(Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)>3)drag.moved=true;
  if(!drag.moved)return;
  const r=chart.getBoundingClientRect();
  move(drag.b,e.clientX-r.left-drag.dx,e.clientY-r.top-drag.dy);place(drag.g,drag.b);
});
function endDrag(e){
  if(!drag || e.pointerId!==drag.id)return;
  const {g,b,moved}=drag;drag=null;g.classList.remove('dragging');
  if(g.hasPointerCapture(e.pointerId))g.releasePointerCapture(e.pointerId);
  if(moved)save(); else if(e.type==='pointerup')openMarker(b);
}
chart.addEventListener('pointerup',endDrag);chart.addEventListener('pointercancel',endDrag);
new ResizeObserver(()=>{if(!drag)draw();}).observe(chart);
function makeRow(b,mapped){
  const btn=el('button',undefined,'brand-row');
  const thumb=el('span',undefined,'thumb');
  const option=mapped?choiceFor(b):{url:b.logo,mode:'light'};
  thumb.style.background=tileColor(option);
  if(option.url){const img=el('img');img.alt='';img.src=option.url;img.onerror=()=>img.hidden=true;thumb.append(img);}
  const info=el('span',undefined,'row-text');info.append(el('strong',b.name),el('small',b.domain));
  const end=el('i',undefined,'end');end.append(icon(mapped?'more':'plus'));btn.append(thumb,info,end);
  btn.setAttribute('aria-label',(mapped?'Edit ':'Choose logo for ')+b.name);
  btn.onclick=()=>mapped?choose(b,true):openResult(b);
  return btn;
}
function render(){
  if(document.activeElement!==titleField){titleField.value=state.title;sizeTitle();}
  $('count').textContent=String(state.brands.length);
  $('brand-list').replaceChildren(...state.brands.map(b=>makeRow(b,true)));
  if(!state.brands.length)$('brand-list').append(el('p','Search above to add your first brand.'));
  $('people-count').textContent=String(state.people.length);
  $('people-list').replaceChildren(...state.people.map(person=>personRow(person,true)));
  if(!state.people.length)$('people-list').append(el('p','No people added yet.'));
  for(const key of ['grid','names'])$(key).setAttribute('aria-pressed',state[key]);
  draw();
}
for(const key of ['grid','names'])$(key).onclick=()=>{state[key]=!state[key];render();save();};
const panels={brands:'library',people:'people-library',axes:'settings'};
function tab(active) {
  for(const [key,panel] of Object.entries(panels)){
    $(panel).hidden=key!==active;
    $(key+'-tab').setAttribute('aria-pressed',key===active);
  }
}
for(const key of Object.keys(panels)) $(key+'-tab').onclick=()=>tab(key);
$('edit-title').onclick=()=>{titleField.focus({preventScroll:true});titleField.setSelectionRange(titleField.value.length,titleField.value.length);};
for(const [key,name] of Object.entries(titleLabels)){
  const wrap=el('label',name),input=el('input');input.id='field-'+key;input.maxLength=key==='title'?70:30;
  input.value=key==='title'?state.title:state.axes[key];
  input.oninput=()=>{if(key==='title')state.title=input.value;else state.axes[key]=input.value;render();save();};
  wrap.append(input);$('fields').append(wrap);
}
let timer,controller;
$('search').oninput=()=>{
  clearTimeout(timer);controller?.abort();
  const q=$('search').value.trim();
  const out=$('search-results');out.replaceChildren();
  if(q.length<2)return;
  controller=new AbortController();const signal=controller.signal;
  out.append(el('div','Searching…','note'));
  timer=setTimeout(async()=>{
    try {
      const rows=await api('/grid/api/search?q='+encodeURIComponent(q),signal);
      if(signal.aborted)return;
      out.replaceChildren(...rows.map(b=>makeRow(b,false)));
      if(!rows.length)out.append(el('div','No companies found. Try a name or domain.','note'));
    }catch(e){if(!signal.aborted)out.replaceChildren(el('div',e.message,'note'));}
  },250);
};
const modal=$('picker'),body=$('pick-body');
let lookup;
function showModal(name,type='BRAND ARTWORK'){
  $('picker-type').textContent=type;
  $('pick-title').textContent=name;body.replaceChildren();
  if(!modal.open)modal.showModal();
}
$('close-picker').onclick=()=>modal.close();
modal.onclose=()=>lookup?.abort();
modal.onclick=e=>{if(e.target===modal){const r=modal.getBoundingClientRect();if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom)modal.close();}};
async function openResult(result){
  const existing=state.brands.find(b=>b.domain===result.domain);
  if(existing)return choose(existing,true);
  showModal(result.name);body.append(el('p','Retrieving brand artwork…'));
  lookup?.abort();lookup=new AbortController();const signal=lookup.signal;
  try{
    const profile=await api('/grid/api/brand?domain='+encodeURIComponent(result.domain),signal);
    if(signal.aborted)return;
    if(!profile.options.length && result.logo) profile.options.push({url:result.logo,type:'logo',mode:'light'});
    if(!profile.options.length){body.replaceChildren(el('p','Context.dev has no logo for this company yet.'));return;}
    choose({...profile,selected:0},false);
  }catch(e){if(!signal.aborted)body.replaceChildren(el('p',e.message));}
}
function choose(b,mapped){
  showModal(b.name);
  let selected=b.selected||0;
  body.append(el('p',b.options.length===1?'One logo available.':'Choose the artwork to show on your map.'));
  const choices=el('div',undefined,'choices');
  const actions=el('div',undefined,'actions');
  const submit=el('button',mapped?'Save logo':'Add to map','primary');
  const failed=new Set();
  const buttons=b.options.map((option,i)=>{
    const btn=el('button',undefined,'choice');btn.setAttribute('aria-pressed',i===selected);
    const preview=el('span',undefined,'preview');preview.style.background=tileColor(option);
    const img=el('img');img.alt='';img.src=option.url;
    img.onerror=()=>{failed.add(i);btn.disabled=true;img.hidden=true;btn.lastChild.textContent='Unavailable';if(i===selected)submit.disabled=true;};
    preview.append(img);btn.append(preview,el('small',(option.type==='icon'?'Icon':'Logo')+' '+(i+1)));
    btn.onclick=()=>{selected=i;buttons.forEach((node,j)=>node.setAttribute('aria-pressed',j===i));submit.disabled=failed.has(i);};
    return btn;
  });
  choices.append(...buttons);
  if(mapped){
    const remove=el('button','Remove brand','remove');remove.onclick=()=>{
      state.brands=state.brands.filter(item=>item!==b);modal.close();render();save();toast(b.name+' removed');
    };actions.append(remove);
  }
  submit.onclick=()=>{
    b.selected=selected;
    if(!mapped){
      positionNew(b);state.brands.push(b);
      $('search').value='';$('search').oninput();
    }
    modal.close();render();save();toast(mapped?'Logo updated':b.name+' added');
  };
  actions.append(submit);body.append(choices,actions);
}
function personAvatar(person){
  const avatar=el('span',initials(person.name),'thumb person-avatar');
  if(person.photo){
    const image=el('img');image.alt='';
    image.onload=()=>avatar.replaceChildren(image);
    image.src=person.photo;
  }
  return avatar;
}
function roleDescription(person){
  return [person.title,person.company].filter(Boolean).join(' · ') || person.headline || person.location || '';
}
function personRow(person,mapped){
  const button=el('button',undefined,'brand-row');
  const text=el('span',undefined,'row-text');text.append(el('strong',person.name),el('small',roleDescription(person)));
  const end=el('i',undefined,'end');end.append(icon(mapped?'more':'plus'));
  button.append(personAvatar(person),text,end);
  button.setAttribute('aria-label','View '+person.name);
  button.onclick=()=>showPerson(person);
  return button;
}
let peopleSearch;
$('people-query').oninput=()=>{
  peopleSearch?.abort();
  $('people-results').replaceChildren();
};
$('people-form').onsubmit=async event=>{
  event.preventDefault();
  peopleSearch?.abort();
  const query=$('people-query').value.trim();
  const out=$('people-results');
  if(query.length<2){out.replaceChildren(el('div','Enter at least two characters.','note'));return;}
  peopleSearch=new AbortController();const signal=peopleSearch.signal;
  out.replaceChildren(el('div','Searching people…','note'));
  try{
    const results=await api('/grid/api/people/search?q='+encodeURIComponent(query),signal);
    if(signal.aborted)return;
    out.replaceChildren(...results.map(person=>personRow(person,false)));
    if(!results.length)out.append(el('div','No people found. Try a different name or role.','note'));
  }catch(error){if(!signal.aborted)out.replaceChildren(el('div',error.message,'note'));}
};
const pendingPortraits=new Map();
function loadPortrait(person){
  let request=pendingPortraits.get(person.linkedinUrl);
  if(!request){
    request=api('/grid/api/people/photo?profile='+encodeURIComponent(person.linkedinUrl))
      .then(async ({photo})=>{
        if(!photo)return null;
        const image=new Image();image.src=photo;await image.decode();
        return photo;
      }).finally(()=>pendingPortraits.delete(person.linkedinUrl));
    pendingPortraits.set(person.linkedinUrl,request);
  }
  return request;
}
async function previewPortrait(person,avatar,status){
  try{
    const photo=await loadPortrait(person);
    if(!photo){status.textContent='No profile photo available.';return;}
    person.photo=photo;
    avatar.replaceWith(personAvatar(person));status.remove();
    if(state.people.includes(person)){
      save();
      if(drag)chart.addEventListener('lostpointercapture',()=>requestAnimationFrame(render),{once:true});
      else render();
    }
  }catch{status.textContent='Photo lookup failed. Reopen the profile to retry.';}
}
function showPerson(result){
  const mapped=state.people.find(person=>person.id===result.id);
  const person=mapped||result;
  showModal(person.name,'PERSON PROFILE');
  const summary=el('div',undefined,'profile-summary');
  const info=el('div');info.append(el('p',roleDescription(person)));
  if(person.location && person.location!==roleDescription(person))info.append(el('small',person.location));
  const avatar=personAvatar(person);
  summary.append(avatar,info);
  if(!person.photo && person.linkedinUrl){
    const status=el('p','Looking up profile photo…');status.setAttribute('role','status');
    info.append(status);
    void previewPortrait(person,avatar,status);
  }
  const actions=el('div',undefined,'actions');
  if(person.linkedinUrl){
    const link=el('a','View LinkedIn profile ↗','profile-link');
    link.href=person.linkedinUrl;link.target='_blank';link.rel='noopener noreferrer';actions.append(link);
  }
  const button=el('button',mapped?'Remove person':'Add to map',mapped?'remove':'primary');
  button.onclick=()=>{
    if(mapped) state.people=state.people.filter(item=>item!==mapped);
    else{
      person.kind='person';positionNew(person);state.people.push(person);
      $('people-query').value='';$('people-query').oninput();
    }
    modal.close();render();save();toast(person.name+(mapped?' removed':' added'));
  };
  actions.append(button);body.append(summary,actions);
}
render();save();
async function embedImage(node){
  const response=await fetch(node.getAttribute('href'),{signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('A logo could not be loaded for export. Try another logo.');
  const blob=await response.blob();
  const data=await new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);
  });
  node.setAttribute('href',data);
}
$('export').onclick=async()=>{
  if(document.activeElement===titleField || document.activeElement?.classList.contains('plot-field'))document.activeElement.blur();
  const button=$('export');button.disabled=true;
  let imageUrl;
  try{
    const {w,h}=size;
    const map=chart.cloneNode(true);
    for(const [key,field] of plotFields){
      const axis=typeof key==='string';
      const value=axis?state.axes[key]:markerName(key);
      if(!value)continue;
      const text=label(value,parseFloat(field.style.left),parseFloat(field.style.top)+13,field.dataset.anchor);
      if(axis){text.setAttribute('fill','#575249');text.setAttribute('font-weight',550);}
      labelMeasure.font=(axis?'550':'650')+' 12px Arial';
      const available=parseFloat(field.style.getPropertyValue('--max-width'))-6;
      if(labelMeasure.measureText(value).width>available){
        text.setAttribute('textLength',available);text.setAttribute('lengthAdjust','spacingAndGlyphs');
      }
      map.append(text);
    }
    await Promise.all(Array.from(map.querySelectorAll('image'),async node=>{
      try{await embedImage(node);}
      catch(error){if(node.hasAttribute('data-person-photo'))node.remove();else throw error;}
    }));
    const title=state.title||'Untitled map';
    const header=80, inset=22;
    const out=svg('svg',{width:w+2*inset,height:h+header+inset,viewBox:'0 0 '+(w+2*inset)+' '+(h+header+inset)});
    const titleText=svg('text',{x:inset,y:47,'font-family':'Helvetica, Arial, sans-serif','font-weight':700,'font-size':36,fill:'#151515'},title);
    const canvas=el('canvas'),ctx=canvas.getContext('2d');ctx.font='bold 36px Helvetica, Arial, sans-serif';
    if(ctx.measureText(title).width>w){titleText.setAttribute('textLength',w);titleText.setAttribute('lengthAdjust','spacingAndGlyphs');}
    map.setAttribute('width',w);map.setAttribute('height',h);map.setAttribute('y',header);map.setAttribute('x',inset);
    out.append(svg('rect',{width:'100%',height:'100%',fill:'#fffefa'}),titleText,
      svg('line',{x1:inset,x2:w+inset,y1:header-12,y2:header-12,stroke:'#ded9cf'}),map);
    imageUrl=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(out)],{type:'image/svg+xml'}));
    const img=new Image();img.src=imageUrl;await img.decode();
    canvas.width=(w+2*inset)*3;canvas.height=(h+header+inset)*3;ctx.drawImage(img,0,0,canvas.width,canvas.height);
    const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!png)throw Error('PNG export failed. Try again.');
    const link=el('a');link.href=URL.createObjectURL(png);link.download=(title.replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-|-$/g,'').toLowerCase()||'brand-map')+'.png';
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);toast('PNG exported');
  }catch(e){toast(e.message||'Could not export the map.');}
  finally{if(imageUrl)URL.revokeObjectURL(imageUrl);button.disabled=false;}
};
