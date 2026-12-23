import { reportTables } from './reports.ts'
import { formatCurrency } from './formatters.ts'
import { buildWorkbookBytes } from './xlsx.ts'
import type { WorkbookCell, WorkbookSheet } from './xlsx.ts'
import type { AnnualReport } from '../types/analytics.ts'

const widths: number[][] = [[22, 19, 19, 19, 19, 19, 19], [34, 22, 22, 20], [14, 16, 45, 24, 14, 22, 20]]

export async function excelBytes(report: AnnualReport): Promise<Uint8Array> {
    const sheets: WorkbookSheet[] = reportTables(report).map(({ name, headers, rows, numeric }, index) => ({
        name,
        title: name + '  /  ' + report.year + '     ·     ARS',
        subtitle: 'PresupuestApp    |    Disponible = ingresos - gastos - ahorro. Los pendientes se muestran por separado.',
        headers,
        numeric,
        widths: widths[index],
        autoFilter: index > 0 && rows.length > 0,
        rows: rows.map((values, i) => {
            const isTotal = index === 0 && i === 12
            const excelRow = i + 4
            return {
                isTotal,
                cells: values.map((value, colIdx): WorkbookCell => {
                    const col = colIdx + 1
                    const align = col > numeric ? 'right' : 'left'
                    if (typeof value !== 'number') {
                        return { value, align }
                    }
                    const letter = String.fromCharCode(64 + col)
                    let formula: string | undefined
                    if (isTotal) formula = 'SUM(' + letter + '4:' + letter + '15)'
                    else if (index === 0 && col === 5) formula = 'B' + excelRow + '-C' + excelRow + '-D' + excelRow
                    else if (index === 1 && col === 4) formula = 'IF(Resumen!$G$16=0,0,B' + excelRow + '/Resumen!$G$16)'
                    return {
                        value,
                        align,
                        format: index === 1 && col === 4 ? 'percent' : 'money',
                        formula,
                    }
                }),
            }
        }),
    }))
    return buildWorkbookBytes(sheets)
}

export async function pdfBytes(report: AnnualReport): Promise<ArrayBuffer> {
    const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
    const doc = new jsPDF({ orientation: 'landscape', format: 'a4' })
    const navy = '#303D69'
    const clean = (s: string | number): string =>
        String(s).replace(/[\u00a0\u202f]/g, ' ').replace(/[^\x20-\x7e\xa0-\xff]/gu, '?')
    reportTables(report).forEach(({ name, headers, rows, numeric }, index) => {
        if (index) doc.addPage()
        doc.setTextColor(navy).setFontSize(19).text(name + '  /  ' + report.year, 14, 18)
        doc.setFontSize(10).text('Importes en ARS. Disponible = ingresos - gastos - ahorro. Los pendientes se muestran por separado.', 14, 26)
        if (!rows.length) {
            doc.text('Sin registros para este período.', 14, 43)
            return
        }
        autoTable(doc, {
            head: [headers],
            startY: 33,
            margin: { top: 18, bottom: 17 },
            body: rows.map(row => row.map((v, i) => typeof v !== 'number'
                ? clean(v)
                : index === 1 && i === 3
                    ? (100 * v).toFixed(1).replace('.', ',') + '%'
                    : clean(formatCurrency(v)))),
            headStyles: { fillColor: navy },
            alternateRowStyles: { fillColor: '#F0F4FA' },
            styles: { fontSize: 10, cellPadding: 2.5, overflow: 'linebreak' },
            columnStyles: index === 2 ? { 2: { cellWidth: 78 }, 3: { cellWidth: 42 }, 5: { cellWidth: 38 } } : {},
            didParseCell: ({ cell, column, row, section }) => {
                if (column.index >= numeric) cell.styles.halign = 'right'
                if (!index && section === 'body' && row.index === 12) {
                    cell.styles.fillColor = '#DAF5EE'
                    cell.styles.fontStyle = 'bold'
                }
            },
        })
    })
    const pages = doc.getNumberOfPages()
    for (let i = 1; i <= pages; i++) {
        doc.setPage(i)
        doc.setFontSize(9).setTextColor(navy).text('PresupuestApp   /   ' + report.year, 14, 202)
        doc.text(i + ' / ' + pages, 283, 202, { align: 'right' })
    }
    return doc.output('arraybuffer')
}

export async function downloadReport(report: AnnualReport, type: 'pdf' | 'xlsx'): Promise<void> {
    const pdf = type === 'pdf'
    const bytes = await (pdf ? pdfBytes(report) : excelBytes(report))
    const mime = pdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    const link = document.createElement('a')
    link.download = 'presupuestapp-' + report.year + '.' + type
    link.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }))
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
