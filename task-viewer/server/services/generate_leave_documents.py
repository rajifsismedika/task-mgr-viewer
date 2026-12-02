#!/usr/bin/env python3
import json, os, shutil, subprocess, sys, tempfile
from openpyxl import load_workbook
from openpyxl.worksheet.properties import PageSetupProperties
from openpyxl.styles import Border, Side, Font

TEMPLATE, OUTPUT, RAW = sys.argv[1:4]
data = json.loads(RAW)
base = os.path.splitext(OUTPUT)[0]
xlsx = base + '.xlsx'
shutil.copy2(TEMPLATE, xlsx)
wb = load_workbook(xlsx)
# SIM-only: remove unrelated company and overtime sheets from the generated copy.
for name in ['Form Cuti KMI', 'Form PTK KMI', 'FORM LEMBUR']:
    if name in wb.sheetnames: del wb[name]
cuti, ptk = wb['Form Cuti SIM'], wb['FORM PTK']
def put(ws, cell, value): ws[cell] = '' if value is None else str(value)
# Values are written into the first merged-cell anchor of each field.
# Profile fields: nip, birthPlace, birthDate, employeePhone, employeeEmail, department, position
for cell, key in {'G8':'employeeName','O8':'nip','O10':'employeePhone','O11':'employeeEmail','G10':'birthPlace','G11':'birthDate','G12':'address','G14':'department','G16':'position','G22':'supervisorName','G26':'startDate','G27':'endDate','G28':'returnDate','M26':'totalDays','G31':'notes','G35':'destination'}.items(): put(cuti, cell, data.get(key,''))
# Put values in the blank cells to the right of each colon; never overwrite labels.
for cell, key in {'G8':'employeeName','O8':'nip','O10':'employeePhone','O11':'employeeEmail','G10':'birthPlace','G11':'birthDate','G12':'address','G14':'department','G16':'position','G22':'supervisorName','G26':'startDate','G27':'endDate','G28':'returnDate','M26':'totalDays','G31':'notes','G35':'destination'}.items(): put(cuti, cell, data.get(key,''))
# Mark the intended checkbox cells, preserving the printed labels.
# Kantor Pusat label is O3; the checkbox cell immediately before it is N3.
put(cuti, 'N3', '☑')
put(cuti, 'G9', '☑' if data.get('gender') == 'Laki-laki' else '')
put(cuti, 'I9', '☑' if data.get('gender') == 'Perempuan' else '')
put(cuti, 'G29', '☑' if data.get('leaveType') == 'Cuti Tahunan' else '')
put(cuti, 'I29', '☑' if data.get('leaveType') == 'Cuti Melahirkan' else '')
put(cuti, 'L29', '☑' if data.get('leaveType') == 'Cuti Menikah' else '')
put(cuti, 'N29', '☑' if data.get('leaveType') == 'Cuti Sakit' else '')
put(cuti, 'P29', '☑' if data.get('leaveType') == 'Yang Lain' else '')
# Auto-check department/divisi checkboxes based on profile.department
dept_map = {
    'Management': 'G14', 'IT. Dev./Developer': 'I14', 'IT. Innovation Dev.': 'L14',
    'Mobile Apps.': 'N14', 'HRD': 'G15', 'IT. Product': 'I15',
    'Bisnis &Marketing': 'L15', 'Design': 'N15', 'Finance & Accounting': 'G16',
    'IT. Ops. Support': 'I16', 'Software Dev.': 'L16', 'IT Hospital Core': 'O16',
}
for label, cell in dept_map.items():
    if data.get('department') == label:
        put(cuti, cell, '☑')
# Auto-check jabatan checkboxes based on profile.position
pos_map = {
    'CEO': 'G18', 'CTO': 'I18', 'SPV / Koordinator': 'L18', 'Senior Staf': 'N18',
}
for label, cell in pos_map.items():
    if data.get('position') == label:
        put(cuti, cell, '☑')
# PTK values: right-side values belong in O, not K (K contains the labels).
for cell, value in {'G8':data.get('employeeName'),'O8':data.get('replacementName'),'G10':data.get('employeeDepartment',''),'O10':data.get('replacementDepartment',''),'G12':data.get('employeePosition',''),'O12':data.get('replacementPosition',''),'G14':data.get('startDate'),'G16':data.get('returnDate')}.items(): put(ptk, cell, value)
# Rebuild the Form Cuti signature block as two equal, padded columns.
# The source workbook has asymmetric merges (I51:R51 and I53:L53), which
# causes the right signing column to collapse when LibreOffice exports it.
from copy import copy
# Preserve the template's four signature positions: two under MENYETUJUI
# and two under MENGETAHUI. Only supervisor and applicant are populated;
# HR completes Head of Divisi and CEO/COO/CTO manually.
for merged in list(cuti.merged_cells.ranges):
    if merged.min_row >= 51:
        cuti.unmerge_cells(str(merged))
header_style = copy(cuti['C51']._style)
# Four equal signature columns. The two group headers span two columns each:
# MENYETUJUI = Atasan Langsung + Pemohon Cuti; MENGETAHUI = Head of Divisi + CEO.
# Keep a blank spacer column between each signature box to preserve the
# template's margin/air. Excel cell borders are square; the spacing and
# padded border reproduce the rounded-card visual in the PDF export.
for rng in ['C51:I51', 'K51:R51', 'C53:E53', 'G53:I53', 'K53:M53', 'O53:Q53',
            'C54:E60', 'G54:I60', 'K54:M60', 'O54:Q60']:
    cuti.merge_cells(rng)
