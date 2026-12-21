import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'

test('PostgreSQL separa titulares, familiares y terceros y conserva versiones', async t => {
    const db = new PGlite()
    t.after(()=>db.close())
    const [owner,member,other] = Array.from({length:3},()=>crypto.randomUUID())
    const as = async (id, email = '') => {
        await db.exec("select set_config('test.uid','"+id+"',false)")
        await db.exec("select set_config('test.email','"+email+"',false)")
    }
    const rows = async sql => (await db.query(sql)).rows
    await db.exec(`
        create role anon;
        create role authenticated;
        create schema auth;
        grant usage on schema auth to authenticated;
        create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
        insert into auth.users (id, email, raw_user_meta_data) values
          ('${owner}', 'owner@gmail.com', '{"full_name":"Katherine Gomez"}'::jsonb),
          ('${member}', 'ana.perez@gmail.com', '{}'::jsonb),
          ('${other}', 'intruso@gmail.com', '{"name":"Intruso"}'::jsonb);
        create function auth.uid() returns uuid language sql stable as $$
          select current_setting('test.uid')::uuid
        $$;
        create function auth.jwt() returns jsonb language sql stable as $$
          select jsonb_build_object('email', coalesce(current_setting('test.email', true), ''))
        $$;
    `)
    await db.exec(readFileSync('supabase/migrations/20261216185348_planner_spaces.sql','utf8'))
    await db.exec(readFileSync('supabase/migrations/20261218140500_security_hardening.sql','utf8'))
    await db.exec(readFileSync('supabase/migrations/20261218164500_family_invites.sql','utf8'))
    await db.exec(readFileSync('supabase/migrations/20261218170500_member_profiles.sql','utf8'))
    await db.exec(readFileSync('supabase/migrations/20261218181500_email_due_notifications.sql','utf8'))
    await db.exec(readFileSync('supabase/migrations/20261221000000_email_due_hardening.sql','utf8'))
    await db.exec(readFileSync('supabase/migrations/20261221120000_ai_quota.sql','utf8'))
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
    // Endurecimiento: rechazar payloads con claves ajenas o tipos inválidos
    await assert.rejects(db.exec(`update planner_spaces set payload='{"version":1,"entries":{"malicioso":123}}' where kind='family'`))
    await assert.rejects(db.exec(`update planner_spaces set payload='{"version":1,"entries":{"planner-2026-11":[]}}' where kind='family'`))
    // Endurecimiento: rechazar titular en members o miembros duplicados
    await assert.rejects(db.exec(`update planner_spaces set members=array['${owner}'::uuid] where kind='family'`))
    await assert.rejects(db.exec(`update planner_spaces set members=array['${member}'::uuid,'${member}'::uuid] where kind='family'`))
    // Endurecimiento anti-ráfaga: múltiples updates en <30s no duplican ni desplazan el snapshot previo
    await db.exec(`update planner_spaces set payload='{"version":1,"entries":{"planner-cards":["Ráfaga"]}}' where kind='family'`)
    assert.equal((await rows('select * from planner_versions')).length,1)
    // Endurecimiento: un integrante puede abandonar voluntariamente vía leave_family_space, pero no editar members directo
    await as(member)
    assert.equal((await rows('select * from planner_spaces')).length,1)
    const familyId = (await rows('select id from planner_spaces'))[0].id
    await db.exec(`select public.leave_family_space('${familyId}'::uuid)`)
    assert.equal((await rows('select * from planner_spaces')).length,0)
    await assert.rejects(db.exec(`select public.leave_family_space('${familyId}'::uuid)`))
    await as(owner, 'owner@gmail.com')
    assert.equal((await rows("select cardinality(members) as n from planner_spaces where kind='family'"))[0].n,0)
    // Invitaciones: no exponer token_hash por SELECT
    await assert.rejects(rows('select token_hash from planner_invites'))
    // Invitación abierta de un solo uso
    const openInv = (await rows(`select * from public.create_family_invite('${familyId}'::uuid, null, 'Casa')`))[0]
    assert.ok(openInv.token && openInv.token.length >= 60)
    // No-titular no puede crear invitaciones
    await as(member, 'ana@gmail.com')
    await assert.rejects(rows(`select * from public.create_family_invite('${familyId}'::uuid, null, 'Casa')`))
    // Aceptar invitación abierta y verificar uso único
    const acceptedSpace = (await rows(`select public.accept_family_invite('${openInv.token}', null) as sid`))[0].sid
    assert.equal(acceptedSpace, familyId)
    assert.equal((await rows('select * from planner_spaces')).length,1)
    await assert.rejects(rows(`select public.accept_family_invite('${openInv.token}', null)`))
    // Salir para probar invitación restringida por correo
    await db.exec(`select public.leave_family_space('${familyId}'::uuid)`)
    await as(owner, 'owner@gmail.com')
    const emailInv = (await rows(`select * from public.create_family_invite('${familyId}'::uuid, 'Ana@gmail.com', 'Casa Gómez')`))[0]
    assert.equal(emailInv.invited_email, 'ana@gmail.com')
    // Tercero no ve ni puede aceptar la invitación de ana@gmail.com aun con el token
    await as(other, 'intruso@gmail.com')
    assert.equal((await rows('select id from planner_invites')).length,0)
    await assert.rejects(rows(`select public.accept_family_invite('${emailInv.token}', null)`))
    await assert.rejects(rows(`select public.decline_family_invite('${emailInv.id}'::uuid)`))
    // Ana sí la ve por RLS y puede aceptarla por ID
    await as(member, 'ana@gmail.com')
    assert.equal((await rows('select id, space_label from planner_invites')).length,1)
    await rows(`select public.accept_family_invite(null, '${emailInv.id}'::uuid)`)
    assert.equal((await rows('select * from planner_spaces')).length,1)
    // Revocación por titular y rechazo por destinatario
    await db.exec(`select public.leave_family_space('${familyId}'::uuid)`)
    await as(owner, 'owner@gmail.com')
    const revInv = (await rows(`select * from public.create_family_invite('${familyId}'::uuid, null, 'Casa')`))[0]
    await db.exec(`select public.revoke_family_invite('${revInv.id}'::uuid)`)
    await as(member, 'ana@gmail.com')
    await assert.rejects(rows(`select public.accept_family_invite('${revInv.token}', null)`))
    await as(owner, 'owner@gmail.com')
    const decInv = (await rows(`select * from public.create_family_invite('${familyId}'::uuid, 'ana@gmail.com', 'Casa')`))[0]
    await as(member, 'ana@gmail.com')
    await db.exec(`select public.decline_family_invite('${decInv.id}'::uuid)`)
    await assert.rejects(rows(`select public.accept_family_invite('${decInv.token}', null)`))
    // Perfiles legibles de integrantes: titular y miembro ven nombres sin correos completos; tercero queda bloqueado
    await as(owner, 'owner@gmail.com')
    await db.exec(`update planner_spaces set members=array['${member}'::uuid] where kind='family'`)
    const ownerView = await rows(`select id, display_name, is_owner from public.space_member_profiles('${familyId}'::uuid)`)
    assert.equal(ownerView.length, 2)
    assert.deepEqual(ownerView[0], { id: owner, display_name: 'Katherine Gomez', is_owner: true })
    assert.deepEqual(ownerView[1], { id: member, display_name: 'ana.perez', is_owner: false })
    assert.equal(Object.keys(ownerView[0]).includes('email'), false)
    await as(member, 'ana.perez@gmail.com')
    const memberView = await rows(`select id, display_name, is_owner from public.space_member_profiles('${familyId}'::uuid)`)
    assert.equal(memberView.length, 2)
    assert.equal(memberView[0].display_name, 'Katherine Gomez')
    await as(other, 'intruso@gmail.com')
    await assert.rejects(rows(`select * from public.space_member_profiles('${familyId}'::uuid)`))
    // Limpiar para cerrar el test con el estado esperado
    await as(owner, 'owner@gmail.com')
    await db.exec("update planner_spaces set members='{}' where kind='family'")
    await as(member, 'ana@gmail.com')
    assert.equal((await rows('select * from planner_spaces')).length,0)

    // Preferencias de correo: RLS, validación de zona horaria/days_before y bloqueo de tablas internas
    await as(owner, 'owner@gmail.com')
    await db.exec("insert into public.notification_preferences(user_id,email_due_alerts,days_before,timezone) values ('"+owner+"',true,3,'America/Argentina/Buenos_Aires')")
    await assert.rejects(db.exec("update public.notification_preferences set days_before=7 where user_id='"+owner+"'"))
    await assert.rejects(db.exec("update public.notification_preferences set timezone='Zona/Invalida' where user_id='"+owner+"'"))
    assert.equal((await rows('select email_due_alerts, days_before from public.notification_preferences')).length,1)
    await assert.rejects(rows('select * from public.maturity_email_logs'))
    await assert.rejects(rows('select * from public.due_maturities_to_notify()'))
    await assert.rejects(rows(`select public.claim_test_email_slot('${owner}'::uuid, 300)`))
    await assert.rejects(db.exec(`update public.notification_preferences set last_test_email_at=now() where user_id='${owner}'`))
    // Regresión PostgREST .upsert(): ON CONFLICT DO UPDATE incluye user_id = excluded.user_id
    await db.exec(`insert into public.notification_preferences(user_id,email_due_alerts,days_before,timezone) values ('${owner}',false,1,'America/Argentina/Buenos_Aires') on conflict (user_id) do update set user_id = excluded.user_id, email_due_alerts = excluded.email_due_alerts, days_before = excluded.days_before, timezone = excluded.timezone`)
    assert.equal((await rows(`select email_due_alerts, days_before from public.notification_preferences where user_id='${owner}'`))[0].email_due_alerts, false)
    await db.exec(`insert into public.notification_preferences(user_id,email_due_alerts,days_before,timezone) values ('${owner}',true,3,'America/Argentina/Buenos_Aires') on conflict (user_id) do update set user_id = excluded.user_id, email_due_alerts = excluded.email_due_alerts, days_before = excluded.days_before, timezone = excluded.timezone`)
    assert.equal((await rows(`select email_due_alerts, days_before from public.notification_preferences where user_id='${owner}'`))[0].days_before, 3)
    await assert.rejects(db.exec(`update public.notification_preferences set user_id='${other}' where user_id='${owner}'`))
    await as(other, 'intruso@gmail.com')
    assert.equal((await rows('select * from public.notification_preferences')).length,0)
    await assert.rejects(db.exec("insert into public.notification_preferences(user_id,email_due_alerts) values ('"+owner+"',false)"))

    // Consulta interna del cron (service_role / postgres): filtra pendientes, cruza año y deduplica con maturity_email_logs
    await as(owner, 'owner@gmail.com')
    const personalId = (await rows("select id from planner_spaces where kind='personal'"))[0].id
    const decPayload = JSON.stringify({
        version: 1,
        entries: {
            'planner-2026-12': {
                maturities: [
                    { id: 'm-today', service: 'Internet', amount: 12500, date: '2026-12-31', status: 'pending' },
                    { id: 'm-paid', service: 'Gas', amount: 5000, date: '2026-12-31', status: 'paid' },
                    { id: 'm-invalid-date', service: 'Fecha imposible', amount: 1000, date: '2026-02-31', status: 'pending' },
                ],
            },
            'planner-2027-01': {
                maturities: [
                    { id: 'm-jan', service: 'Expensas', amount: 45000, date: '2027-01-02', status: 'pending', card: 'Visa', sequence: '2/6' },
                    { id: 'm-far', service: 'Seguro', amount: 20000, date: '2027-01-10', status: 'pending' },
                ],
            },
        },
    })
    await db.exec(`update planner_spaces set payload='${decPayload}'::jsonb where id='${personalId}'::uuid`)
    await db.exec('reset role')
    const dueFirst = await rows("select user_id, email, display_name, space_id, maturity_id, service, amount::float8 as amount, due_date::text as due_date, card, sequence from public.due_maturities_to_notify('2026-12-31T12:00:00Z'::timestamptz)")
    assert.equal(dueFirst.length, 2)
    assert.equal(dueFirst[0].maturity_id, 'm-today')
    assert.equal(dueFirst[0].email, 'owner@gmail.com')
    assert.equal(dueFirst[1].maturity_id, 'm-jan')
    assert.equal(dueFirst[1].due_date, '2027-01-02')
    assert.equal(dueFirst[1].card, 'Visa')
    await db.exec(`insert into public.maturity_email_logs(user_id,space_id,maturity_id,due_date) values ('${owner}','${personalId}','m-today','2026-12-31'),('${owner}','${personalId}','m-jan','2027-01-02')`)
    const dueAfter = await rows("select maturity_id from public.due_maturities_to_notify('2026-12-31T12:00:00Z'::timestamptz)")
    assert.equal(dueAfter.length, 0)
    // claim_test_email_slot: atómico para usuarios nuevos y existentes con cooldown
    const firstOwnerClaim = (await rows(`select public.claim_test_email_slot('${owner}'::uuid, 300) as ok`))[0].ok
    assert.equal(firstOwnerClaim, true)
    const secondOwnerClaim = (await rows(`select public.claim_test_email_slot('${owner}'::uuid, 300) as ok`))[0].ok
    assert.equal(secondOwnerClaim, false)
    const firstMemberClaim = (await rows(`select public.claim_test_email_slot('${member}'::uuid, 300) as ok`))[0].ok
    assert.equal(firstMemberClaim, true)
    const secondMemberClaim = (await rows(`select public.claim_test_email_slot('${member}'::uuid, 300) as ok`))[0].ok
    assert.equal(secondMemberClaim, false)
    // claim_ai_quota: bloqueado para roles cliente y atómico para service_role/postgres
    await db.exec('set role authenticated')
    await as(owner, 'owner@gmail.com')
    await assert.rejects(rows(`select public.claim_ai_quota('${owner}'::uuid, 2)`))
    await assert.rejects(rows('select * from public.ai_usage_daily'))
    await db.exec('reset role')
    const q1 = (await rows(`select public.claim_ai_quota('${owner}'::uuid, 2) as q`))[0].q
    assert.deepEqual(q1, { allowed: true, used: 1, limit: 2, remaining: 1 })
    const q2 = (await rows(`select public.claim_ai_quota('${owner}'::uuid, 2) as q`))[0].q
    assert.deepEqual(q2, { allowed: true, used: 2, limit: 2, remaining: 0 })
    const q3 = (await rows(`select public.claim_ai_quota('${owner}'::uuid, 2) as q`))[0].q
    assert.deepEqual(q3, { allowed: false, used: 2, limit: 2, remaining: 0 })
})

