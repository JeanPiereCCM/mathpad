using System.Globalization;
using System.Text.Json.Nodes;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;

namespace MathPad;

// Lectura y escritura de libros .xlsx para las tablas de la hoja (importar, vincular, exportar).
// Lectura: { path, sheets: [{ name, rows: [[celda…]] }] } con celda = número | texto | { f, v } | null.
static class ExcelIO
{
    public static JsonObject Read(string path)
    {
        using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        using var doc = SpreadsheetDocument.Open(fs, false);
        var wb = doc.WorkbookPart ?? throw new InvalidDataException("El archivo no es un libro de Excel.");
        var shared = wb.SharedStringTablePart?.SharedStringTable;
        var sheets = new JsonArray();
        foreach (var sh in wb.Workbook.Sheets!.Elements<Sheet>())
        {
            var ws = (WorksheetPart)wb.GetPartById(sh.Id!);
            var cells = new Dictionary<(int r, int c), JsonNode>();
            int maxR = -1, maxC = -1;
            foreach (var c in ws.Worksheet.Descendants<Cell>())
            {
                if (c.CellReference is null) continue;
                var (col, row) = Ref(c.CellReference.Value!);
                var text = c.CellValue?.Text;
                JsonNode val = null;
                if (text is not null)
                {
                    if (c.DataType?.Value == CellValues.SharedString && shared is not null)
                        val = shared.ElementAt(int.Parse(text)).InnerText;
                    else if (c.DataType?.Value == CellValues.String || c.DataType?.Value == CellValues.InlineString)
                        val = text;
                    else if (c.DataType?.Value == CellValues.Boolean)
                        val = text == "1" ? 1 : 0;
                    else if (double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var d))
                        val = d;
                    else val = text;
                }
                else if (c.InlineString is not null) val = c.InlineString.InnerText;
                var f = c.CellFormula?.Text;
                if (!string.IsNullOrWhiteSpace(f)) val = new JsonObject { ["f"] = "=" + f, ["v"] = val };
                if (val is null) continue;
                cells[(row, col)] = val;
                if (row > maxR) maxR = row;
                if (col > maxC) maxC = col;
            }
            var rows = new JsonArray();
            for (int r = 0; r <= maxR; ++r)
            {
                var arr = new JsonArray();
                for (int cc = 0; cc <= maxC; ++cc) arr.Add(cells.TryGetValue((r, cc), out var v) ? v : null);
                rows.Add(arr);
            }
            sheets.Add(new JsonObject { ["name"] = sh.Name?.Value ?? "", ["rows"] = rows });
        }
        return new JsonObject { ["path"] = path, ["sheets"] = sheets };
    }

    // rows: [[celda…]] con número, texto o "=fórmula de Excel".
    public static void Write(string path, JsonArray rows)
    {
        using var doc = SpreadsheetDocument.Create(path, SpreadsheetDocumentType.Workbook);
        var wb = doc.AddWorkbookPart();
        wb.Workbook = new Workbook();
        var ws = wb.AddNewPart<WorksheetPart>();
        var data = new SheetData();
        for (int i = 0; i < rows.Count; ++i)
        {
            var row = new Row { RowIndex = (uint)(i + 1) };
            var cells = rows[i] as JsonArray;
            if (cells is null) continue;
            for (int j = 0; j < cells.Count; ++j)
            {
                var v = cells[j];
                if (v is null) continue;
                var cell = new Cell { CellReference = ColName(j) + (i + 1) };
                if (v is JsonValue jv && jv.TryGetValue<double>(out var d))
                {
                    cell.CellValue = new CellValue(d);
                    cell.DataType = CellValues.Number;
                }
                else
                {
                    var s = v.ToString();
                    if (s.Length == 0) continue;
                    if (s.StartsWith('='))
                        cell.CellFormula = new CellFormula(s[1..]);
                    else
                    {
                        cell.DataType = CellValues.InlineString;
                        cell.InlineString = new InlineString(new Text(s));
                    }
                }
                row.Append(cell);
            }
            data.Append(row);
        }
        ws.Worksheet = new Worksheet(data);
        wb.Workbook.AppendChild(new Sheets(new Sheet { Id = wb.GetIdOfPart(ws), SheetId = 1, Name = "Tabla" }));
        // Excel recalcula las fórmulas al abrir
        wb.Workbook.CalculationProperties = new CalculationProperties { FullCalculationOnLoad = true };
        wb.Workbook.Save();
    }

    static (int col, int row) Ref(string r)
    {
        int c = 0, i = 0;
        while (i < r.Length && char.IsLetter(r[i])) { c = c * 26 + (char.ToUpperInvariant(r[i]) - 'A' + 1); i++; }
        return (c - 1, int.Parse(r[i..]) - 1);
    }

    static string ColName(int c)
    {
        var s = "";
        for (c++; c > 0; c = (c - 1) / 26) s = (char)('A' + (c - 1) % 26) + s;
        return s;
    }
}
