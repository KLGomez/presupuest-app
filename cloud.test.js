import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

test('PostgreSQL separa titulares, familiares y terceros y conserva versiones', async t => {
    const db = new PGlite()
    t.after(()=>db.close())
    const [owner,member,other] = Array.from({length:3},()=>crypto.randomUUID())
    const as = id => db.exec("select set_config('test.uid','"+id+"',false)")
    const rows = async sql => (await db.query(sql)).rows
    await db.exec(`
        create role anon;
        create role authenticated;
        create schema auth;
        grant usage on schema auth to authenticated;
        create table auth.users (id uuid primary key);
        insert into auth.users values ('${owner}'),('${member}'),('${other}');
        create function auth.uid() returns uuid language sql stable as $$
          select current_setting('test.uid')::uuid
        $$;
    `)
    await db.exec(readFileSync('supabase/migrations/20261216185348_planner_spaces.sql','utf8'))
    await db.exec('set role anon')
    await assert.rejects(rows('select * from planner_spaces'))
    await db.exec('set role authenticated')
    await as(owner)
    await db.exec("insert into planner_spaces(kind) values ('personal'),('family')")
    await assert.rejects(db.exec(`update planner_spaces set members=array['${member}'::uuid] where kind='personal'`))
    await db.exec(`update planner_spaces set members=array['${member}'::uuid] where kind='family'`)
    await as(other)
    assert.equal((await rows('select * from planner_spaces')).length,0)
    await as(member)
    assert.equal((await rows('select * from planner_spaces')).length,1)
    await assert.rejects(db.exec("update planner_spaces set members='{}'"))
    await assert.rejects(db.exec(`update planner_spaces set owner_id='${member}'`))
    const update = `update planner_spaces set payload='{"version":1,"entries":{"planner-cards":["Demo"]}}' where revision=1 returning revision`
    assert.equal((await rows(update))[0].revision,2)
    assert.equal((await rows(update)).length,0)
    assert.equal((await rows('select * from planner_versions')).length,0)
    await as(owner)
    assert.equal((await rows('select * from planner_versions')).length,1)
    await db.exec("update planner_spaces set members='{}' where kind='family'")
    await as(member)
    assert.equal((await rows('select * from planner_spaces')).length,0)
})

import {spaceStore,upcoming} from './src/utils/sync.js'
import {backup,readMonth,saveMonth} from './src/utils/planner.js'

function fixture() {
    const entries = new Map()
    const storage = {
        getItem:key=>entries.get(key) ?? null,
        setItem:(key,value)=>entries.set(key,value),
        removeItem:key=>entries.delete(key)
    }
    const remote = {id:'family',revision:0,payload:{version:1,entries:{}}}
    const api = {
        read:async()=>structuredClone(remote),
        async update(id,rev,fields){
            if (rev!==remote.revision) return null
            remote.payload = structuredClone(fields.payload)
            return {revision:++remote.revision}
        }
    }
    return {storage,api,remote}
}

test('Los borradores se aíslan por cuenta y se sincronizan tras recuperar conexión',async()=>{
    const {storage,api,remote} = fixture()
    const db = spaceStore(storage,'a',remote)
    const snapshot = readMonth(db,'2027-02')
    saveMonth(db,snapshot,{...snapshot.data,income:140})
    await db.sync({read:async()=>{throw Error()}})
    assert.equal(db.dirty,true)
    assert.equal(spaceStore(storage,'b',remote).length,0)
    const recovered = spaceStore(storage,'a',remote)
    await recovered.sync(api)
    assert.equal(recovered.dirty,false)
    assert.deepEqual(remote.payload,backup(recovered))
    assert.equal(readMonth(spaceStore(storage,'b',remote),'2027-02').data.income,140)
})

test('Dos equipos no sobrescriben cambios simultáneos sin resolver el conflicto',async()=>{
    const {storage,api,remote} = fixture()
    const a = spaceStore(storage,'a',remote)
    const b = spaceStore(storage,'b',remote)
    a.setItem('planner-cards','["Uno"]')
    b.setItem('planner-cards','["Dos"]')
    await a.sync(api)
    await b.sync(api)
    assert.equal(b.dirty,true)
    assert.deepEqual(remote.payload.entries['planner-cards'],['Uno'])
    await b.sync(api,'remote')
    assert.equal(b.getItem('planner-cards'),'["Uno"]')
    b.setItem('planner-cards','["Tres"]')
    await b.sync(api)
    await a.sync(api)
    assert.equal(a.getItem('planner-cards'),'["Tres"]')
    assert.throws(()=>a.replace({version:1,entries:{otra:'no'}}))
})

test('Un cambio durante el envío queda pendiente para el siguiente ciclo',async()=>{
    const {storage,api,remote} = fixture()
    const db = spaceStore(storage,'a',remote)
    db.setItem('planner-cards','["Uno"]')
    await db.sync({...api,update(...args){
        db.setItem('planner-cards','["Dos"]')
        return api.update(...args)
    }})
    assert.equal(db.dirty,true)
    await db.sync(api)
    assert.equal(remote.revision,2)
    assert.deepEqual(remote.payload.entries['planner-cards'],['Dos'])
})

test('Los avisos cruzan el cambio de año sin incluir pagos ni fechas lejanas',()=>{
    const db = {getItem:key=>JSON.stringify({maturities:[
        {date:key.slice(8)+'-01',status:'pending'},
        {date:key.slice(8)+'-02',status:'paid'},
        {date:key.slice(8)+'-04',status:'pending'}
    ]})}
    assert.deepEqual(upcoming(db,new Date(2026,11,31)).map(m=>m.date),['2027-01-01'])
})

test('Rechaza sincronizar borradores que superan 4 MB sin llamar a api.update', async () => {
    const {storage,api,remote} = fixture()
    const db = spaceStore(storage,'a',remote)
    let called = false
    let status = ''
    db.subscribe(s => { status = s })
    const snapshot = readMonth(db,'2027-03')
    const bigDescription = 'x'.repeat(250000)
    const expenses = Array.from({length:17}, (_,i) => ({
        id:'e'+i, amount:10, date:'2027-03-01', categoryId:'food', type:'need', description:bigDescription
    }))
    saveMonth(db, snapshot, {...snapshot.data, expenses})
    await db.sync({...api, async update(...args){ called = true; return api.update(...args) }})
    assert.equal(called, false)
    assert.match(status, /4 MB/)
})
