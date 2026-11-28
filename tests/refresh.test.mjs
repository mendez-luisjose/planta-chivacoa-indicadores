import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

function fixture(reload){
  const elements=new Map();
  const node=id=>{
    if(!elements.has(id))elements.set(id,{hidden:false,disabled:false,textContent:'',value:'',dataset:{},handlers:{},attributes:{},
      addEventListener(event,handler){this.handlers[event]=handler;},
      setAttribute(key,value){this.attributes[key]=value;},removeAttribute(key){delete this.attributes[key];},
      querySelector(){return node(id+'-label');},replaceChildren(){},append(){}});
    return elements.get(id);
  };
  const context={window:{},document:{hidden:false,getElementById:node,addEventListener(){}},setInterval(){},Intl,Date,console};
  vm.runInNewContext(readFileSync(new URL('../src/updates.js',import.meta.url),'utf8'),context);
  context.window.initializeUpdates({admin:false,server:true,reload,call:async()=>({version:'v1'})},{publication:{version:'v1',publishedAt:'2026-11-14T12:00:00Z',source:'archivo-privado.xlsx'}});
  return {node,click:()=>node('check-updates').handlers.click()};
}

test('actualizar conserva el panel y bloquea solicitudes simultáneas',async()=>{
  let finish,calls=0;
  const f=fixture(()=>{calls++;return new Promise(resolve=>finish=resolve);});
  const pending=f.click();
  assert.equal(f.node('check-updates').disabled,true);
  assert.equal(f.node('check-updates').attributes['aria-busy'],'true');
  await f.click();assert.equal(calls,1);
  finish({publication:{version:'v2',publishedAt:'2026-11-15T12:00:00Z'}});await pending;
  assert.equal(f.node('check-updates').disabled,false);
  assert.equal(f.node('new-publication').hidden,true);
  assert.match(f.node('publication-connection').textContent,/nueva publicación/);
  assert.ok(!f.node('publication-date').textContent.includes('archivo-privado'));
});

test('un fallo al actualizar conserva los indicadores y permite reintentar',async()=>{
  let calls=0;
  const f=fixture(async()=>{if(++calls===1)throw new Error('Sin conexión');return {publication:{version:'v1'}};});
  await f.click();assert.match(f.node('publication-connection').textContent,/Se conserva la vista actual/);
  assert.equal(f.node('check-updates').disabled,false);
  await f.click();assert.match(f.node('publication-connection').textContent,/Datos al día/);
});

test('una sesión vencida avisa sin recargar ni ocultar el panel',async()=>{
  const f=fixture(async()=>{const e=new Error('Sesión vencida');e.status=401;throw e;});
  await f.click();assert.match(f.node('publication-connection').textContent,/sesión venció/);
  assert.equal(f.node('check-updates').disabled,false);
});

