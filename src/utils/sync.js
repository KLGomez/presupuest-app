import {restore} from './planner.js'

export const MAX_PAYLOAD_BYTES = 4_000_000

export function validateCopy(copy) {
    if (copy?.version === 1 && copy.entries && Object.getPrototypeOf(copy.entries) === Object.prototype &&
        !Object.keys(copy.entries).length) return
    restore({getItem:()=>null,setItem:()=>{}},copy)
}

export function tryMergeEntries(base, localEntries, remoteEntries) {
    if (!base || typeof base !== 'object' || Array.isArray(base)) return null
    const touched = Object.entries(base)
    if (!touched.length) return null
    const merged = { ...remoteEntries }
    for (const [k, baseVal] of touched) {
        const remoteVal = Object.hasOwn(remoteEntries, k) ? remoteEntries[k] : null
        const localVal = Object.hasOwn(localEntries, k) ? localEntries[k] : null
        const remoteJson = JSON.stringify(remoteVal)
        const localJson = JSON.stringify(localVal)
        if (remoteJson === localJson) continue
        if (remoteJson !== JSON.stringify(baseVal)) return null
        if (localVal === null) delete merged[k]
        else merged[k] = localVal
    }
    return { version: 1, entries: merged }
}

// A separate store for each account and space. Only unconfirmed changes stay on disk.
export function spaceStore(storage, userId, initial) {
    const key = 'cloud-draft:' + userId + ':' + initial.id
    const corruptKey = 'cloud-draft-corrupt:' + userId + ':' + initial.id
    let raw = storage.getItem(key)
    let draft = null
    let recoveredCorruptDraft = false
    if (raw !== null) {
        try {
            const parsed = JSON.parse(raw)
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Number.isInteger(parsed.revision)) {
                throw new Error('Borrador inválido')
            }
            validateCopy(parsed.payload)
            draft = parsed
        } catch {
            try { storage.setItem(corruptKey, raw) } catch { /* Respaldo opcional */ }
            try { storage.removeItem(key) } catch { /* Limpieza best-effort */ }
            raw = null
            recoveredCorruptDraft = true
        }
    }
    let payload = draft?.payload ?? initial.payload
    let revision = draft?.revision ?? initial.revision
    let base = draft ? (draft.base && typeof draft.base === 'object' && !Array.isArray(draft.base) ? draft.base : null) : {}
    validateCopy(payload)
    let busy = false
    let closed = false
    let statusCode = raw ? 'pending' : 'synced'
    const listeners = new Set()
    function changed(status, refresh = false, code = statusCode) {
        statusCode = code
        for (const listener of listeners) listener(status, refresh, code)
    }
    function recordBase(k) {
        if (base !== null && !Object.hasOwn(base, k)) {
            base = {
                ...base,
                [k]: Object.hasOwn(payload.entries, k) ? payload.entries[k] : null,
            }
        }
    }
    function persist(next, rev, nextBase = base) {
        if (closed || storage.getItem(key) !== raw) throw new Error('Otra pestaña modificó el borrador')
        const value = JSON.stringify({ revision: rev, payload: next, base: nextBase })
        storage.setItem(key, value)
        raw = value
        revision = rev
        payload = next
        base = nextBase
        changed('Pendiente', false, 'pending')
    }
    function accept(remote) {
        if (closed || storage.getItem(key) !== raw) throw new Error('Borrador desactualizado')
        validateCopy(remote.payload)
        storage.removeItem(key)
        raw = null
        payload = remote.payload
        revision = remote.revision
        base = {}
        changed('Sincronizado', true, 'synced')
    }
    const db = {
        get length(){return Object.keys(payload.entries).length},
        key:i=>Object.keys(payload.entries)[i],
        getItem:k=>Object.hasOwn(payload.entries,k) ? JSON.stringify(payload.entries[k]) : null,
        setItem(k,v){
            recordBase(k)
            persist({version:1,entries:{...payload.entries,[k]:JSON.parse(v)}},revision,base)
        },
        removeItem(k){
            recordBase(k)
            const entries = {...payload.entries}
            delete entries[k]
            persist({version:1,entries},revision,base)
        },
        get dirty(){return raw !== null},
        get revision(){return revision},
        get payload(){return payload},
        get statusCode(){return statusCode},
        get recoveredCorruptDraft(){return recoveredCorruptDraft},
        subscribe(fn){listeners.add(fn); return ()=>listeners.delete(fn)},
        replace(copy){
            validateCopy(copy)
            persist(copy,revision,null)
            changed('Pendiente', true, 'pending')
        },
        async sync(api,resolve) {
            if (busy || closed) return
            busy = true
            try {
                if (storage.getItem(key) !== raw) return changed('Otra pestaña modificó el espacio. Volvé a abrirlo.', false, 'error')
                const remote = await api.read(initial.id,revision)
                if (closed) return
                if (!remote) {
                    closed = true
                    return changed('Sin acceso', false, 'no_access')
                }
                let mergedFromRemote = false
                if (remote.revision !== revision) {
                    if (!raw || resolve === 'remote') return accept(remote)
                    if (resolve === 'local') {
                        persist(payload, remote.revision, base)
                    } else {
                        const merged = tryMergeEntries(base, payload.entries, remote.payload.entries)
                        let validMerge = false
                        if (merged) {
                            try {
                                validateCopy(merged)
                                validMerge = true
                            } catch {
                                validMerge = false
                            }
                        }
                        if (!validMerge) return changed('Conflicto', false, 'conflict')
                        const nextBase = {}
                        for (const k of Object.keys(base)) {
                            nextBase[k] = Object.hasOwn(remote.payload.entries, k) ? remote.payload.entries[k] : null
                        }
                        persist(merged, remote.revision, nextBase)
                        mergedFromRemote = true
                    }
                }
                if (!raw) return changed('Sincronizado', false, 'synced')
                const sent = payload
                validateCopy(sent)
                if (new TextEncoder().encode(JSON.stringify(sent)).length > MAX_PAYLOAD_BYTES) {
                    return changed('Límite de 4 MB superado. Descargá una copia JSON y liberá meses antiguos.', false, 'error')
                }
                const saved = await api.update(initial.id,revision,{payload:sent})
                if (closed) return
                if (!saved) return changed('Conflicto', false, 'conflict')
                if (payload !== sent) return persist(payload, saved.revision, base)
                if (storage.getItem(key) !== raw) return changed('Otra pestaña modificó el espacio. Volvé a abrirlo.', false, 'error')
                revision = saved.revision
                storage.removeItem(key)
                raw = null
                base = {}
                changed('Sincronizado', mergedFromRemote, 'synced')
            } catch {
                changed(raw ? 'Sin sincronizar. Borrador guardado en este dispositivo.' : 'No se pudo actualizar la nube.', false, 'error')
            } finally {
                busy = false
            }
        }
    }
    return db
}

export function upcoming(db, now = new Date(), daysAhead = 3) {
    const parsedDays = Number(daysAhead)
    const days = Number.isFinite(parsedDays) ? Math.min(31, Math.max(0, Math.trunc(parsedDays))) : 3
    const keys = new Set()
    for (let i = 0; i <= days; i++) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)
        keys.add([d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'))
    }
    const bills = []
    for (const month of new Set([...keys].map(date => date.slice(0, 7)))) {
        const value = JSON.parse(db.getItem('planner-' + month))
        for (const m of value?.maturities || []) {
            if (m.status === 'pending' && keys.has(m.date)) bills.push(m)
        }
    }
    return bills.sort((a, b) => a.date.localeCompare(b.date))
}

export function clearAccountDrafts(storage, userId) {
    if (!storage || !userId) return 0
    const prefix = 'cloud-draft:' + userId + ':'
    const corruptPrefix = 'cloud-draft-corrupt:' + userId + ':'
    const lastKey = 'planner_last_space:' + userId
    const keys = []
    for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i)
        if (key && (key.startsWith(prefix) || key.startsWith(corruptPrefix) || key === lastKey)) keys.push(key)
    }
    for (const key of keys) storage.removeItem(key)
    return keys.length
}