import {buildDueReminderEmail,buildTestReminderEmail,escapeHtml,groupNotificationsByUser} from './api/_email.js'
import {clearAccountDrafts,spaceStore,upcoming} from './src/utils/sync.js'
import {authProviderLabel,buildInviteUrl,clearPendingInvite,displayAccountName,friendlyUserName,googleOAuthOptions,hasLocalPlannerData,readInviteTokenFromUrl,readOAuthCallbackError,readPendingInvite,resolveDefaultSpace,savePendingInvite,shortAuthorName,spaceDisplayLabel,userInitials} from './src/utils/auth.js'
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

test('clearAccountDrafts elimina borradores y último espacio solo de la cuenta indicada', () => {
    const entries = new Map([
        ['cloud-draft:a:sp1', '{"revision":1}'],
        ['cloud-draft:a:sp2', '{"revision":2}'],
        ['cloud-draft-corrupt:a:sp1', '{roto'],
        ['planner_last_space:a', 'sp1'],
        ['cloud-draft:b:sp1', '{"revision":1}'],
        ['cloud-draft-corrupt:b:sp1', '{roto'],
        ['planner_last_space:b', 'sp1'],
        ['planner-2026-12', '{"income":100}']
    ])
    const storage = {
        get length(){ return entries.size },
        key: i => [...entries.keys()][i],
        removeItem: k => entries.delete(k)
    }
    const removed = clearAccountDrafts(storage, 'a')
    assert.equal(removed, 4)
    assert.equal(entries.has('cloud-draft:a:sp1'), false)
    assert.equal(entries.has('cloud-draft:a:sp2'), false)
    assert.equal(entries.has('cloud-draft-corrupt:a:sp1'), false)
    assert.equal(entries.has('planner_last_space:a'), false)
    assert.equal(entries.has('cloud-draft:b:sp1'), true)
    assert.equal(entries.has('cloud-draft-corrupt:b:sp1'), true)
    assert.equal(entries.has('planner_last_space:b'), true)
    assert.equal(entries.has('planner-2026-12'), true)
})

