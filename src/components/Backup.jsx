import { usePlannerState } from '../context/PlannerContext'
import { useFeedback } from '../context/FeedbackContext'
import { backup, restore } from '../utils/planner'

function download(db, toast) {
    try {
        const copy = backup(db)
        if (!Object.keys(copy.entries).length) return toast('Todavía no hay datos para exportar.', { tone: 'info' })
        const blob = new Blob([JSON.stringify(copy)], {type:'application/json'})
        const link = document.createElement('a')
        link.href = URL.createObjectURL(blob)
        link.download = 'presupuestapp-' + Date.now() + '.json'
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 10000)
    } catch {
        toast('No se pudo generar la copia. Revisá el almacenamiento y los datos guardados.', { tone: 'error' })
    }
}

async function importFile(event, db, { toast, confirm }) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    try {
        const copy = JSON.parse(await file.text())
        const ok = await confirm({
            title: 'Restaurar copia',
            message: 'La copia reemplazará los meses, tarjetas y categorías que incluya. Los otros meses se conservarán. ¿Restaurar?',
            confirmLabel: 'Restaurar',
            tone: 'danger',
        })
        if (!ok) return
        if (db.replace && (copy?.version !== 1 || !copy.entries || !Object.keys(copy.entries).length)) throw new Error('Copia inválida')
        if (db.replace) {
            db.replace({version:1, entries:{...backup(db).entries,...copy.entries}})
            toast('Copia restaurada en tu espacio.', { tone: 'success' })
        } else {
            restore(db, copy)
            window.location.reload()
        }
    } catch {
        toast('No se pudo restaurar la copia. Revisá el archivo y el espacio disponible.', { tone: 'error' })
    }
}

export default function Backup() {
    const {db} = usePlannerState()
    const feedback = useFeedback()
    return <details className="text-sm font-sans text-slate-600 dark:text-slate-300 mb-4">
        <summary className="cursor-pointer py-3">Copias de seguridad</summary>
        <p>El archivo contiene tus datos financieros sin cifrar. Guardalo en un lugar privado.</p>
        <button className="underline p-3" onClick={()=>download(db, feedback.toast)}>Descargar copia</button>
        <label className="cursor-pointer underline p-3 focus-within:ring">
            Restaurar copia
            <input type="file" className="sr-only" accept=".json,application/json" onChange={event=>importFile(event,db,feedback)} />
        </label>
    </details>
}
