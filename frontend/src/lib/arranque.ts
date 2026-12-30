// Script inline de arranque: antes de hidratar lanza la única petición de la pantalla
// con el token que ya hay en el navegador. Nunca guarda ni enseña el token: vive solo
// en la cabecera de esa petición. Si la pantalla no es de la app, no hace nada.
// La cadena pantalla, ficha y previa corre en un worker para no esperar a que el hilo
// principal termine de hidratar; si el worker falla, se sigue por el hilo principal.
const CODIGO_WORKER = `
onmessage=function(ev){var m=ev.data;var tok=m.tok;var pref=m.pref;var s=m.s;
var cab={Authorization:'Bearer '+tok};
fetch(pref+s,{headers:cab}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;}).then(function(d){
if(!d){postMessage({tipo:'pantalla',datos:null});return;}
var base=pref.slice(0,pref.length-9);
function previaDe(id,f){
fetch(base+'seleccion/preview?solo=elegidas',{method:'POST',headers:{Authorization:'Bearer '+tok,'Content-Type':'application/json'},body:JSON.stringify({idea:f.receta.idea,reglas:f.receta.reglas,excluidas:f.receta.excluidas||[],pregunta:f.receta.pregunta,pesos:f.receta.pesos,n_empresas:f.receta.n_empresas,reparto:f.receta.reparto,max_por_sector:f.receta.max_por_sector})}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;}).then(function(pr){postMessage({tipo:'preview',id:id,datos:pr});});
}
function ficha(id,conPrevia){
postMessage({tipo:'ficha-ini',id:id});
fetch(base+'fichas/'+id,{headers:cab}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;}).then(function(f){
var hayPrevia=conPrevia&&f&&f.receta&&f.receta.id!=null;
if(hayPrevia)postMessage({tipo:'preview-ini',id:id});
postMessage({tipo:'ficha',id:id,datos:f});
if(hayPrevia)previaDe(id,f);
});
}
var ids=[];
if(s==='mias'){
var lista=d.estrategias||d['mis-estrategias']||[];var jug=null,apu=null;
for(var i=0;i<lista.length;i++){var e=lista[i];if(e&&e.id&&e.estado==='jugando'&&!jug)jug=e;if(e&&e.id&&e.estado==='apuntada'&&!apu)apu=e;}
if(jug&&!(d.ficha_primera&&d.ficha_primera.id===jug.id))ids.push({id:jug.id,p:false});
if(apu&&!(d.ficha_primera&&d.ficha_primera.id===apu.id))ids.push({id:apu.id,p:true});
}else if(s==='liga'){
var clas=d.clasificacion||d['clasificacion:']||{};var filas=clas.filas||[];var n=0;
for(var j=0;j<filas.length&&n<3;j++){var eq=filas[j]&&filas[j].equipo;if(eq&&eq.id){ids.push({id:eq.id,p:false});n++;}}
}
function precarga(clave,ruta){
postMessage({tipo:'precarga-ini',clave:clave});
fetch(base+ruta,{headers:cab}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;}).then(function(x){postMessage({tipo:'precarga',clave:clave,datos:x});});
}
if(s==='liga'||s==='seguimiento'||s.indexOf('ficha/')===0)precarga('yo','yo');
if(s!=='cuenta')precarga('avisos-lista','avisos/lista');
for(var k=0;k<ids.length;k++)postMessage({tipo:'ficha-ini',id:ids[k].id});
postMessage({tipo:'pantalla',datos:d});
for(var q=0;q<ids.length;q++)ficha(ids[q].id,ids[q].p);
});};
`;

