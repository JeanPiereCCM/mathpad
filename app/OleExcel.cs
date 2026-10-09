using System.Globalization;
using System.Text;
using System.Text.Json.Nodes;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Spreadsheet;

namespace MathPad;

// Componente de Excel de Mathcad: un archivo OLE (Compound File) con el .xlsx en el flujo "Package".
// Se leen los valores ya calculados de las celdas de la primera hoja: {"B4": 12.5, ...}.
static class OleExcel
{
    public static JsonObject ReadCells(byte[] ole)
    {
        var xlsx = ExtractStream(ole, "Package") ?? throw new InvalidDataException("El componente de Excel no tiene un libro .xlsx.");
        using var ms = new MemoryStream(xlsx);
        using var doc = SpreadsheetDocument.Open(ms, false);
        var wb = doc.WorkbookPart!;
        var sheet = wb.Workbook.Sheets!.Elements<Sheet>().First();
        var ws = (WorksheetPart)wb.GetPartById(sheet.Id!);
        var shared = wb.SharedStringTablePart?.SharedStringTable;
        var cells = new JsonObject();
        foreach (var c in ws.Worksheet.Descendants<Cell>())
        {
            var t = c.CellValue?.Text;
            if (c.CellReference is null || t is null) continue;
            if (c.DataType?.Value == CellValues.SharedString && shared is not null)
                cells[c.CellReference.Value!] = shared.ElementAt(int.Parse(t)).InnerText;
            else if (double.TryParse(t, NumberStyles.Float, CultureInfo.InvariantCulture, out var d))
                cells[c.CellReference.Value!] = d;
        }
        return cells;
    }

    // Lector mínimo de Compound File Binary (MS-CFB): busca un flujo por nombre.
    static byte[] ExtractStream(byte[] f, string name)
    {
        if (f.Length < 512 || BitConverter.ToUInt64(f, 0) != 0xE11AB1A1E011CFD0) return null;
        int secShift = BitConverter.ToUInt16(f, 30), miniShift = BitConverter.ToUInt16(f, 32);
        int sec = 1 << secShift, mini = 1 << miniShift;
        int nFat = BitConverter.ToInt32(f, 44), dirStart = BitConverter.ToInt32(f, 48);
        uint miniCutoff = BitConverter.ToUInt32(f, 56);
        int miniFatStart = BitConverter.ToInt32(f, 60), difStart = BitConverter.ToInt32(f, 68);
        int Off(int s) => (s + 1) * sec;

        var fatSecs = new List<int>();
        for (int i = 0; i < 109 && fatSecs.Count < nFat; i++) fatSecs.Add(BitConverter.ToInt32(f, 76 + i * 4));
        for (int d = difStart; d >= 0 && fatSecs.Count < nFat;)
        {
            for (int i = 0; i < sec / 4 - 1 && fatSecs.Count < nFat; i++) fatSecs.Add(BitConverter.ToInt32(f, Off(d) + i * 4));
            d = BitConverter.ToInt32(f, Off(d) + sec - 4);
        }
        var fat = new List<int>();
        foreach (var s in fatSecs) for (int i = 0; i < sec / 4; i++) fat.Add(BitConverter.ToInt32(f, Off(s) + i * 4));

        byte[] Chain(int start, List<int> table, Func<int, int> offset, int size)
        {
            var ms = new MemoryStream();
            for (int s = start, guard = 0; s >= 0 && s < table.Count && guard < 1_000_000; s = table[s], guard++)
            {
                var o = offset(s);
                if (o + size > f.Length) break;
                ms.Write(f, o, size);
            }
            return ms.ToArray();
        }

        var dir = Chain(dirStart, fat, Off, sec);
        int rootStart = 0; long rootSize = 0;
        (int start, long size)? target = null;
        for (int e = 0; e + 128 <= dir.Length; e += 128)
        {
            int nameLen = BitConverter.ToUInt16(dir, e + 64);
            if (nameLen < 2) continue;
            var n = Encoding.Unicode.GetString(dir, e, nameLen - 2);
            int type = dir[e + 66];
            int start = BitConverter.ToInt32(dir, e + 116);
            long size = BitConverter.ToUInt32(dir, e + 120);
            if (type == 5) { rootStart = start; rootSize = size; }
            else if (type == 2 && n == name) target = (start, size);
        }
        if (target is null) return null;
        var (ts, tsize) = target.Value;
        byte[] data;
        if (tsize < miniCutoff)
        {
            var miniStream = Chain(rootStart, fat, Off, sec);
            var miniFat = new List<int>();
            var mf = Chain(miniFatStart, fat, Off, sec);
            for (int i = 0; i + 4 <= mf.Length; i += 4) miniFat.Add(BitConverter.ToInt32(mf, i));
            var ms = new MemoryStream();
            for (int s = ts, guard = 0; s >= 0 && s < miniFat.Count && guard < 1_000_000; s = miniFat[s], guard++)
                ms.Write(miniStream, s * mini, Math.Min(mini, miniStream.Length - s * mini));
            data = ms.ToArray();
        }
        else data = Chain(ts, fat, Off, sec);
        return data.Length > tsize ? data[..(int)tsize] : data;
    }
}
