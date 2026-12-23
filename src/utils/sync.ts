import { restore } from './planner.ts'
import { canonicalJson, mergeEntriesDetailed, type DraftBase, type EntryValue } from './merge.ts'
import type {
    Maturity,
    MonthData,
    PlannerBackup,
    PlannerEntries,
    SpaceStorageAdapter,
    SpaceSyncApi,
    StorageAdapter,
    SyncConflictDetail,
    SyncListener,
    SyncStatusCode,
} from '../types/planner.ts'
import type { SpaceRecord } from '../types/cloud.ts'

export const MAX_PAYLOAD_BYTES = 4_000_000
export const MAX_ENTRY_BYTES = 500_000

const textEncoder = new TextEncoder()

function checkEntrySizes(entries: PlannerEntries): boolean {
    for (const val of Object.values(entries)) {
        if (textEncoder.encode(JSON.stringify(val)).length > MAX_ENTRY_BYTES) return false
    }
    return true
}

function isMissingRpcError(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false
    const code = 'code' in err ? err.code : undefined
    return code === 'PGRST202' || code === '42883'
}

interface StoredDraft {
    revision: number
    payload: PlannerBackup
    base?: DraftBase | null
}

export type SpaceInitial = Pick<SpaceRecord, 'id' | 'revision' | 'payload'>

const noopStorage: StorageAdapter = {
    length: 0,
    key: () => null,
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
}

export function validateCopy(copy: unknown): asserts copy is PlannerBackup {
    if (
        copy !== null
        && typeof copy === 'object'
        && 'version' in copy
        && copy.version === 1
        && 'entries' in copy
        && copy.entries !== null
        && typeof copy.entries === 'object'
        && Object.getPrototypeOf(copy.entries) === Object.prototype
        && !Object.keys(copy.entries).length
    ) return
    restore(noopStorage, copy)
}

export function tryMergeEntries(
    base: DraftBase | null | undefined,
    localEntries: PlannerEntries,
    remoteEntries: PlannerEntries,
): PlannerBackup | null {
    const result = mergeEntriesDetailed(base, localEntries, remoteEntries)
    return result.ok ? result.payload : null
}