for cell in ['C51', 'K51']:
    cuti[cell]._style = copy(header_style)
    cuti[cell].alignment = cuti[cell].alignment.copy(horizontal='center', vertical='top', wrap_text=True, indent=1)
cuti['C51'] = 'MENYETUJUI,'
cuti['K51'] = 'MENGETAHUI,'
values = {
    'C53': 'ATASAN LANGSUNG', 'G53': 'PEMOHON CUTI',
    'K53': 'HEAD OF DIVISI', 'O53': '',  # O53 handled separately with rich text
    'C54': data.get('supervisorName', ''), 'G54': data.get('employeeName', ''),
    'K54': '', 'O54': '',
}
for cell, value in values.items():
    put(cuti, cell, value)
    # Labels at top, names at bottom
    if cell in ('C53', 'G53', 'K53'):
        cuti[cell].alignment = cuti[cell].alignment.copy(horizontal='center', vertical='top', wrap_text=True, indent=1)
    else:
        cuti[cell].alignment = cuti[cell].alignment.copy(horizontal='center', vertical='bottom', wrap_text=True, indent=1)
    cuti[cell].font = copy(cuti['C51'].font)
# Make only the star red in CEO / COO / CTO label (requires rich text)
from openpyxl.styles import Color
from openpyxl.cell.rich_text import TextBlock, CellRichText
from openpyxl.cell.text import InlineFont
star_font = InlineFont(color=Color('FF0000'), b=True)
normal_font = InlineFont(b=True)
cuti['O53'].value = CellRichText(
    TextBlock(normal_font, 'CEO / COO / CTO '),
    TextBlock(star_font, '★')
)
cuti['O53'].alignment = cuti['O53'].alignment.copy(horizontal='center', vertical='top', wrap_text=True, indent=1)
for row in range(51, 61):
    cuti.row_dimensions[row].height = 20 if row == 51 else 14
# Draw explicit borders around all four signature boxes, including HR-only slots.
# Draw explicit borders around all four signature boxes, including HR-only slots.
# Draw left, right, top, AND bottom borders. Remove any stray background lines by
# not drawing extra internal borders.
box_side = Side(style='hair', color='000000')
for start, end in [('C53','E60'), ('G53','I60'), ('K53','M60'), ('O53','Q60')]:
    min_col = cuti[start].column; max_col = cuti[end].column
    min_row = cuti[start].row; max_row = cuti[end].row
    for row in range(min_row, max_row + 1):
        for col in range(min_col, max_col + 1):
            cell = cuti.cell(row, col)
            cell.border = Border(
                left=box_side if col == min_col else cell.border.left,
                right=box_side if col == max_col else cell.border.right,
                top=box_side if row == min_row else cell.border.top,
                bottom=box_side if row == max_row else cell.border.bottom,
            )
for cell in ['K54', 'O54']:
    cuti[cell] = ''
    cuti[cell].font = copy(cuti['C51'].font)
cuti.page_setup.fitToWidth = 1
cuti.page_setup.fitToHeight = 1
cuti.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True, autoPageBreaks=False)
cuti.page_margins.left = 0.25
cuti.page_margins.right = 0.25
cuti.page_margins.top = 0.25
cuti.page_margins.bottom = 0.25
cuti.page_setup.scale = None
cuti.print_options.horizontalCentered = True
cuti.sheet_view.showGridLines = False
cuti.freeze_panes = None
cuti.page_setup.orientation = 'portrait'

# PTK has four signature positions: employee on leave, delegate, and two
# acknowledgement positions reserved for HR. Only the first two are signed
# through Documenso; the acknowledgement boxes remain blank.
ptk['C38'] = 'KARYAWAN CUTI'
ptk['G38'] = 'KARYAWAN YANG DIDELEGASIKAN'
ptk['L38'] = 'MENGETAHUI,'
ptk['L45'] = 'CEO / COO / CTO*'
ptk['P45'] = 'Head of Divisi'
ptk['C45'] = data.get('employeeName', '')
ptk['G45'] = data.get('replacementName', '')
ptk['L46'] = ''
ptk['P46'] = ''
for cell in ['C38', 'G38', 'L38', 'L45', 'P45', 'C45', 'G45']:
    ptk[cell].alignment = ptk[cell].alignment.copy(horizontal='center', vertical='center', wrap_text=True)
ptk.row_dimensions[38].height = 30
ptk['G38'].font = ptk['G38'].font.copy(sz=8)
# PTK table rows 21-36: description and due date.
for i, task in enumerate(data.get('tasks',[])[:16], start=21):
    put(ptk, f'C{i}', task.get('description','')); put(ptk, f'N{i}', task.get('dueDate',''))
# Keep exactly the two relevant sheets and force a printable range.
for ws in wb.worksheets:
    ws.print_area = 'C1:R64' if ws.title == 'Form Cuti SIM' else 'C1:R49'
    ws.sheet_view.showGridLines = False
wb.save(xlsx)
soffice = shutil.which('soffice') or shutil.which('libreoffice')
if not soffice: raise SystemExit('LibreOffice (soffice) diperlukan untuk konversi Excel ke PDF')
with tempfile.TemporaryDirectory() as td:
    r = subprocess.run([soffice, '--headless', '--convert-to', 'pdf', '--outdir', td, xlsx], capture_output=True, text=True)
    pdf = os.path.join(td, os.path.basename(xlsx).replace('.xlsx','.pdf'))
    if r.returncode != 0 or not os.path.exists(pdf): raise SystemExit(r.stderr or r.stdout or 'Konversi PDF gagal')
    shutil.move(pdf, OUTPUT)
os.unlink(xlsx)
print(OUTPUT)
