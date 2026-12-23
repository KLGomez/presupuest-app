import { Check, Home, Plus, Users } from 'lucide-react'
import type { SpaceKind, SpaceSummary } from '../../../types/cloud.ts'
import { spaceDisplayLabel } from '../../../utils/auth.ts'

export interface SpaceSwitcherProps {
    spaces: SpaceSummary[]
    row: SpaceSummary | undefined
    uid: string
    ownsPersonal: boolean
    ownsFamily: boolean
    onOpenSpace: (space: SpaceSummary | SpaceKind) => void
}

export function SpaceSwitcher({
    spaces,
    row,
    uid,
    ownsPersonal,
    ownsFamily,
    onOpenSpace,
}: SpaceSwitcherProps) {
    return (
        <div className="account-section">
            <p className="account-section-title">Mis espacios</p>
            <div className="account-spaces">
                {spaces.map((s) => {
                    const isActive = row?.id === s.id
                    return (
                        <button
                            key={s.id}
                            type="button"
                            className="account-space-btn"
                            aria-current={isActive ? 'true' : undefined}
                            onClick={() => {
                                if (!isActive) onOpenSpace(s)
                            }}
                        >
                            <span className="account-space-btn-label">
                                {s.kind === 'family' ? <Users size={15} /> : <Home size={15} />}
                                <span>{spaceDisplayLabel(s, uid, spaces)}</span>
                            </span>
                            {isActive && <Check size={16} />}
                        </button>
                    )
                })}
                {!ownsPersonal && (
                    <button
                        type="button"
                        className="account-space-btn account-space-btn-add"
                        onClick={() => onOpenSpace('personal')}
                    >
                        <Plus size={15} />
                        <span>Crear espacio personal</span>
                    </button>
                )}
                {!ownsFamily && (
                    <button
                        type="button"
                        className="account-space-btn account-space-btn-add"
                        onClick={() => onOpenSpace('family')}
                    >
                        <Plus size={15} />
                        <span>Crear espacio familiar</span>
                    </button>
                )}
            </div>
        </div>
    )
}
