using System.IO.Compression;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace MathPad;

sealed class MainForm : Form
{
    readonly WebView2 _web = new() { Dock = DockStyle.Fill };
    readonly string _startFile;
    public string SelfTest, SelfTestPdf;
    bool _dirty, _closing;

    public MainForm(string startFile)
    {
        _startFile = startFile;
        Text = "MathPad";
        Width = 1400;
        Height = 900;
        StartPosition = FormStartPosition.CenterScreen;
        WindowState = FormWindowState.Maximized;
        var ico = Path.Combine(AppContext.BaseDirectory, "wwwroot", "icon.ico");
        if (File.Exists(ico)) Icon = new Icon(ico);
        Controls.Add(_web);
        Load += async (_, _) => await InitAsync();
        FormClosing += OnClosing;
    }

    async Task InitAsync()
    {
        var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MathPad", "WebView2");
        var env = await CoreWebView2Environment.CreateAsync(null, data);
        await _web.EnsureCoreWebView2Async(env);
        var core = _web.CoreWebView2;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;
        core.Settings.IsZoomControlEnabled = false;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.SetVirtualHostNameToFolderMapping("app.mathpad", Path.Combine(AppContext.BaseDirectory, "wwwroot"),
            CoreWebView2HostResourceAccessKind.Allow);
        core.WebMessageReceived += OnMessage;
        core.NavigationCompleted += async (_, _) =>
        {
            if (SelfTest is not null) { await RunSelfTest(); return; }
            if (!string.IsNullOrEmpty(_startFile) && File.Exists(_startFile))
{ AddRecent(_startFile); Post("openFile", ReadDocument(_startFile)); }
        };
        core.Navigate("https://app.mathpad/index.html");
    }

    // MathPad.exe --selftest salida.txt: escribe una hoja, calcula y guarda lo que muestra.
    async Task RunSelfTest()
    {
        const string js = """
            window.__st = null; (async () => {
              sheet.newDoc();
              sheet.crosshair = { x: 38, y: 38 };
              const ed = () => sheet.editing.editor;
              sheet.command('math'); for (const c of 'b') ed().insertChar(c); ed().insertOp(':='); for (const c of '30cm') ed().insertChar(c); sheet.finishEditing(true);
              sheet.command('math'); for (const c of 'b') ed().insertChar(c); ed().evaluate(); sheet.finishEditing(true);
              await new Promise(r => setTimeout(r, 1500));
              window.__st = sheet.regions.map(r => r.el.textContent).join(' | ');
            })().catch(e => window.__st = 'ERROR ' + e.message)
            """;
        string result;
        try
        {
            await Task.Delay(800);
            await _web.CoreWebView2.ExecuteScriptAsync(js);
            result = "null";
            for (int i = 0; i < 40 && result == "null"; i++)
            {
                await Task.Delay(250);
                result = await _web.CoreWebView2.ExecuteScriptAsync("window.__st");
            }
        }
        catch (Exception e) { result = "ERROR " + e.Message; }
        if (SelfTestPdf is not null)
        {
            await _web.CoreWebView2.ExecuteScriptAsync("sheet.setPrintMode(true)");
            var s = _web.CoreWebView2.Environment.CreatePrintSettings();
            s.ShouldPrintBackgrounds = true;
            s.ShouldPrintHeaderAndFooter = false;
            s.MarginTop = s.MarginBottom = s.MarginLeft = s.MarginRight = 0;
            s.PageWidth = 8.27;
            s.PageHeight = 11.69;
            result += await _web.CoreWebView2.PrintToPdfAsync(SelfTestPdf, s) ? " | pdf ok" : " | pdf ERROR";
        }
        File.WriteAllText(SelfTest, result);
        _closing = true;
        Close();
    }

    void Post(string cmd, JsonNode data)
    {
        var msg = new JsonObject { ["cmd"] = cmd, ["data"] = data };
        _web.CoreWebView2.PostWebMessageAsJson(msg.ToJsonString());
    }

    void Reply(JsonNode id, bool ok, string dataJson)
    {
        var sb = new StringBuilder();
        sb.Append("{\"id\":").Append(id?.ToJsonString() ?? "null")
          .Append(",\"ok\":").Append(ok ? "true" : "false")
          .Append(",\"data\":").Append(string.IsNullOrEmpty(dataJson) ? "null" : dataJson).Append('}');
        _web.CoreWebView2.PostWebMessageAsJson(sb.ToString());
    }

