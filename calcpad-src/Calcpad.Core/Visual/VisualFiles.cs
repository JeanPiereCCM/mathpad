using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;

namespace Calcpad.Core
{
    // READEXCEL / READCSV / READPRN y WRITEEXCEL / WRITECSV de Mathcad.
    public sealed class VisualFileData
    {
        public string Op { get; set; }      // readexcel | readcsv | readprn | writeexcel | writecsv | writeprn
        public string Path { get; set; }
        public string Range { get; set; }
        public string Expr { get; set; }     // escritura: lo que se escribe
    }

    public static class VisualFiles
    {
        internal static void Run(MathParser parser, VisualItem item, VisualOutput o, string baseDir)
        {
            var f = item.File ?? throw new MathParserException("Faltan los datos del archivo.");
            var path = f.Path ?? "";
            if (!System.IO.Path.IsPathRooted(path) && !string.IsNullOrEmpty(baseDir)) path = System.IO.Path.Combine(baseDir, path);
            var op = (f.Op ?? "").ToLowerInvariant();
            if (op.StartsWith("read"))
            {
                if (!File.Exists(path)) throw new MathParserException($"No se encuentra el archivo «{f.Path}».");
                var data = op == "readexcel" ? ReadExcel(path, f.Range) : ReadText(path, op == "readcsv");
                var rows = data.Count;
                var cols = rows == 0 ? 0 : data.Max(r => r.Length);
                if (rows == 0 || cols == 0) throw new MathParserException("El archivo o el rango no tiene números.");
                var m = new Matrix(rows, cols);
                for (int i = 0; i < rows; ++i)
                    for (int j = 0; j < cols; ++j)
                        m[i, j] = new RealValue(j < data[i].Length ? data[i][j] : double.NaN);
                parser.GetVariableRef(item.Id).Assign(m);
                o.Kind = "none";
                return;
            }
            parser.Parse(f.Expr);
            parser.Calculate(true);
            var vals = parser.ResultTable();
            if (op == "writeexcel") WriteExcel(path, vals);
            else
            {
                var sep = op == "writecsv" ? "," : "\t";
                File.WriteAllLines(path, vals.Select(r => string.Join(sep, r.Select(v => v.ToString("R", CultureInfo.InvariantCulture)))));
            }
            o.Kind = "scalar";
            o.Rows = o.Cols = 1;
            o.Re = [vals.Count];
            o.Im = [0];
            o.Units = [null];
        }

        private static List<double[]> ReadText(string path, bool csv)
        {
            var list = new List<double[]>();
            foreach (var line in File.ReadAllLines(path))
            {
                var parts = csv ? line.Split(',', ';', '\t') : line.Split((char[])null, StringSplitOptions.RemoveEmptyEntries);
                var nums = parts.Select(p => double.TryParse(p.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out var d) ? d : double.NaN).ToArray();
                if (nums.Length > 0 && nums.Any(d => !double.IsNaN(d))) list.Add(nums);
            }
            return list;
        }

        private static (int col, int row) Cell(string r)
        {
            var m = Regex.Match(r.ToUpperInvariant(), @"^\$?([A-Z]+)\$?(\d+)$");
            if (!m.Success) throw new MathParserException($"Celda no válida: «{r}».");
            int c = 0;
            foreach (var ch in m.Groups[1].Value) c = c * 26 + (ch - 'A' + 1);
            return (c - 1, int.Parse(m.Groups[2].Value) - 1);
        }

        private static List<double[]> ReadExcel(string path, string range)
        {
            using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
            using var doc = SpreadsheetDocument.Open(fs, false);
            var wb = doc.WorkbookPart!;
            string sheetName = null, cells = range;
            if (!string.IsNullOrWhiteSpace(range) && range.Contains('!'))
            {
                var k = range.LastIndexOf('!');
                sheetName = range[..k].Trim('\'');
                cells = range[(k + 1)..];
            }
            var sheet = wb.Workbook.Sheets!.Elements<Sheet>().FirstOrDefault(s => sheetName is null || string.Equals(s.Name, sheetName, StringComparison.OrdinalIgnoreCase))
                ?? throw new MathParserException($"No existe la hoja «{sheetName}».");
            var wsPart = (WorksheetPart)wb.GetPartById(sheet.Id!);
            var shared = wb.SharedStringTablePart?.SharedStringTable;
            var values = new Dictionary<(int, int), double>();
            foreach (var c in wsPart.Worksheet.Descendants<Cell>())
            {
                if (c.CellReference is null) continue;
                var pos = Cell(c.CellReference.Value);
                var text = c.CellValue?.Text;
                if (text is null) continue;
                if (c.DataType?.Value == CellValues.SharedString && shared is not null)
                    text = shared.ElementAt(int.Parse(text)).InnerText;
                if (double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var d)) values[pos] = d;
            }
            int c0, r0, c1, r1;
            if (string.IsNullOrWhiteSpace(cells))
            {
                if (values.Count == 0) return [];
                c0 = values.Keys.Min(k => k.Item1); c1 = values.Keys.Max(k => k.Item1);
                r0 = values.Keys.Min(k => k.Item2); r1 = values.Keys.Max(k => k.Item2);
            }
            else
            {
                var p = cells.Split(':');
                (c0, r0) = Cell(p[0]);
                (c1, r1) = p.Length > 1 ? Cell(p[1]) : (c0, r0);
            }
            var list = new List<double[]>();
            for (int r = r0; r <= r1; ++r)
            {
                var row = new double[c1 - c0 + 1];
                for (int c = c0; c <= c1; ++c) row[c - c0] = values.TryGetValue((c, r), out var v) ? v : double.NaN;
                list.Add(row);
            }
            return list;
        }

        private static string ColName(int c)
        {
            var s = "";
            for (c++; c > 0; c = (c - 1) / 26) s = (char)('A' + (c - 1) % 26) + s;
            return s;
        }

        private static void WriteExcel(string path, List<double[]> vals)
        {
            using var doc = SpreadsheetDocument.Create(path, DocumentFormat.OpenXml.SpreadsheetDocumentType.Workbook);
            var wb = doc.AddWorkbookPart();
            wb.Workbook = new Workbook();
            var ws = wb.AddNewPart<WorksheetPart>();
            var data = new SheetData();
            for (int i = 0; i < vals.Count; ++i)
            {
                var row = new Row { RowIndex = (uint)(i + 1) };
                for (int j = 0; j < vals[i].Length; ++j)
                    row.Append(new Cell { CellReference = ColName(j) + (i + 1), CellValue = new CellValue(vals[i][j]), DataType = CellValues.Number });
                data.Append(row);
            }
            ws.Worksheet = new Worksheet(data);
            wb.Workbook.AppendChild(new Sheets(new Sheet { Id = wb.GetIdOfPart(ws), SheetId = 1, Name = "Hoja1" }));
            wb.Workbook.Save();
        }
    }

    public partial class MathParser
    {
        // resultado como tabla de números (en sus propias unidades)
        internal List<double[]> ResultTable()
        {
            if (_result is IScalarValue s) return [[s.Re]];
            if (_result is Vector v)
            {
                var l = new List<double[]>();
                for (int i = 0; i < v.Length; ++i) l.Add([v[i].D]);
                return l;
            }
            if (_result is Matrix m)
            {
                var l = new List<double[]>();
                for (int i = 0; i < m.RowCount; ++i)
                {
                    var r = new double[m.ColCount];
                    for (int j = 0; j < m.ColCount; ++j) r[j] = m[i, j].D;
                    l.Add(r);
                }
                return l;
            }
            return [];
        }
    }
}
