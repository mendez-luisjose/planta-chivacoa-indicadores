import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';

test('el frontend no incluye datos privados ni credenciales heredadas',()=>{
  const files=['index.html',...readdirSync('src').map(p=>join('src',p))];
  for(const file of files){
    const text=readFileSync(file,'utf8');
    assert.ok(!text.includes('crypto.subtle.digest'),file);
    assert.ok(!text.includes('AUTH_HASH_'),file);
    assert.ok(!text.includes('window.DASHBOARD_DATA='),file);
    assert.ok(!text.includes('google.script.run'),file);
    assert.ok(!text.includes('<?!='),file);
  }
});
test('el esquema protege roles y publicación',()=>{
  const sql=readFileSync('supabase/migrations/001_initial.sql','utf8');
  assert.ok(sql.includes('enable row level security'));
  assert.ok(sql.includes('s.version_id is distinct from j.base_version'));
  assert.ok(sql.includes("check (plant='0713')"));
  assert.ok(sql.includes('from public,anon,authenticated'));
  assert.ok(!/create policy[^;]*for (?:insert|all|update)/is.test(sql));
});