test('spaceStore recupera borradores corruptos y emite códigos de estado estructurados', async () => {
    const {storage,api,remote} = fixture()
    storage.setItem('cloud-draft:a:family', '{json-truncado')
    const store = spaceStore(storage, 'a', remote)
    assert.equal(store.recoveredCorruptDraft, true)
    assert.equal(store.dirty, false)
    assert.equal(store.statusCode, 'synced')
    assert.equal(storage.getItem('cloud-draft:a:family'), null)
    assert.equal(storage.getItem('cloud-draft-corrupt:a:family'), '{json-truncado')

    const events = []
    store.subscribe((status, refresh, code) => events.push({ status, refresh, code }))
    store.setItem('planner-cards', '["Visa"]')
    assert.equal(store.statusCode, 'pending')
    assert.deepEqual(events.at(-1), { status: 'Pendiente', refresh: false, code: 'pending' })

    await store.sync({ read: async () => { throw new Error('offline') } })
    assert.equal(store.statusCode, 'error')
    assert.equal(events.at(-1).code, 'error')
    assert.match(events.at(-1).status, /Sin sincronizar/)

    await store.sync(api)
    assert.equal(store.statusCode, 'synced')
    assert.equal(events.at(-1).code, 'synced')

    await store.sync({ read: async () => null })
    assert.equal(store.statusCode, 'no_access')
    assert.equal(events.at(-1).code, 'no_access')
})

