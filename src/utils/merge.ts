import type {
    Category,
    MonthData,
    PlannerBackup,
    PlannerEntries,
    SyncConflictDetail,
} from '../types/planner.ts'

export type EntryValue = MonthData | Category[] | string[]
export type DraftBase = Record<string, EntryValue | null>
export type MergeEntriesResult =
    | { ok: true; payload: PlannerBackup }
    | { ok: false; conflicts: SyncConflictDetail[] }

const monthPattern = /^planner-\d{4}-(0[1-9]|1[0-2])$/

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function canonicalize(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(item => (item === undefined ? null : canonicalize(item)))
    }
    if (isRecord(value)) {
        const sorted: Record<string, unknown> = {}
        for (const key of Object.keys(value).sort()) {
            const prop = value[key]
            if (prop !== undefined) sorted[key] = canonicalize(prop)
        }
        return sorted
    }
    return value
}

export function canonicalJson(value: unknown): string {
    const serialized = JSON.stringify(canonicalize(value))
    return serialized === undefined ? 'undefined' : serialized
}

function indexById<T extends { id: string }>(items: readonly T[]): Map<string, T> | null {
    const map = new Map<string, T>()
    for (const item of items) {
        if (!item || typeof item.id !== 'string' || !item.id || map.has(item.id)) return null
        map.set(item.id, item)
    }
    return map
}

export function mergeEntityList<T extends { id: string }>(
    base: readonly T[],
    local: readonly T[],
    remote: readonly T[],
): T[] | null {
    const baseMap = indexById(base)
    const localMap = indexById(local)
    const remoteMap = indexById(remote)
    if (!baseMap || !localMap || !remoteMap) return null

    const localAdded: T[] = []
    for (const item of local) {
        if (!baseMap.has(item.id) && !remoteMap.has(item.id)) {
            localAdded.push(item)
        }
    }

    const resolvedRemote: T[] = []
    for (const remoteItem of remote) {
        const id = remoteItem.id
        const inBase = baseMap.has(id)
        const inLocal = localMap.has(id)
        const remoteJson = canonicalJson(remoteItem)

        if (!inBase) {
            if (!inLocal) {
                resolvedRemote.push(remoteItem)
                continue
            }
            const localItem = localMap.get(id) as T
            if (canonicalJson(localItem) !== remoteJson) return null
            resolvedRemote.push(remoteItem)
            continue
        }

        const baseJson = canonicalJson(baseMap.get(id))
        if (!inLocal) {
            if (remoteJson !== baseJson) return null
            continue
        }

        const localItem = localMap.get(id) as T
        const localJson = canonicalJson(localItem)
        if (localJson === remoteJson) {
            resolvedRemote.push(remoteItem)
        } else if (remoteJson === baseJson) {
            resolvedRemote.push(localItem)
        } else if (localJson === baseJson) {
            resolvedRemote.push(remoteItem)
        } else {
            return null
        }
    }

    // Verify edits vs deletes for items present in base and local, but removed remotely.
    for (const [id, localItem] of localMap) {
        if (baseMap.has(id) && !remoteMap.has(id)) {
            if (canonicalJson(localItem) !== canonicalJson(baseMap.get(id))) return null
        }
    }

    return [...localAdded, ...resolvedRemote]
}

export function mergeBudgetRecord(
    base: Record<string, number>,
    local: Record<string, number>,
    remote: Record<string, number>,
): Record<string, number> | null {
    const keys = new Set<string>([
        ...Object.keys(remote),
        ...Object.keys(local),
        ...Object.keys(base),
    ])
    const merged: Record<string, number> = {}
    for (const key of keys) {
        const b = Object.hasOwn(base, key) ? base[key] : undefined
        const l = Object.hasOwn(local, key) ? local[key] : undefined
        const r = Object.hasOwn(remote, key) ? remote[key] : undefined
        let chosen: number | undefined
        if (l === r) chosen = r
        else if (l === b) chosen = r
        else if (r === b) chosen = l
        else return null
        if (chosen !== undefined) merged[key] = chosen
    }
    return merged
}

