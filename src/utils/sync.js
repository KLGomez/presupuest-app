import {restore} from './planner.js'

export const MAX_PAYLOAD_BYTES = 4_000_000

export function validateCopy(copy) {
    if (copy?.version === 1 && copy.entries && Object.getPrototypeOf(copy.entries) === Object.prototype &&
        !Object.keys(copy.entries).length) return
    restore({getItem:()=>null,setItem:()=>{}},copy)
}

// A separate store for each account and space. Only unconfirmed changes stay on disk.
export function spaceStore(storage, userId, initial) {
    const key = 'cloud-draft:' + userId + ':' + initial.id
    let raw = storage.getItem(key)
    const draft = raw && JSON.parse(raw)
    let payload = draft?.payload ?? initial.payload
    let revision = draft?.revision ?? initial.revision
    validateCopy(payload)
    let busy = false
    let closed = false
    const listeners = new Set()
    function changed(status,refresh=false) {
        for (const listener of listeners) listener(status,refresh)
    }
    function persist(next,base) {
        if (closed || storage.getItem(key) !== raw) throw new Error('Otra pestaña modificó el borrador')
        const value = JSON.stringify({revision:base,payload:next})
        storage.setItem(key,value)
        raw = value
        revision = base
        payload = next
        changed('Pendiente')
    }
    function accept(remote) {
        if (closed || storage.getItem(key) !== raw) throw new Error('Borrador desactualizado')
        validateCopy(remote.payload)
        storage.removeItem(key)
        raw = null
        payload = remote.payload
        revision = remote.revision
        changed('Sincronizado',true)
    }
    const db = {
        get length(){return Object.keys(payload.entries).length},
        key:i=>Object.keys(payload.entries)[i],
        getItem:k=>Object.hasOwn(payload.entries,k) ? JSON.stringify(payload.entries[k]) : null,
        setItem(k,v){persist({version:1,entries:{...payload.entries,[k]:JSON.parse(v)}},revision)},
        removeItem(k){
            const entries = {...payload.entries}
            delete entries[k]
            persist({version:1,entries},revision)
        },
        get dirty(){return raw !== null},
        get revision(){return revision},
        get payload(){return payload},
        subscribe(fn){listeners.add(fn); return ()=>listeners.delete(fn)},
        replace(copy){
            validateCopy(copy)
            persist(copy,revision)
            changed('Pendiente',true)
        },
        async sync(api,resolve) {
            if (busy || closed) return
            busy = true
            try {
                if (storage.getItem(key) !== raw) return changed('Otra pestaña modificó el espacio. Volvé a abrirlo.')
                const remote = await api.read(initial.id,revision)
                if (closed) return
                if (!remote) {
                    closed = true
                    return changed('Sin acceso')
                }
                if (remote.revision !== revision) {
                    if (!raw || resolve === 'remote') return accept(remote)
                    if (resolve !== 'local') return changed('Conflicto')
                    persist(payload,remote.revision)
                }
                if (!raw) return changed('Sincronizado')
                const sent = payload
                validateCopy(sent)
                if (new TextEncoder().encode(JSON.stringify(sent)).length > MAX_PAYLOAD_BYTES) {
                    return changed('Límite de 4 MB superado. Descargá una copia JSON y liberá meses antiguos.')
                }
                const saved = await api.update(initial.id,revision,{payload:sent})
                if (closed) return
                if (!saved) return changed('Conflicto')
                if (payload !== sent) return persist(payload,saved.revision)
                if (storage.getItem(key) !== raw) return changed('Otra pestaña modificó el espacio. Volvé a abrirlo.')
                revision = saved.revision
                storage.removeItem(key)
                raw = null
                changed('Sincronizado')
            } catch {
                changed(raw ? 'Sin sincronizar. Borrador guardado en este dispositivo.' : 'No se pudo actualizar la nube.')
            } finally {
                busy = false
            }
        }
    }
    return db
}

export function upcoming(db, now = new Date()) {
    const keys = new Set()
    for (let i=0;i<=3;i++) {
        const d = new Date(now.getFullYear(),now.getMonth(),now.getDate()+i)
        keys.add([d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'))
    }
    const bills = []
    for (const month of new Set([...keys].map(date=>date.slice(0,7)))) {
        const value = JSON.parse(db.getItem('planner-'+month))
        for (const m of value?.maturities || []) {
            if (m.status === 'pending' && keys.has(m.date)) bills.push(m)
        }
    }
    return bills.sort((a,b)=>a.date.localeCompare(b.date))
}

export function clearAccountDrafts(storage, userId) {
    if (!storage || !userId) return 0
    const prefix = 'cloud-draft:' + userId + ':'
    const lastKey = 'planner_last_space:' + userId
    const keys = []
    for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i)
        if (key && (key.startsWith(prefix) || key === lastKey)) keys.push(key)
    }
    for (const key of keys) storage.removeItem(key)
    return keys.length
}