// A separate store for each account and space. Only unconfirmed changes stay on disk.
export function spaceStore(
    storage: StorageAdapter,
    userId: string,
    initial: SpaceInitial,
): SpaceStorageAdapter {
    const key = 'cloud-draft:' + userId + ':' + initial.id
    const corruptKey = 'cloud-draft-corrupt:' + userId + ':' + initial.id
    let raw = storage.getItem(key)
    let draft: StoredDraft | null = null
    let recoveredCorruptDraft = false
    if (raw !== null) {
        try {
            const parsed: unknown = JSON.parse(raw)
            if (
                !parsed
                || typeof parsed !== 'object'
                || Array.isArray(parsed)
                || !('revision' in parsed)
                || !Number.isInteger(parsed.revision)
            ) {
                throw new Error('Borrador inválido')
            }
            const candidate = parsed as { revision: number; payload?: unknown; base?: unknown }
            validateCopy(candidate.payload)
            draft = {
                revision: candidate.revision,
                payload: candidate.payload,
                base: candidate.base && typeof candidate.base === 'object' && !Array.isArray(candidate.base)
                    ? (candidate.base as DraftBase)
                    : null,
            }
        } catch {
            try { storage.setItem(corruptKey, raw) } catch { /* Respaldo opcional */ }
            try { storage.removeItem(key) } catch { /* Limpieza best-effort */ }
            raw = null
            recoveredCorruptDraft = true
        }
    }
    let payload: PlannerBackup = draft?.payload ?? initial.payload
    let revision: number = draft?.revision ?? initial.revision
    let base: DraftBase | null = draft
        ? (draft.base && typeof draft.base === 'object' && !Array.isArray(draft.base) ? draft.base : null)
        : {}
    validateCopy(payload)
    let busy = false
    let closed = false
    let statusCode: SyncStatusCode = raw ? 'pending' : 'synced'
    let conflicts: SyncConflictDetail[] = []
    const listeners = new Set<SyncListener>()
    function changed(status: string, refresh = false, code: SyncStatusCode = statusCode): void {
        statusCode = code
        for (const listener of listeners) listener(status, refresh, code)
    }
    function recordBase(k: string): void {
        if (base !== null && !Object.hasOwn(base, k)) {
            base = {
                ...base,
                [k]: Object.hasOwn(payload.entries, k) ? payload.entries[k] : null,
            }
        }
    }
    function persist(next: PlannerBackup, rev: number, nextBase: DraftBase | null = base): void {
        if (closed || storage.getItem(key) !== raw) throw new Error('Otra pestaña modificó el borrador')
        const value = JSON.stringify({ revision: rev, payload: next, base: nextBase })
        storage.setItem(key, value)
        raw = value
        revision = rev
        payload = next
        base = nextBase
        conflicts = []
        changed('Pendiente', false, 'pending')
    }
    function accept(remote: { revision: number; payload?: PlannerBackup }): void {
        if (closed || storage.getItem(key) !== raw) throw new Error('Borrador desactualizado')
        validateCopy(remote.payload)
        storage.removeItem(key)
        raw = null
        payload = remote.payload
        revision = remote.revision
        base = {}
        conflicts = []
        changed('Sincronizado', true, 'synced')
    }
    const db: SpaceStorageAdapter = {
        get length() { return Object.keys(payload.entries).length },
        key: i => Object.keys(payload.entries)[i] ?? null,
        getItem: k => Object.hasOwn(payload.entries, k) ? JSON.stringify(payload.entries[k]) : null,
        setItem(k, v) {
            recordBase(k)
            persist({ version: 1, entries: { ...payload.entries, [k]: JSON.parse(v) as EntryValue } }, revision, base)
        },
        removeItem(k) {
            recordBase(k)
            const entries: PlannerEntries = { ...payload.entries }
            delete entries[k]
            persist({ version: 1, entries }, revision, base)
        },
        get dirty() { return raw !== null },
        get revision() { return revision },
        get payload() { return payload },
        get statusCode() { return statusCode },
        get conflicts() { return conflicts },
        get recoveredCorruptDraft() { return recoveredCorruptDraft },
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
        replace(copy) {
            validateCopy(copy)
            persist(copy, revision, null)
            changed('Pendiente', true, 'pending')
        },
        async sync(api: SpaceSyncApi, resolve?: 'remote' | 'local') {
            if (busy || closed) return
            busy = true
            try {
                if (storage.getItem(key) !== raw) return changed('Otra pestaña modificó el espacio. Volvé a abrirlo.', false, 'error')
                let remote: { revision: number; payload?: PlannerBackup }
                if (api.readDelta) {
                    const delta = await api.readDelta(initial.id, base === null ? -1 : revision)
                    if (closed) return
                    if (!delta) {
                        closed = true
                        return changed('Sin acceso', false, 'no_access')
                    }
                    if (delta.unchanged) {
                        remote = { revision: delta.revision }
                    } else if (delta.full) {
                        remote = {
                            revision: delta.revision,
                            payload: { version: 1, entries: delta.entries },
                        }
                    } else {
                        const remoteEntries: PlannerEntries = {}
                        let missingKey = false
                        for (const k of delta.all_keys) {
                            if (Object.hasOwn(delta.entries, k)) {
                                remoteEntries[k] = delta.entries[k]
                                continue
                            }
                            const candidate = base && Object.hasOwn(base, k)
                                ? base[k]
                                : (Object.hasOwn(payload.entries, k) ? payload.entries[k] : null)
                            if (candidate === null) {
                                missingKey = true
                                break
                            }
                            remoteEntries[k] = candidate
                        }
                        if (missingKey) {
                            const fallback = await api.readDelta(initial.id, -1)
                            if (closed) return
                            if (!fallback) {
                                closed = true
                                return changed('Sin acceso', false, 'no_access')
                            }
                            if (fallback.unchanged || !fallback.full) {
                                throw new Error('No se pudo reconstruir el estado remoto completo')
                            }
                            remote = {
                                revision: fallback.revision,
                                payload: { version: 1, entries: fallback.entries },
                            }
                        } else {
                            remote = {
                                revision: delta.revision,
                                payload: { version: 1, entries: remoteEntries },
                            }
                        }
                    }
                } else {
                    const legacyRemote = await api.read(initial.id, revision)
                    if (closed) return
                    if (!legacyRemote) {
                        closed = true
                        return changed('Sin acceso', false, 'no_access')
                    }
                    remote = legacyRemote
                }
                let mergedFromRemote = false
                if (remote.revision !== revision) {
                    if (!raw || resolve === 'remote') return accept(remote)
                    if (resolve === 'local') {
                        persist(payload, remote.revision, base)
                    } else {
                        const remoteEntries = (remote.payload as PlannerBackup).entries
                        const result = mergeEntriesDetailed(base, payload.entries, remoteEntries)
                        if (!result.ok) {
                            conflicts = result.conflicts
                            return changed('Conflicto', false, 'conflict')
                        }
                        try {
                            validateCopy(result.payload)
                        } catch {
                            conflicts = [{
                                key: '*',
                                label: 'Integridad de datos',
                                reason: 'La combinación automática rompió un vínculo entre registros (por ejemplo una meta o un vencimiento).',
                            }]
                            return changed('Conflicto', false, 'conflict')
                        }
                        const nextBase: DraftBase = {}
                        for (const k of Object.keys(base ?? {})) {
                            nextBase[k] = Object.hasOwn(remoteEntries, k) ? remoteEntries[k] : null
                        }
                        persist(result.payload, remote.revision, nextBase)
                        mergedFromRemote = true
                    }
                }
                if (!raw) {
                    conflicts = []
                    return changed('Sincronizado', false, 'synced')
                }
                const sent = payload
                validateCopy(sent)
                const writeLegacy = async (): Promise<{ revision: number } | null | 'size_error'> => {
                    if (textEncoder.encode(JSON.stringify(sent)).length > MAX_PAYLOAD_BYTES) {
                        changed('Límite de 4 MB superado. Descargá una copia JSON y liberá meses antiguos.', false, 'error')
                        return 'size_error'
                    }
                    return api.update(initial.id, revision, { payload: sent })
                }
                let saved: { revision: number } | null
                if (base !== null && api.syncEntries) {
                    const upserts: PlannerEntries = {}
                    const deletes: string[] = []
                    for (const k of Object.keys(base)) {
                        if (Object.hasOwn(sent.entries, k)) {
                            const baseVal = base[k]
                            if (baseVal === null || canonicalJson(sent.entries[k]) !== canonicalJson(baseVal)) {
                                upserts[k] = sent.entries[k]
                            }
                        } else {
                            deletes.push(k)
                        }
                    }
                    if (!Object.keys(upserts).length && !deletes.length) {
                        if (storage.getItem(key) !== raw) return changed('Otra pestaña modificó el espacio. Volvé a abrirlo.', false, 'error')
                        storage.removeItem(key)
                        raw = null
                        base = {}
                        conflicts = []
                        return changed('Sincronizado', mergedFromRemote, 'synced')
                    }
                    if (!checkEntrySizes(upserts)) {
                        return changed('Una entrada mensual supera el límite de 500 KB. Descargá una copia JSON y revisá ese mes.', false, 'error')
                    }
                    try {
                        saved = await api.syncEntries(initial.id, revision, { upserts, deletes })
                    } catch (err) {
                        if (!isMissingRpcError(err)) throw err
                        const legacyResult = await writeLegacy()
                        if (legacyResult === 'size_error') return
                        saved = legacyResult
                    }
                } else if (base === null && api.replaceEntries) {
                    if (!checkEntrySizes(sent.entries)) {
                        return changed('Una entrada mensual supera el límite de 500 KB. Descargá una copia JSON y revisá ese mes.', false, 'error')
                    }
                    try {
                        saved = await api.replaceEntries(initial.id, revision, sent.entries)
                    } catch (err) {
                        if (!isMissingRpcError(err)) throw err
                        const legacyResult = await writeLegacy()
                        if (legacyResult === 'size_error') return
                        saved = legacyResult
                    }
                } else {
                    const legacyResult = await writeLegacy()
                    if (legacyResult === 'size_error') return
                    saved = legacyResult
                }
                if (closed) return
                if (!saved) {
                    conflicts = [{
                        key: '*',
                        label: 'Actualización simultánea',
                        reason: 'Otro dispositivo guardó una revisión nueva mientras se enviaban tus cambios.',
                    }]
                    return changed('Conflicto', false, 'conflict')
                }
                if (payload !== sent) return persist(payload, saved.revision, base)
                if (storage.getItem(key) !== raw) return changed('Otra pestaña modificó el espacio. Volvé a abrirlo.', false, 'error')
                revision = saved.revision
                storage.removeItem(key)
                raw = null
                base = {}
                conflicts = []
                changed('Sincronizado', mergedFromRemote, 'synced')
            } catch {
                changed(raw ? 'Sin sincronizar. Borrador guardado en este dispositivo.' : 'No se pudo actualizar la nube.', false, 'error')
            } finally {
                busy = false
            }
        },
    }
    return db
}