test('googleOAuthOptions configura PKCE con selector de cuenta y redirectTo seguro', () => {
    assert.deepEqual(googleOAuthOptions('https://app.ejemplo.com'), {
        provider: 'google',
        options: {
            redirectTo: 'https://app.ejemplo.com',
            queryParams: { prompt: 'select_account' },
        },
    })
})

test('readOAuthCallbackError interpreta cancelación, errores OAuth y callbacks exitosos', () => {
    assert.equal(readOAuthCallbackError('?error=access_denied'), 'Se canceló el inicio de sesión con Google.')
    assert.match(readOAuthCallbackError('', '#error=server_error&error_description=boom'), /No se pudo completar el ingreso con Google/)
    assert.equal(readOAuthCallbackError('?code=pkce-code-123'), '')
    assert.equal(readOAuthCallbackError('', ''), '')
})

test('authProviderLabel y displayAccountName distinguen cuentas Google y correo', () => {
    const googleUser = {
        email: 'ana@gmail.com',
        app_metadata: { provider: 'google', providers: ['google'] },
        user_metadata: { full_name: 'Ana Gómez' },
    }
    const emailUser = {
        email: 'luis@ejemplo.com',
        app_metadata: { provider: 'email', providers: ['email'] },
        user_metadata: {},
    }
    assert.equal(authProviderLabel(googleUser), 'Google')
    assert.equal(displayAccountName(googleUser), 'Ana Gómez')
    assert.equal(authProviderLabel(emailUser), 'Correo')
    assert.equal(displayAccountName(emailUser), 'luis@ejemplo.com')
})