export function mergeMonthData(
    monthKey: string,
    baseVal: MonthData | null,
    localVal: MonthData | null,
    remoteVal: MonthData | null,
): { ok: true; data: MonthData } | { ok: false; reason: string } {
    if (localVal === null || remoteVal === null) {
        return {
            ok: false,
            reason: 'El mes fue eliminado en un dispositivo y modificado en otro.',
        }
    }

    const base: MonthData = baseVal === null
        ? {
            monthKey,
            income: 0,
            budgets: {},
            expenses: [],
            maturities: [],
            incomes: [],
            goals: [],
        }
        : baseVal

    const baseIncome = base.income
    const localIncome = localVal.income
    const remoteIncome = remoteVal.income
    let income: number
    if (localIncome === remoteIncome) income = remoteIncome
    else if (localIncome === baseIncome) income = remoteIncome
    else if (remoteIncome === baseIncome) income = localIncome
    else {
        return {
            ok: false,
            reason: 'Se modificó el ingreso base en ambos dispositivos.',
        }
    }

    const budgets = mergeBudgetRecord(
        base.budgets ?? {},
        localVal.budgets ?? {},
        remoteVal.budgets ?? {},
    )
    if (budgets === null) {
        return {
            ok: false,
            reason: 'Se modificaron los mismos presupuestos en ambos dispositivos.',
        }
    }

    const incomes = mergeEntityList(
        Array.isArray(base.incomes) ? base.incomes : [],
        Array.isArray(localVal.incomes) ? localVal.incomes : [],
        Array.isArray(remoteVal.incomes) ? remoteVal.incomes : [],
    )
    if (incomes === null) {
        return {
            ok: false,
            reason: 'Conflicto al combinar los ingresos adicionales.',
        }
    }

    const goals = mergeEntityList(
        Array.isArray(base.goals) ? base.goals : [],
        Array.isArray(localVal.goals) ? localVal.goals : [],
        Array.isArray(remoteVal.goals) ? remoteVal.goals : [],
    )
    if (goals === null) {
        return {
            ok: false,
            reason: 'Conflicto al combinar las metas del mes.',
        }
    }

    const expenses = mergeEntityList(
        Array.isArray(base.expenses) ? base.expenses : [],
        Array.isArray(localVal.expenses) ? localVal.expenses : [],
        Array.isArray(remoteVal.expenses) ? remoteVal.expenses : [],
    )
    if (expenses === null) {
        return {
            ok: false,
            reason: 'Conflicto al combinar los gastos del mes.',
        }
    }

    const maturities = mergeEntityList(
        Array.isArray(base.maturities) ? base.maturities : [],
        Array.isArray(localVal.maturities) ? localVal.maturities : [],
        Array.isArray(remoteVal.maturities) ? remoteVal.maturities : [],
    )
    if (maturities === null) {
        return {
            ok: false,
            reason: 'Conflicto al combinar los vencimientos del mes.',
        }
    }

    return {
        ok: true,
        data: {
            monthKey,
            income,
            budgets,
            expenses,
            maturities,
            incomes,
            goals,
        },
    }
}

export function mergeCategories(
    baseVal: unknown,
    localVal: unknown,
    remoteVal: unknown,
): { ok: true; data: Category[] } | { ok: false; reason: string } {
    if (!Array.isArray(baseVal) || !Array.isArray(localVal) || !Array.isArray(remoteVal)) {
        return {
            ok: false,
            reason: 'Las categorías se modificaron sin una base común.',
        }
    }

    const merged = mergeEntityList<Category>(
        baseVal as readonly Category[],
        localVal as readonly Category[],
        remoteVal as readonly Category[],
    )
    if (merged === null) {
        return {
            ok: false,
            reason: 'Se editaron o eliminaron las mismas categorías en ambos dispositivos.',
        }
    }
    if (!merged.length) {
        return {
            ok: false,
            reason: 'No pueden quedar cero categorías.',
        }
    }

    const seen = new Set<string>()
    for (const category of merged) {
        const normalized = typeof category.name === 'string' ? category.name.trim().toLowerCase() : ''
        if (!normalized || seen.has(normalized)) {
            return {
                ok: false,
                reason: 'Se crearon categorías con el mismo nombre en ambos dispositivos.',
            }
        }
        seen.add(normalized)
    }

    return { ok: true, data: merged }
}

function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every(item => typeof item === 'string')
}

