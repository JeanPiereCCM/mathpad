using System.Net;
using System.Text;

namespace MathPad;

// Modo de desarrollo: sirve la interfaz y el motor por HTTP local (MathPad.exe --serve 8095 --root carpeta).
static class DevServer
{
    public static void Run(int port, string root)
    {
        var listener = new HttpListener();
        listener.Prefixes.Add($"http://localhost:{port}/");
        listener.Start();
        while (true)
        {
            var ctx = listener.GetContext();
            Task.Run(() =>
            {
                try { Handle(ctx, root); }
                catch (Exception e)
                {
                    try
                    {
                        ctx.Response.StatusCode = 500;
                        Write(ctx, Encoding.UTF8.GetBytes(e.Message), "text/plain");
                    }
                    catch { try { ctx.Response.Abort(); } catch { } }
                }
            });
        }
    }

    static void Handle(HttpListenerContext ctx, string root)
    {
        var path = ctx.Request.Url!.AbsolutePath;
        if (path == "/api/calc" && ctx.Request.HttpMethod == "POST")
        {
            using var r = new StreamReader(ctx.Request.InputStream, Encoding.UTF8);
            Write(ctx, Encoding.UTF8.GetBytes(Engine.Calculate(r.ReadToEnd())), "application/json");
            return;
        }
        if (path == "/api/mcdx")
        {
            using var ms = new MemoryStream();
            var local = ctx.Request.QueryString["path"];
            if (local is not null) using (var f = File.OpenRead(local)) f.CopyTo(ms);
            else ctx.Request.InputStream.CopyTo(ms);
            ms.Position = 0;
            Write(ctx, Encoding.UTF8.GetBytes(McdxReader.Read(ms).ToJsonString()), "application/json");
            return;
        }
        if (path == "/api/excel")
        {
            // solo desarrollo: lee (GET) o escribe (POST, filas en JSON) un libro .xlsx para probar las tablas
            var xl = ctx.Request.QueryString["path"];
            if (ctx.Request.HttpMethod == "POST")
            {
                using var r = new StreamReader(ctx.Request.InputStream, Encoding.UTF8);
                ExcelIO.Write(xl, System.Text.Json.Nodes.JsonNode.Parse(r.ReadToEnd()) as System.Text.Json.Nodes.JsonArray ?? []);
                Write(ctx, Encoding.UTF8.GetBytes("ok"), "text/plain");
            }
            else Write(ctx, Encoding.UTF8.GetBytes(ExcelIO.Read(xl).ToJsonString()), "application/json");
            return;
        }
        if (path == "/api/save" && ctx.Request.HttpMethod == "POST")
        {
            // solo desarrollo: guarda el cuerpo en la ruta indicada (para probar exportaciones)
            var target = ctx.Request.QueryString["path"];
            using (var f = File.Create(target)) ctx.Request.InputStream.CopyTo(f);
            Write(ctx, Encoding.UTF8.GetBytes("ok"), "text/plain");
            return;
        }
        if (path == "/") path = "/index.html";
        var file = Path.GetFullPath(Path.Combine(root, Uri.UnescapeDataString(path.TrimStart('/'))));
        if (!file.StartsWith(Path.GetFullPath(root), StringComparison.OrdinalIgnoreCase) || !File.Exists(file))
        {
            ctx.Response.StatusCode = 404;
            ctx.Response.Close();
            return;
        }
        ctx.Response.Headers["Cache-Control"] = "no-store";
        Write(ctx, File.ReadAllBytes(file), Mime(file));
    }

    static void Write(HttpListenerContext ctx, byte[] data, string type)
    {
        ctx.Response.ContentType = type;
        ctx.Response.ContentLength64 = data.Length;
        ctx.Response.OutputStream.Write(data);
        ctx.Response.Close();
    }

    static string Mime(string f) => Path.GetExtension(f).ToLowerInvariant() switch
    {
        ".html" => "text/html; charset=utf-8",
        ".js" => "text/javascript; charset=utf-8",
        ".css" => "text/css; charset=utf-8",
        ".svg" => "image/svg+xml",
        ".png" => "image/png",
        ".woff2" => "font/woff2",
        ".json" => "application/json",
        _ => "application/octet-stream"
    };
}