test('resolveDefaultSpace elige espacio guardado, personal existente o creación automática', () => {
    const spaces = [
        { id: 'fam-shared', owner_id: 'other', kind: 'family' },
        { id: 'pers-1', owner_id: 'u1', kind: 'personal' },
    ]
    assert.deepEqual(resolveDefaultSpace(spaces, 'u1', 'fam-shared'), { action: 'open', id: 'fam-shared' })
    assert.deepEqual(resolveDefaultSpace(spaces, 'u1', 'inexistente'), { action: 'open', id: 'pers-1' })
    assert.deepEqual(resolveDefaultSpace([{ id: 'fam-shared', owner_id: 'other', kind: 'family' }], 'u1', null), { action: 'create', kind: 'personal' })
    assert.deepEqual(resolveDefaultSpace([], 'u1', null), { action: 'create', kind: 'personal' })
})

test('hasLocalPlannerData detecta datos del planner e ignora borradores o claves ajenas', () => {
    const makeStorage = keys => ({
        get length() { return keys.length },
        key: i => keys[i],
    })
    assert.equal(hasLocalPlannerData(makeStorage([])), false)
    assert.equal(hasLocalPlannerData(makeStorage(['planner_theme', 'cloud-draft:u1:s1'])), false)
    assert.equal(hasLocalPlannerData(makeStorage(['planner_theme', 'planner-2026-12'])), true)
    assert.equal(hasLocalPlannerData(makeStorage(['planner-categories'])), true)
    assert.equal(hasLocalPlannerData(makeStorage(['planner-cards'])), true)
})

test('helpers de invitación familiar y nombre corto de autor', () => {
    const token = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    assert.equal(readInviteTokenFromUrl('?invite=' + token), token)
    assert.equal(readInviteTokenFromUrl('?invite=invalido'), '')
    assert.equal(buildInviteUrl('https://planner-presupuest-app.vercel.app', token), 'https://planner-presupuest-app.vercel.app/?invite=' + token)
    const map = new Map()
    const storage = { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) }
    savePendingInvite(storage, token)
    assert.equal(readPendingInvite(storage), token)
    clearPendingInvite(storage)
    assert.equal(readPendingInvite(storage), '')
    assert.equal(shortAuthorName({ user_metadata: { full_name: 'Ana Gómez' }, email: 'ana@gmail.com' }), 'Ana')
    assert.equal(shortAuthorName({ email: 'luis.perez@gmail.com' }), 'luis.perez')
})