export function mergeCards(
    baseVal: unknown,
    localVal: unknown,
    remoteVal: unknown,
): { ok: true; data: string[] } | { ok: false; reason: string } {
    if (baseVal === null) {
        return {
            ok: false,
            reason: 'Las tarjetas se crearon simultáneamente en dos dispositivos.',
        }
    }
    if (!isStringArray(baseVal) || !isStringArray(localVal) || !isStringArray(remoteVal)) {
        return {
            ok: false,
            reason: 'Las tarjetas se modificaron sin una base común.',
        }
    }

    const baseSet = new Set(baseVal)
    const localSet = new Set(localVal)
    const remoteSet = new Set(remoteVal)

    const merged: string[] = []
    const addedToMerged = new Set<string>()
    const addOnce = (card: string): void => {
        if (!addedToMerged.has(card)) {
            addedToMerged.add(card)
            merged.push(card)
        }
    }

    for (const card of remoteVal) {
        if (localSet.has(card) || !baseSet.has(card)) addOnce(card)
    }
    for (const card of localVal) {
        if (!remoteSet.has(card) && !baseSet.has(card)) addOnce(card)
    }

    const baseLowerCounts = new Map<string, number>()
    for (const card of baseVal) {
        const key = card.trim().toLowerCase()
        baseLowerCounts.set(key, (baseLowerCounts.get(key) ?? 0) + 1)
    }

    const mergedLowerCounts = new Map<string, number>()
    for (const card of merged) {
        const key = card.trim().toLowerCase()
        const nextCount = (mergedLowerCounts.get(key) ?? 0) + 1
        mergedLowerCounts.set(key, nextCount)
        if (nextCount > 1 && nextCount > (baseLowerCounts.get(key) ?? 0)) {
            return {
                ok: false,
                reason: 'Se agregaron tarjetas con el mismo nombre en ambos dispositivos.',
            }
        }
    }

    return { ok: true, data: merged }
}

function entryLabel(key: string): string {
    if (key === 'planner-categories') return 'Categorías'
    if (key === 'planner-cards') return 'Tarjetas'
    if (monthPattern.test(key)) return key.slice(8)
    return key
}

export function mergeEntriesDetailed(
    base: DraftBase | null | undefined,
    localEntries: PlannerEntries,
    remoteEntries: PlannerEntries,
): MergeEntriesResult {
    if (!base || typeof base !== 'object' || Array.isArray(base)) {
        return {
            ok: false,
            conflicts: [{
                key: '*',
                label: 'Espacio completo',
                reason: 'Se realizó un reemplazo completo frente a cambios remotos.',
            }],
        }
    }

    const touched = Object.entries(base)
    if (!touched.length) {
        return {
            ok: false,
            conflicts: [{
                key: '*',
                label: 'Espacio completo',
                reason: 'No hay base común para combinar los cambios.',
            }],
        }
    }

    const merged: PlannerEntries = { ...remoteEntries }
    const conflicts: SyncConflictDetail[] = []

    for (const [k, baseVal] of touched) {
        const remoteVal = Object.hasOwn(remoteEntries, k) ? remoteEntries[k] : null
        const localVal = Object.hasOwn(localEntries, k) ? localEntries[k] : null
        const remoteJson = canonicalJson(remoteVal)
        const localJson = canonicalJson(localVal)
        if (remoteJson === localJson) continue
        if (remoteJson === canonicalJson(baseVal)) {
            if (localVal === null) delete merged[k]
            else merged[k] = localVal
            continue
        }

        const label = entryLabel(k)
        if (monthPattern.test(k)) {
            const validShapes =
                (baseVal === null || isRecord(baseVal))
                && (localVal === null || isRecord(localVal))
                && (remoteVal === null || isRecord(remoteVal))
            if (!validShapes) {
                conflicts.push({ key: k, label, reason: 'Formato de mes incompatible para combinar.' })
                continue
            }
            const res = mergeMonthData(
                k.slice(8),
                baseVal as MonthData | null,
                localVal as MonthData | null,
                remoteVal as MonthData | null,
            )
            if (res.ok) merged[k] = res.data
            else conflicts.push({ key: k, label, reason: res.reason })
        } else if (k === 'planner-categories') {
            const res = mergeCategories(baseVal, localVal, remoteVal)
            if (res.ok) merged[k] = res.data
            else conflicts.push({ key: k, label, reason: res.reason })
        } else if (k === 'planner-cards') {
            const res = mergeCards(baseVal, localVal, remoteVal)
            if (res.ok) merged[k] = res.data
            else conflicts.push({ key: k, label, reason: res.reason })
        } else {
            conflicts.push({
                key: k,
                label,
                reason: 'No se pudo combinar automáticamente esta clave.',
            })
        }
    }

    if (conflicts.length > 0) return { ok: false, conflicts }
    return { ok: true, payload: { version: 1, entries: merged } }
}
