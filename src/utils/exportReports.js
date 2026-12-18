import { reportTables } from './reports.js'
import { formatCurrency } from './formatters.js'

const widths = [[22,19,19,19,19,19,19],[34,22,22,20],[14,16,45,24,14,22,20]]
const money = '"$" #,##0.00;[Red]("$" #,##0.00);"-"'
const blue = 'FF303D69'
const band = color => ({type:'pattern',pattern:'solid',fgColor:{argb:color}})

export async function excelBytes(report) {
    const {default:ExcelJS} = await import('exceljs')
    const book = new ExcelJS.Workbook()
    reportTables(report).forEach(({name,headers,rows,numeric}, index) => {
        const sheet = book.addWorksheet(name, {views:[{state:'frozen',ySplit:3,showGridLines:false}]})
        sheet.columns = widths[index].map(width => ({width}))
        sheet.mergeCells(1,1,1,headers.length)
        sheet.getCell('A1').value = name + '  /  ' + report.year + '     ·     ARS'
        sheet.getCell('A1').font = {size:15,bold:true,color:{argb:blue}}
        sheet.getRow(1).height = 29
        sheet.mergeCells(2,1,2,headers.length)
        sheet.getCell('A2').value = 'PresupuestApp    |    Disponible = ingresos - gastos - ahorro. Los pendientes se muestran por separado.'
        sheet.getRow(2).height = 23
        const head = sheet.addRow(headers)
        head.fill = band(blue)
        head.font = {bold:true,color:{argb:'FFFFFFFF'}}
        head.height = 22
        rows.forEach((values,i) => {
            const row = sheet.addRow(values)
            const isTotal = index === 0 && i === 12
            if (isTotal) {
                row.fill = band('FFDAF5EE')
                row.font = {bold:true}
            } else if (i % 2 === 0) row.fill = band('FFF0F4FA')
            row.eachCell((cell,col) => {
                cell.alignment = {vertical:'middle',wrapText:true,horizontal:col > numeric ? 'right' : 'left'}
                if (typeof cell.value !== 'number') return
                cell.numFmt = index === 1 && col === 4 ? '0.0%' : money
                const letter = String.fromCharCode(64+col)
                const n = row.number
                let formula
                if (isTotal) formula = 'SUM(' + letter + '4:' + letter + '15)'
                else if (index === 0 && col === 5) formula = 'B'+n+'-C'+n+'-D'+n
                else if (index === 1 && col === 4) formula = 'IF(Resumen!$G$16=0,0,B'+n+'/Resumen!$G$16)'
                if (formula) cell.value = {formula,result:cell.value}
            })
        })
        if (index > 0 && rows.length) sheet.autoFilter = {from:{row:3,column:1},to:{row:3+rows.length,column:headers.length}}
    })
    return book.xlsx.writeBuffer()
}

export async function pdfBytes(report) {
    const [{jsPDF},{autoTable}] = await Promise.all([import('jspdf'),import('jspdf-autotable')])
    const doc = new jsPDF({orientation:'landscape',format:'a4'})
    const navy = '#303D69'
    const clean = s => String(s).replace(/[\u00a0\u202f]/g,' ').replace(/[^\x20-\x7e\xa0-\xff]/gu,'?')
    reportTables(report).forEach(({name,headers,rows,numeric},index) => {
        if (index) doc.addPage()
        doc.setTextColor(navy).setFontSize(19).text(name + '  /  ' + report.year,14,18)
        doc.setFontSize(10).text('Importes en ARS. Disponible = ingresos - gastos - ahorro. Los pendientes se muestran por separado.',14,26)
        if (!rows.length) {
            doc.text('Sin registros para este período.',14,43)
            return
        }
        autoTable(doc,{
            head:[headers],startY:33,margin:{top:18,bottom:17},
            body:rows.map(row => row.map((v,i) => typeof v !== 'number' ? clean(v)
                : index === 1 && i === 3 ? (100*v).toFixed(1).replace('.',',') + '%' : clean(formatCurrency(v)))),
            headStyles:{fillColor:navy},alternateRowStyles:{fillColor:'#F0F4FA'},
            styles:{fontSize:10,cellPadding:2.5,overflow:'linebreak'},
            columnStyles:index === 2 ? {2:{cellWidth:78},3:{cellWidth:42},5:{cellWidth:38}} : {},
            didParseCell:({cell,column,row,section}) => {
                if (column.index >= numeric) cell.styles.halign = 'right'
                if (!index && section === 'body' && row.index === 12) {
                    cell.styles.fillColor = '#DAF5EE'
                    cell.styles.fontStyle = 'bold'
                }
            }
        })
    })
    const pages = doc.getNumberOfPages()
    for (let i=1;i<=pages;i++) {
        doc.setPage(i)
        doc.setFontSize(9).setTextColor(navy).text('PresupuestApp   /   ' + report.year,14,202)
        doc.text(i + ' / ' + pages,283,202,{align:'right'})
    }
    return doc.output('arraybuffer')
}

export async function downloadReport(report, type) {
    const pdf = type === 'pdf'
    const bytes = await (pdf ? pdfBytes(report) : excelBytes(report))
    const mime = pdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    const link = document.createElement('a')
    link.download = 'presupuestapp-' + report.year + '.' + type
    link.href = URL.createObjectURL(new Blob([bytes],{type:mime}))
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href),30000)
}