    async void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        JsonNode msg = JsonNode.Parse(e.WebMessageAsJson);
        var id = msg["id"]?.DeepClone();
        var cmd = (string)msg["cmd"];
        var data = msg["data"];
        try
        {
            string result = cmd switch
            {
                "calc" => Engine.Calculate(data.ToJsonString()),
                "open" => Open(),
                "save" => Save(data),
                "export" => Export(data),
                "saveBinary" => SaveBinary(data),
                "fonts" => Fonts(),
                "recent" => Recent(),
                "openPath" => OpenPath(data),
                "listTemplates" => ListTemplates(),
                "saveTemplate" => SaveTemplate(data),
                "deleteTemplate" => DeleteTemplate(data),
                "pdf" => await Pdf(data),
                "print" => Print(),
                "state" => State(data),
                "close" => CloseNow(),
                "openUrl" => OpenUrl(data),
                "pickExcel" => PickExcel(),
                "readExcel" => ExcelIO.Read((string)data).ToJsonString(),
                "writeExcel" => WriteExcel(data),
                _ => throw new InvalidOperationException("Comando desconocido: " + cmd)
            };
            Reply(id, true, result);
        }
        catch (Exception ex)
        {
            Reply(id, false, JsonValue.Create(ex.Message).ToJsonString());
        }
    }

    static JsonObject ReadDocument(string path)
    {
        var o = new JsonObject { ["path"] = path, ["name"] = Path.GetFileName(path) };
        if (Path.GetExtension(path).Equals(".mcdx", StringComparison.OrdinalIgnoreCase))
        {
            using var fs = File.OpenRead(path);
            var m = McdxReader.Read(fs);
            o["mcdx"] = m["mcdx"]?.DeepClone();
            o["parts"] = m["parts"]?.DeepClone();
            o["calc"] = m["calc"]?.DeepClone();
            o["path"] = null;
        }
        else
            o["content"] = File.ReadAllText(path, Encoding.UTF8);
        return o;
    }

    string Open()
    {
        using var d = new OpenFileDialog
        {
            Filter = "Hojas (*.mpad;*.mcdx;*.cpd)|*.mpad;*.mcdx;*.cpd|Hojas MathPad (*.mpad)|*.mpad|Mathcad Prime (*.mcdx)|*.mcdx|Calcpad (*.cpd)|*.cpd|Todos los archivos|*.*"
        };
        if (d.ShowDialog(this) != DialogResult.OK) return null;
        AddRecent(d.FileName);
        return ReadDocument(d.FileName).ToJsonString();
    }

    string Save(JsonNode data)
    {
        var path = (string)data["path"];
        if (string.IsNullOrEmpty(path) || (bool?)data["saveAs"] == true)
        {
            using var d = new SaveFileDialog
            {
                Filter = "Hojas MathPad (*.mpad)|*.mpad",
                FileName = (string)data["suggested"] ?? "Hoja1.mpad",
                AddExtension = true
            };
            if (d.ShowDialog(this) != DialogResult.OK) return null;
            path = d.FileName;
        }
        File.WriteAllText(path, (string)data["content"], new UTF8Encoding(false));
        AddRecent(path);
        return new JsonObject { ["path"] = path, ["name"] = Path.GetFileName(path) }.ToJsonString();
    }

    string Export(JsonNode data)
    {
        var ext = (string)data["ext"] ?? "cpd";
        using var d = new SaveFileDialog
        {
            Filter = ext == "cpd" ? "Calcpad (*.cpd)|*.cpd" : $"*.{ext}|*.{ext}",
            FileName = (string)data["suggested"],
            AddExtension = true
        };
        if (d.ShowDialog(this) != DialogResult.OK) return null;
        File.WriteAllText(d.FileName, (string)data["content"], new UTF8Encoding(false));
        return JsonValue.Create(d.FileName).ToJsonString();
    }

    static string Fonts()
    {
        using var fc = new System.Drawing.Text.InstalledFontCollection();
        var arr = new JsonArray();
        foreach (var f in fc.Families) arr.Add(f.Name);
        return arr.ToJsonString();
    }

    // Archivos recientes (los 10 últimos), en %LOCALAPPDATA%/MathPad/recientes.txt
    static string RecentFile => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MathPad", "recientes.txt");

    static List<string> RecentList() =>
        File.Exists(RecentFile) ? File.ReadAllLines(RecentFile).Where(File.Exists).Distinct(StringComparer.OrdinalIgnoreCase).Take(10).ToList() : [];

    static void AddRecent(string path)
    {
        if (string.IsNullOrEmpty(path)) return;
        var list = RecentList();
        list.RemoveAll(p => string.Equals(p, path, StringComparison.OrdinalIgnoreCase));
        list.Insert(0, path);
        Directory.CreateDirectory(Path.GetDirectoryName(RecentFile)!);
        File.WriteAllLines(RecentFile, list.Take(10));
    }

    static string Recent()
    {
        var arr = new JsonArray();
        foreach (var p in RecentList()) arr.Add(p);
        return arr.ToJsonString();
    }

    static string OpenPath(JsonNode data)
    {
        var path = (string)data;
        if (!File.Exists(path)) throw new FileNotFoundException("El archivo ya no existe: " + path);
        AddRecent(path);
        return ReadDocument(path).ToJsonString();
    }

    // Tablas: importar / vincular / exportar libros de Excel (ExcelIO.cs)
    string PickExcel()
    {
        using var d = new OpenFileDialog { Filter = "Libros de Excel (*.xlsx;*.xlsm)|*.xlsx;*.xlsm|Todos los archivos|*.*" };
        if (d.ShowDialog(this) != DialogResult.OK) return null;
        return ExcelIO.Read(d.FileName).ToJsonString();
    }

    string WriteExcel(JsonNode data)
    {
        using var d = new SaveFileDialog { Filter = "Libro de Excel (*.xlsx)|*.xlsx", FileName = (string)data["suggested"] ?? "tabla.xlsx", AddExtension = true };
        if (d.ShowDialog(this) != DialogResult.OK) return null;
        ExcelIO.Write(d.FileName, data["rows"] as JsonArray ?? []);
        return JsonValue.Create(d.FileName).ToJsonString();
    }

    string SaveBinary(JsonNode data)
    {
        using var d = new SaveFileDialog
        {
            Filter = (string)data["filter"] ?? "Todos los archivos|*.*",
            FileName = (string)data["suggested"],
            AddExtension = true
        };
        if (d.ShowDialog(this) != DialogResult.OK) return null;
        File.WriteAllBytes(d.FileName, Convert.FromBase64String((string)data["base64"]));
        return JsonValue.Create(d.FileName).ToJsonString();
    }

    // Plantillas del usuario: Documentos\MathPad\Plantillas\*.mpad
    static string TemplatesDir()
    {
        var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "MathPad", "Plantillas");
        Directory.CreateDirectory(dir);
        return dir;
    }

    static string ListTemplates()
    {
        var arr = new JsonArray();
        foreach (var f in Directory.GetFiles(TemplatesDir(), "*.mpad").OrderBy(f => f))
            arr.Add(new JsonObject { ["name"] = Path.GetFileNameWithoutExtension(f), ["content"] = File.ReadAllText(f, Encoding.UTF8) });
        return arr.ToJsonString();
    }

    static string SaveTemplate(JsonNode data)
    {
        var name = string.Concat(((string)data["name"] ?? "Plantilla").Split(Path.GetInvalidFileNameChars()));
        File.WriteAllText(Path.Combine(TemplatesDir(), name + ".mpad"), (string)data["content"], new UTF8Encoding(false));
        return null;
    }

    static string DeleteTemplate(JsonNode data)
    {
        var name = string.Concat(((string)data["name"] ?? "").Split(Path.GetInvalidFileNameChars()));
        var f = Path.Combine(TemplatesDir(), name + ".mpad");
        if (File.Exists(f)) File.Delete(f);
        return null;
    }

    async Task<string> Pdf(JsonNode data)
    {
        using var d = new SaveFileDialog
        {
            Filter = "PDF (*.pdf)|*.pdf",
            FileName = (string)data?["suggested"] ?? "Hoja1.pdf",
            AddExtension = true
        };
        if (d.ShowDialog(this) != DialogResult.OK) return null;
        var s = _web.CoreWebView2.Environment.CreatePrintSettings();
        s.ShouldPrintBackgrounds = true;
        s.ShouldPrintHeaderAndFooter = false;
        s.MarginTop = s.MarginBottom = s.MarginLeft = s.MarginRight = 0;
        s.PageWidth = (double?)data?["widthIn"] ?? 8.27;
        s.PageHeight = (double?)data?["heightIn"] ?? 11.69;
        var ok = await _web.CoreWebView2.PrintToPdfAsync(d.FileName, s);
        if (!ok) throw new IOException("No se pudo crear el PDF.");
        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(d.FileName) { UseShellExecute = true });
        return JsonValue.Create(d.FileName).ToJsonString();
    }

    string Print()
    {
        _web.CoreWebView2.ShowPrintUI(CoreWebView2PrintDialogKind.Browser);
        return null;
    }

    string State(JsonNode data)
    {
        _dirty = (bool?)data["dirty"] ?? false;
        Text = ((string)data["title"] ?? "Sin título") + (_dirty ? " *" : "") + " — MathPad";
        return null;
    }

    string CloseNow()
    {
        _closing = true;
        BeginInvoke(Close);
        return null;
    }

    static string OpenUrl(JsonNode data)
    {
        var url = (string)data;
        if (url is not null && url.StartsWith("https://", StringComparison.Ordinal))
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(url) { UseShellExecute = true });
        return null;
    }

    void OnClosing(object sender, FormClosingEventArgs e)
    {
        if (_closing || !_dirty || _web.CoreWebView2 is null) return;
        var r = MessageBox.Show(this, "¿Guardar los cambios de la hoja antes de cerrar?", "MathPad",
            MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
        if (r == DialogResult.No) return;
        e.Cancel = true;
        if (r == DialogResult.Yes) Post("saveAndClose", null);
    }
}