test('friendlyUserName, userInitials y spaceDisplayLabel ocultan datos técnicos', () => {
    assert.equal(friendlyUserName({ user_metadata: { full_name: 'Katherine Gomez' }, email: 'k@gmail.com' }), 'Katherine Gomez')
    assert.equal(friendlyUserName({ email: 'ana.perez@gmail.com' }), 'Ana Perez')
    assert.equal(friendlyUserName({ email: 'klg220396@gmail.com' }), 'Klg220396')
    assert.equal(friendlyUserName({}), 'Mi cuenta')
    assert.equal(userInitials({ user_metadata: { full_name: 'Katherine Gomez' } }), 'KG')
    assert.equal(userInitials({ user_metadata: { full_name: 'Ana' } }), 'A')
    assert.equal(userInitials({}), 'MC')
    const spaces = [
        { id: 'p1', kind: 'personal', owner_id: 'u1' },
        { id: 'f1', kind: 'family', owner_id: 'u1' },
        { id: 'f2', kind: 'family', owner_id: 'u2' },
        { id: 'f3', kind: 'family', owner_id: 'u3' },
    ]
    assert.equal(spaceDisplayLabel(spaces[0], 'u1', spaces), 'Personal')
    assert.equal(spaceDisplayLabel(spaces[1], 'u1', spaces), 'Espacio familiar')
    assert.equal(spaceDisplayLabel(spaces[2], 'u1', spaces.slice(0, 3)), 'Familia compartida')
    assert.equal(spaceDisplayLabel(spaces[2], 'u1', spaces), 'Familia compartida 1')
    assert.equal(spaceDisplayLabel(spaces[3], 'u1', spaces), 'Familia compartida 2')
})

test('helpers de correo de vencimientos escapan HTML, agrupan por usuario y arman resumen', () => {
    assert.equal(escapeHtml('<script>"a" & \'b\'</script>'), '&lt;script&gt;&quot;a&quot; &amp; &#39;b&#39;&lt;/script&gt;')
    const grouped = groupNotificationsByUser([
        { user_id: 'u1', email: 'ana@gmail.com', display_name: 'Ana', service: 'Luz', amount: 15000, due_date: '2026-12-20', space_kind: 'personal' },
        { user_id: 'u1', email: 'ana@gmail.com', display_name: 'Ana', service: '<Agua>', amount: 8000, due_date: '2026-12-21', space_kind: 'family', card: 'Visa', sequence: '2/3' },
        { user_id: 'u2', email: 'luis@gmail.com', display_name: 'Luis', service: 'Gas', amount: 9000, due_date: '2026-12-20', space_kind: 'personal' },
    ])
    assert.equal(grouped.length, 2)
    assert.equal(grouped[0].items.length, 2)
    const email = buildDueReminderEmail({
        displayName: 'Ana',
        items: grouped[0].items,
        appUrl: 'https://planner-presupuest-app.vercel.app',
    })
    assert.equal(email.subject, 'PresupuestApp: tenés 2 vencimientos próximos')
    assert.match(email.text, /Luz/)
    assert.match(email.text, /20\/12\/2026/)
    assert.match(email.text, /23\.000/)
    assert.equal(email.html.includes('<Agua>'), false)
    assert.equal(email.html.includes('&lt;Agua&gt;'), true)
    const testEmail = buildTestReminderEmail({ displayName: 'Ana', appUrl: 'https://planner-presupuest-app.vercel.app' })
    assert.match(testEmail.subject, /prueba/)
    assert.match(testEmail.html, /PresupuestApp/)
    const longService = 'Luz\r\nBcc:evil@example.com ' + 'X'.repeat(80)
    const singleEmail = buildDueReminderEmail({
        displayName: 'Ana',
        items: [{ user_id: 'u1', email: 'ana@gmail.com', service: longService, amount: 5000, due_date: '2026-12-20', space_kind: 'personal' }],
        appUrl: 'https://planner-presupuest-app.vercel.app',
    })
    assert.equal(/[\r\n]/.test(singleEmail.subject), false)
    const subjectService = singleEmail.subject.match(/\((.*)\)$/)?.[1] || ''
    assert.ok(subjectService.length <= 60)
})

