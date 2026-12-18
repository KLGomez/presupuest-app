import { usePlanner } from '../context/PlannerContext'
import { backup, restore } from '../utils/planner'

function download(db) {
    try {
        const copy = backup(db)
        if (!Object.keys(copy.entries).length) return window.alert('Todavía no hay datos para exportar.')
        const blob = new Blob([JSON.stringify(copy)], {type:'application/json'})
        const link = document.createElement('a')
        link.href = URL.createObjectURL(blob)
        link.download = 'presupuestapp-' + Date.now() + '.json'
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 10000)
    } catch {
        window.alert('No se pudo generar la copia. Revisá el almacenamiento y los datos guardados.')
    }
}

async function importFile(event, db) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    try {
        const copy = JSON.parse(await file.text())
        if (!window.confirm('La copia reemplazará los meses, tarjetas y categorías que incluya. Los otros meses se conservarán. ¿Restaurar?')) return
        if (db.replace && (copy?.version !== 1 || !copy.entries || !Object.keys(copy.entries).length)) throw new Error('Copia inválida')
        if (db.replace) db.replace({version:1, entries:{...backup(db).entries,...copy.entries}})
        else {
            restore(db, copy)
            window.location.reload()
        }
    } catch {
        window.alert('No se pudo restaurar la copia. Revisá el archivo y el espacio disponible.')
    }
}

export default function Backup() {
    const {db} = usePlanner()
    return <details className="text-sm font-sans text-slate-600 dark:text-slate-300 mb-4">
        <summary className="cursor-pointer py-3">Copias de seguridad</summary>
        <p>El archivo contiene tus datos financieros sin cifrar. Guardalo en un lugar privado.</p>
        <button className="underline p-3" onClick={()=>download(db)}>Descargar copia</button>
        <label className="cursor-pointer underline p-3 focus-within:ring">
            Restaurar copia
            <input type="file" className="sr-only" accept=".json,application/json" onChange={event=>importFile(event,db)} />
        </label>
    </details>
}
