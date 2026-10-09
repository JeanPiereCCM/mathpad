using System.IO.Compression;
using System.Text;
using System.Text.Json.Nodes;

namespace MathPad;

// Lee una hoja de Mathcad Prime (.mcdx = ZIP): el XML de la hoja, sus textos e imágenes.
static class McdxReader
{
    public static JsonObject Read(Stream s)
    {
        using var zip = new ZipArchive(s, ZipArchiveMode.Read);
        var ws = zip.GetEntry("mathcad/worksheet.xml") ?? throw new InvalidDataException("No es un archivo de Mathcad Prime válido.");
        var calc = zip.GetEntry("mathcad/settings/calculation.xml");
        return new JsonObject { ["mcdx"] = ReadText(ws), ["parts"] = ReadParts(zip), ["calc"] = calc is null ? null : ReadText(calc) };
    }

    static string ReadText(ZipArchiveEntry e)
    {
        using var r = new StreamReader(e.Open(), Encoding.UTF8);
        return r.ReadToEnd();
    }

    // Textos (XamlPackage) e imágenes de la hoja de Mathcad, por Id de relación.
    static JsonObject ReadParts(ZipArchive zip)
    {
        var parts = new JsonObject();
        var rels = zip.GetEntry("mathcad/_rels/worksheet.xml.rels");
        if (rels is null) return parts;
        var doc = System.Xml.Linq.XDocument.Parse(ReadText(rels));
        foreach (var rel in doc.Root!.Elements())
        {
            var id = (string)rel.Attribute("Id");
            var target = ((string)rel.Attribute("Target") ?? "").TrimStart('/');
            var entry = zip.GetEntry(target);
            if (id is null || entry is null) continue;
            try
            {
                if (target.EndsWith(".XamlPackage", StringComparison.OrdinalIgnoreCase))
                {
                    using var ms = new MemoryStream();
                    using (var s = entry.Open()) s.CopyTo(ms);
                    using var inner = new ZipArchive(ms);
                    var x = inner.GetEntry("Xaml/Document.xaml");
                    if (x is not null) parts[id] = new JsonObject { ["xaml"] = ReadText(x) };
                }
                else if (target.EndsWith(".ole", StringComparison.OrdinalIgnoreCase))
                {
                    using var ms = new MemoryStream();
                    using (var s = entry.Open()) s.CopyTo(ms);
                    parts[id] = new JsonObject { ["excel"] = OleExcel.ReadCells(ms.ToArray()) };
                }
                else
                {
                    var ext = Path.GetExtension(target).TrimStart('.').ToLowerInvariant();
                    if (ext is "png" or "jpg" or "jpeg" or "gif" or "bmp")
                    {
                        using var ms = new MemoryStream();
                        using (var s = entry.Open()) s.CopyTo(ms);
                        var mime = ext == "jpg" ? "jpeg" : ext;
                        parts[id] = new JsonObject { ["image"] = $"data:image/{mime};base64,{Convert.ToBase64String(ms.ToArray())}" };
                    }
                }
            }
            catch { }
        }
        return parts;
    }

}