export function scriptArranquePantalla(baseApi: string): string {
  const prefijo = baseApi === "" ? "/api/v/liga/pantalla/" : `${baseApi}/liga/pantalla/`;
  return `(function(){try{
var p=location.pathname.replace(/\\/+$/,'')||'/';var q=new URLSearchParams(location.search);var s=null;
if(/^\\/(en\\/)?liga$/.test(p))s='liga';
else if(/^\\/(en\\/)?mias$/.test(p))s=q.get('vista')==='seguimiento'?'seguimiento':'mias';
else if(/^\\/(en\\/)?privadas(\\/[^/]+)?$/.test(p))s=p.replace(/^\\/(en\\/)?/,'');
else if(/^\\/(en\\/)?cuenta(\\/.*)?$/.test(p))s='cuenta';
else if(/^\\/(en\\/)?ficha\\/[^/]+$/.test(p))s=p.replace(/^\\/(en\\/)?/,'');
if(!s)return;
var k=localStorage.getItem('liguilla-sesion')?'liguilla-sesion':null;
if(!k){for(var i=0;i<localStorage.length;i++){var kk=localStorage.key(i);if(/^sb-.*-auth-token$/.test(kk)){k=kk;break;}}}
if(!k)return;var ses=JSON.parse(localStorage.getItem(k));var tok=ses&&ses.access_token;if(!tok)return;
var partes=tok.split('.');if(partes.length!==3)return;
var pl=JSON.parse(atob(partes[1].replace(/-/g,'+').replace(/_/g,'/')));if(!pl.exp||pl.exp*1000<Date.now()+30000)return;
var pref=${JSON.stringify(prefijo)};
var codigoWorker=${JSON.stringify(CODIGO_WORKER)};
window.__vennettPrecargas={};
var resPantalla=null;var resolutores={};
window.__vennettPantalla={pantalla:s,promesa:new Promise(function(r){resPantalla=r;})};
function diferido(clave){var r;var pr=new Promise(function(res){r=res;});resolutores[clave]=r;window.__vennettPrecargas[clave]=pr;return pr;}
var base=pref.slice(0,pref.length-9);
function directo(){
fetch(pref+s,{headers:{Authorization:'Bearer '+tok}}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;}).then(function(d){
resPantalla(d);
if(!d)return;
function ficha(id){if(window.__vennettPrecargas[id])return window.__vennettPrecargas[id];var pr=fetch(base+'fichas/'+id,{headers:{Authorization:'Bearer '+tok}}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});window.__vennettPrecargas[id]=pr;return pr;}
function precargaDirecta(clave,ruta){if(!window.__vennettPrecargas[clave])window.__vennettPrecargas[clave]=fetch(base+ruta,{headers:{Authorization:'Bearer '+tok}}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});}
if(s==='liga'||s==='seguimiento'||s.indexOf('ficha/')===0)precargaDirecta('yo','yo');
if(s!=='cuenta')precargaDirecta('avisos-lista','avisos/lista');
if(s==='mias'){
var lista=d.estrategias||d['mis-estrategias']||[];var jug=null,apu=null;
for(var i=0;i<lista.length;i++){var e=lista[i];if(e&&e.id&&e.estado==='jugando'&&!jug)jug=e;if(e&&e.id&&e.estado==='apuntada'&&!apu)apu=e;}
if(jug&&!(d.ficha_primera&&d.ficha_primera.id===jug.id))ficha(jug.id);
if(apu&&!(d.ficha_primera&&d.ficha_primera.id===apu.id)){ficha(apu.id).then(function(f){try{if(!f||!f.receta||f.receta.id==null)return;var rec=f.receta;
var cuerpo={idea:rec.idea,reglas:rec.reglas,excluidas:rec.excluidas||[],pregunta:rec.pregunta,pesos:rec.pesos,n_empresas:rec.n_empresas,reparto:rec.reparto,max_por_sector:rec.max_por_sector};
window.__vennettPrecargas['preview:'+apu.id]=fetch(base+'seleccion/preview?solo=elegidas',{method:'POST',headers:{Authorization:'Bearer '+tok,'Content-Type':'application/json'},body:JSON.stringify(cuerpo)}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;});
}catch(x){}});}
}else if(s==='liga'){
var clas=d.clasificacion||d['clasificacion:']||{};var filas=clas.filas||[];var n=0;
for(var j=0;j<filas.length&&n<3;j++){var eq=filas[j]&&filas[j].equipo;if(eq&&eq.id){ficha(eq.id);n++;}}
}
});
}
var usado=false;
try{
var w=new Worker(URL.createObjectURL(new Blob([codigoWorker],{type:'text/javascript'})));
var vigia=setTimeout(function(){if(!usado){usado=true;try{w.terminate();}catch(e){}directo();}},8000);
w.onmessage=function(ev){var m=ev.data;try{
if(m.tipo==='pantalla'){usado=true;clearTimeout(vigia);resPantalla(m.datos);}
else if(m.tipo==='ficha-ini'){if(!window.__vennettPrecargas[m.id])diferido(m.id);}
else if(m.tipo==='ficha'){var rf=resolutores[m.id];if(rf){delete resolutores[m.id];rf(m.datos);}else if(!window.__vennettPrecargas[m.id])window.__vennettPrecargas[m.id]=Promise.resolve(m.datos);}
else if(m.tipo==='preview-ini'){var cp='preview:'+m.id;if(!window.__vennettPrecargas[cp])diferido(cp);}
else if(m.tipo==='preview'){var rp=resolutores['preview:'+m.id];if(rp){delete resolutores['preview:'+m.id];rp(m.datos);}else if(!window.__vennettPrecargas['preview:'+m.id])window.__vennettPrecargas['preview:'+m.id]=Promise.resolve(m.datos);}
else if(m.tipo==='precarga-ini'){if(!window.__vennettPrecargas[m.clave])diferido(m.clave);}
else if(m.tipo==='precarga'){var rc=resolutores[m.clave];if(rc){delete resolutores[m.clave];rc(m.datos);}else if(!window.__vennettPrecargas[m.clave])window.__vennettPrecargas[m.clave]=Promise.resolve(m.datos);}
}catch(e){}};
w.onerror=function(){if(!usado){usado=true;clearTimeout(vigia);directo();}};
w.postMessage({tok:tok,pref:pref,s:s});
}catch(e){directo();}
}catch(e){}})();`;
}