export function upcoming(
    db: Pick<StorageAdapter, 'getItem'>,
    now: Date = new Date(),
    daysAhead: number = 3,
): Maturity[] {
    const parsedDays = Number(daysAhead)
    const days = Number.isFinite(parsedDays) ? Math.min(31, Math.max(0, Math.trunc(parsedDays))) : 3
    const keys = new Set<string>()
    for (let i = 0; i <= days; i++) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)
        keys.add([d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'))
    }
    const bills: Maturity[] = []
    for (const month of new Set([...keys].map(date => date.slice(0, 7)))) {
        const rawMonth = db.getItem('planner-' + month)
        const value = rawMonth !== null ? (JSON.parse(rawMonth) as Partial<MonthData> | null) : null
        for (const m of value?.maturities || []) {
            if (m.status === 'pending' && keys.has(m.date)) bills.push(m)
        }
    }
    return bills.sort((a, b) => a.date.localeCompare(b.date))
}

export function clearAccountDrafts(
    storage: StorageAdapter | null | undefined,
    userId: string | null | undefined,
): number {
    if (!storage || !userId) return 0
    const prefix = 'cloud-draft:' + userId + ':'
    const corruptPrefix = 'cloud-draft-corrupt:' + userId + ':'
    const lastKey = 'planner_last_space:' + userId
    const keys: string[] = []
    for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i)
        if (key && (key.startsWith(prefix) || key.startsWith(corruptPrefix) || key === lastKey)) keys.push(key)
    }
    for (const key of keys) storage.removeItem(key)
    return keys.length
}
