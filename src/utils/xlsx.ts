export type WorkbookCellValue = string | number | null | undefined
export type WorkbookCellFormat = 'money' | 'percent'
export type WorkbookCellAlign = 'left' | 'right'

export interface WorkbookCell {
    value: WorkbookCellValue
    format?: WorkbookCellFormat
    align?: WorkbookCellAlign
    formula?: string
}

export interface WorkbookRow {
    isTotal?: boolean
    cells: WorkbookCell[]
}

export interface WorkbookSheet {
    name: string
    title: string
    subtitle: string
    headers: string[]
    numeric: number
    widths: number[]
    autoFilter?: boolean
    rows: WorkbookRow[]
}

type RowVariant = 'total' | 'zebra' | 'normal'

function colLetter(index: number): string {
    let n = index
    let label = ''
    while (n > 0) {
        const rem = (n - 1) % 26
        label = String.fromCharCode(65 + rem) + label
        n = Math.floor((n - 1) / 26)
    }
    return label
}

function escapeXml(value: string | number): string {
    return String(value)
        // eslint-disable-next-line no-control-regex
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&apos;')
}

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="2">
    <numFmt numFmtId="164" formatCode="&quot;$&quot; #,##0.00;[Red](&quot;$&quot; #,##0.00);&quot;-&quot;"/>
    <numFmt numFmtId="165" formatCode="0.0%"/>
  </numFmts>
  <fonts count="4">
    <font><sz val="11"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="15"/><color rgb="FF303D69"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF303D69"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDAF5EE"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF0F4FA"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="1">
    <border><left/><right/><top/><bottom/><diagonal/></border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="17">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="0" fillId="4" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="3" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="165" fontId="0" fillId="4" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="165" fontId="3" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>`

function dataStyleIndex(cell: WorkbookCell, variant: RowVariant): number {
    const offset = variant === 'total' ? 2 : variant === 'zebra' ? 1 : 0
    if (cell.format === 'money') return 8 + offset
    if (cell.format === 'percent') return 11 + offset
    if (cell.align === 'right') return 14 + offset
    return 5 + offset
}

function renderCell(ref: string, styleId: number, cell: WorkbookCell): string {
    if (cell.value === null || cell.value === undefined) {
        return `<c r="${ref}" s="${styleId}"/>`
    }
    if (cell.formula) {
        const result = typeof cell.value === 'number' && Number.isFinite(cell.value)
            ? `<v>${cell.value}</v>`
            : ''
        return `<c r="${ref}" s="${styleId}"><f>${escapeXml(cell.formula)}</f>${result}</c>`
    }
    if (typeof cell.value === 'number' && Number.isFinite(cell.value)) {
        return `<c r="${ref}" s="${styleId}"><v>${cell.value}</v></c>`
    }
    return `<c r="${ref}" s="${styleId}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(cell.value)}</t></is></c>`
}

function renderWorksheetXml(sheet: WorkbookSheet): string {
    const colCount = sheet.headers.length
    const lastCol = colLetter(colCount)
    const colsXml = sheet.widths
        .map((width, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`)
        .join('')

    const rowsXml: string[] = []
    rowsXml.push(
        `<row r="1" ht="29" customHeight="1">${renderCell('A1', 1, { value: sheet.title })}</row>`,
    )
    rowsXml.push(
        `<row r="2" ht="23" customHeight="1">${renderCell('A2', 2, { value: sheet.subtitle })}</row>`,
    )
    const headerCells = sheet.headers
        .map((header, idx) => {
            const col = idx + 1
            const styleId = col > sheet.numeric ? 4 : 3
            return renderCell(`${colLetter(col)}3`, styleId, { value: header })
        })
        .join('')
    rowsXml.push(`<row r="3" ht="22" customHeight="1">${headerCells}</row>`)

    sheet.rows.forEach((rowDef, rowIdx) => {
        const excelRow = rowIdx + 4
        const variant: RowVariant = rowDef.isTotal ? 'total' : rowIdx % 2 === 0 ? 'zebra' : 'normal'
        const cellsXml = rowDef.cells
            .map((cell, colIdx) => {
                const ref = `${colLetter(colIdx + 1)}${excelRow}`
                return renderCell(ref, dataStyleIndex(cell, variant), cell)
            })
            .join('')
        rowsXml.push(`<row r="${excelRow}">${cellsXml}</row>`)
    })

    const autoFilterXml = sheet.autoFilter && sheet.rows.length
        ? `<autoFilter ref="A3:${lastCol}${3 + sheet.rows.length}"/>`
        : ''

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView showGridLines="0" workbookViewId="0">
      <pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml.join('')}</sheetData>
  ${autoFilterXml}
  <mergeCells count="2">
    <mergeCell ref="A1:${lastCol}1"/>
    <mergeCell ref="A2:${lastCol}2"/>
  </mergeCells>
</worksheet>`
}

export async function buildWorkbookBytes(sheets: WorkbookSheet[]): Promise<Uint8Array> {
    const { zipSync, strToU8 } = await import('fflate')

    const overrides = sheets
        .map((_, idx) => `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join('')
    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${overrides}
</Types>`

    const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`

    const sheetTags = sheets
        .map((sheet, idx) => `<sheet name="${escapeXml(sheet.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`)
        .join('')
    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetTags}</sheets>
</workbook>`

    const sheetRels = sheets
        .map((_, idx) => `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`)
        .join('')
    const stylesRelId = sheets.length + 1
    const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetRels}
  <Relationship Id="rId${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`

    const files: Record<string, Uint8Array> = {
        '[Content_Types].xml': strToU8(contentTypes),
        '_rels/.rels': strToU8(rootRels),
        'xl/workbook.xml': strToU8(workbookXml),
        'xl/_rels/workbook.xml.rels': strToU8(workbookRels),
        'xl/styles.xml': strToU8(STYLES_XML),
    }

    sheets.forEach((sheet, idx) => {
        files[`xl/worksheets/sheet${idx + 1}.xml`] = strToU8(renderWorksheetXml(sheet))
    })

    return zipSync(files, { level: 6 })
}