test('spaceStore auto-fusiona cambios en claves disjuntas y marca conflicto en la misma clave', async () => {
    const { storage, api, remote } = fixture()
    const a = spaceStore(storage, 'a', remote)
    const b = spaceStore(storage, 'b', remote)

    const snapNovA = readMonth(a, '2026-11')
    saveMonth(a, snapNovA, { ...snapNovA.data, income: 1000 })
    const snapDecB = readMonth(b, '2026-12')
    saveMonth(b, snapDecB, { ...snapDecB.data, income: 2000 })

    await a.sync(api)
    assert.equal(remote.revision, 1)

    let refreshed = false
    b.subscribe((status, refresh, code) => {
        if (code === 'synced' && refresh) refreshed = true
    })
    await b.sync(api)
    assert.equal(b.dirty, false)
    assert.equal(b.statusCode, 'synced')
    assert.equal(refreshed, true)
    assert.equal(remote.revision, 2)
    assert.equal(readMonth(b, '2026-11').data.income, 1000)
    assert.equal(readMonth(b, '2026-12').data.income, 2000)

    // Borrado disjunto: A borra planner-2026-11 mientras B actualiza tarjetas
    await a.sync(api)
    a.removeItem('planner-2026-11')
    b.setItem('planner-cards', '["Visa"]')
    await a.sync(api)
    await b.sync(api)
    assert.equal(b.dirty, false)
    assert.equal(remote.payload.entries['planner-2026-11'], undefined)
    assert.deepEqual(remote.payload.entries['planner-cards'], ['Visa'])

    // replace() establece base = null y siempre pide resolución explícita ante cambios remotos
    await a.sync(api)
    a.setItem('planner-cards', '["Master"]')
    b.replace({ version: 1, entries: { 'planner-cards': ['Amex'] } })
    await a.sync(api)
    await b.sync(api)
    assert.equal(b.statusCode, 'conflict')
    assert.equal(b.dirty, true)
})

import {
    describeDueWindow,
    formatDueNotificationBody,
    isScheduledDay,
    loadReminderPrefs,
    shouldTriggerDueReminder,
    shouldTriggerExpenseReminder,
} from './src/utils/reminders.js'
import {
    INSTALL_DISMISS_DAYS,
    INSTALL_DISMISS_KEY,
    detectInstallPlatform,
    dismissInstallPrompt,
    isInstallPromptDismissed,
    isStandaloneApp,
    shouldShowInstallPopup,
} from './src/utils/pwa.js'

test('upcoming respeta la ventana configurable de días (0, 1, 5 y 7)', () => {
    const db = {
        getItem: key => JSON.stringify({
            maturities: [
                { date: key.slice(8) + '-01', status: 'pending', service: 'Día 1' },
                { date: key.slice(8) + '-05', status: 'pending', service: 'Día 5' },
                { date: key.slice(8) + '-07', status: 'pending', service: 'Día 7' },
                { date: key.slice(8) + '-09', status: 'pending', service: 'Día 9' },
            ],
        }),
    }
    const now = new Date(2026, 11, 31)
    assert.deepEqual(upcoming(db, now, 0).map(m => m.date), [])
    assert.deepEqual(upcoming(db, now, 1).map(m => m.date), ['2027-01-01'])
    assert.deepEqual(upcoming(db, now, 5).map(m => m.date), ['2027-01-01', '2027-01-05'])
    assert.deepEqual(upcoming(db, now, 7).map(m => m.date), ['2027-01-01', '2027-01-05', '2027-01-07'])
})

