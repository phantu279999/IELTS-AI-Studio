import io
from xml.sax.saxutils import escape


def render(fmt,title,rows):
    buf=io.BytesIO()
    header=["Học sinh","Tài khoản","Bài tập","Lượt","Trạng thái","Muộn","Máy /9","GV /9"]
    names={"working":"Đang làm","returned":"Đã trả","queued":"Chờ chấm","review":"Chờ duyệt","revise":"Cần sửa","missing":"Chưa làm"}
    for row in rows:
        row[4]=names.get(row[4],row[4])
    if fmt=="xlsx":
        from openpyxl import Workbook
        from openpyxl.styles import Font,PatternFill
        book=Workbook()
        sheet=book.active
        sheet.title="Bảng điểm"
        sheet.freeze_panes="C2"
        for i,row in enumerate([header]+rows,1):
            for j,value in enumerate(row,1):
                cell=sheet.cell(i,j,value)
                if isinstance(value,str):
                    cell.data_type="s"
                if i==1:
                    cell.font=Font(bold=True,color="FFFFFF")
                    cell.fill=PatternFill("solid",fgColor="33428D")
        sheet.auto_filter.ref=sheet.dimensions
        for col,w in zip("ABCDEFGH",[28,24,48,10,18,10,14,10]):
            sheet.column_dimensions[col].width=w
        book.save(buf)
        return buf.getvalue(),"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.lib.pagesizes import A4,landscape
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.platypus import SimpleDocTemplate,LongTable,TableStyle,Paragraph,Spacer
    from reportlab.lib import colors
    pdfmetrics.registerFont(TTFont("VN","/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"))
    doc=SimpleDocTemplate(buf,pagesize=landscape(A4),leftMargin=30,rightMargin=30)
    style=ParagraphStyle("normal",fontName="VN",fontSize=9,leading=13)
    lines=[[Paragraph(escape(str(x if x is not None else "")),style) for x in row] for row in [header]+rows]
    table=LongTable(lines,colWidths=[135,110,185,46,90,48,76,56],repeatRows=1)
    table.setStyle(TableStyle([("VALIGN",(0,0),(-1,-1),"TOP"),("ROWBACKGROUNDS",(0,1),(-1,-1),[colors.white,colors.HexColor("#F3F6FF")]),("BACKGROUND",(0,0),(-1,0),colors.HexColor("#CBD5FF"))]))
    doc.build([Paragraph("ProjectLearnEN · "+escape(title),ParagraphStyle("title",fontName="VN",fontSize=17,leading=22)),Spacer(1,18),table])
    return buf.getvalue(),"application/pdf"