test('helpers de recordatorios migran preferencias, validan frecuencias y deduplican por día', () => {
    const legacy = new Map([['planner_alerts', 'on']])
    const storage = { getItem: k => legacy.get(k) ?? null, setItem: (k, v) => legacy.set(k, v) }
    const migrated = loadReminderPrefs(storage, new Date(2026, 11, 21))
    assert.equal(migrated.dueReminder.enabled, true)
    assert.equal(migrated.dueReminder.daysBefore, 3)

    const monday = new Date(2026, 11, 21, 20, 5) // lunes
    const saturday = new Date(2026, 11, 26, 20, 5) // sábado
    const wednesday = new Date(2026, 11, 23, 20, 5) // miércoles (+2 días)
    const tuesday = new Date(2026, 11, 22, 20, 5) // martes (+1 día)

    assert.equal(isScheduledDay({ frequency: 'daily' }, saturday), true)
    assert.equal(isScheduledDay({ frequency: 'weekdays' }, monday), true)
    assert.equal(isScheduledDay({ frequency: 'weekdays' }, saturday), false)
    assert.equal(isScheduledDay({ frequency: 'every_2_days', anchorDate: '2026-12-21' }, wednesday), true)
    assert.equal(isScheduledDay({ frequency: 'every_2_days', anchorDate: '2026-12-21' }, tuesday), false)
    assert.equal(isScheduledDay({ frequency: 'weekly', days: [1] }, monday), true)
    assert.equal(isScheduledDay({ frequency: 'weekly', days: [1] }, tuesday), false)
    assert.equal(isScheduledDay({ frequency: 'custom', days: [1, 3, 6] }, saturday), true)
    assert.equal(isScheduledDay({ frequency: 'custom', days: [1, 3, 6] }, tuesday), false)

    const prefs = {
        expenseReminder: { enabled: true, time: '20:00', frequency: 'weekdays', days: [1, 2, 3, 4, 5], anchorDate: '2026-12-21' },
        dueReminder: { enabled: true, daysBefore: 5, time: '09:00' },
    }
    assert.equal(shouldTriggerExpenseReminder(prefs, new Date(2026, 11, 21, 19, 59), ''), false)
    assert.equal(shouldTriggerExpenseReminder(prefs, monday, ''), true)
    assert.equal(shouldTriggerExpenseReminder(prefs, monday, '2026-12-21'), false)
    assert.equal(shouldTriggerExpenseReminder(prefs, saturday, ''), false)

    assert.equal(shouldTriggerDueReminder(prefs, [{ service: 'Luz' }], new Date(2026, 11, 21, 8, 59), ''), false)
    assert.equal(shouldTriggerDueReminder(prefs, [{ service: 'Luz' }], new Date(2026, 11, 21, 9, 0), ''), true)
    assert.equal(shouldTriggerDueReminder(prefs, [], new Date(2026, 11, 21, 9, 0), ''), false)
    assert.equal(shouldTriggerDueReminder(prefs, [{ service: 'Luz' }], new Date(2026, 11, 21, 9, 0), '2026-12-21'), false)

    assert.equal(describeDueWindow(0), 'Solo hoy.')
    assert.equal(describeDueWindow(1), 'Hoy y mañana.')
    assert.equal(describeDueWindow(7), 'Hoy y los próximos 7 días.')
    assert.equal(formatDueNotificationBody([{ service: 'Alquiler' }]), 'Próximo vencimiento: Alquiler.')
    assert.equal(formatDueNotificationBody([{ service: 'Luz' }, { service: 'Gas' }]), 'Tenés 2 vencimientos pendientes próximos.')
})

test('helpers de instalación PWA detectan modo standalone, plataforma y cooldown de descarte', () => {
    assert.equal(isStandaloneApp({ matchMedia: q => ({ matches: q.includes('standalone') }), navigator: {}, document: { referrer: '' } }), true)
    assert.equal(isStandaloneApp({ matchMedia: () => ({ matches: false }), navigator: { standalone: true }, document: { referrer: '' } }), true)
    assert.equal(isStandaloneApp({ matchMedia: () => ({ matches: false }), navigator: {}, document: { referrer: 'android-app://com.example' } }), true)
    assert.equal(isStandaloneApp({ matchMedia: () => ({ matches: false }), navigator: {}, document: { referrer: '' } }), false)

    assert.equal(detectInstallPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)', 5), 'ios')
    assert.equal(detectInstallPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 5), 'ios')
    assert.equal(detectInstallPlatform('Mozilla/5.0 (Linux; Android 14)', 5), 'android')
    assert.equal(detectInstallPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0), 'desktop')

    const map = new Map()
    const storage = { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) }
    const t0 = 1_700_000_000_000
    assert.equal(isInstallPromptDismissed(storage, t0), false)
    dismissInstallPrompt(storage, { now: t0 })
    assert.equal(isInstallPromptDismissed(storage, t0 + 1000), true)
    assert.equal(isInstallPromptDismissed(storage, t0 + INSTALL_DISMISS_DAYS * 86_400_000 + 1000), false)
    map.set(INSTALL_DISMISS_KEY, 'forever')
    assert.equal(isInstallPromptDismissed(storage, t0 + 365 * 86_400_000), true)

    assert.equal(shouldShowInstallPopup({ isInstalled: true, canPrompt: true, platform: 'android', dismissed: false }), false)
    assert.equal(shouldShowInstallPopup({ isInstalled: false, canPrompt: true, platform: 'desktop', dismissed: false }), true)
    assert.equal(shouldShowInstallPopup({ isInstalled: false, canPrompt: false, platform: 'ios', dismissed: false }), true)
    assert.equal(shouldShowInstallPopup({ isInstalled: false, canPrompt: false, platform: 'desktop', dismissed: false }), false)
    assert.equal(shouldShowInstallPopup({ isInstalled: false, canPrompt: true, platform: 'android', dismissed: true }), false)
})
