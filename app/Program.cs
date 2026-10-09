namespace MathPad;

static class Program
{
    [STAThread]
    static void Main(string[] args)
    {
        var serve = Array.IndexOf(args, "--serve");
        if (serve >= 0)
        {
            var port = serve + 1 < args.Length && int.TryParse(args[serve + 1], out var p) ? p : 8095;
            var r = Array.IndexOf(args, "--root");
            var root = r >= 0 && r + 1 < args.Length ? args[r + 1] : Path.Combine(AppContext.BaseDirectory, "wwwroot");
            DevServer.Run(port, root);
            return;
        }
        ApplicationConfiguration.Initialize();
        var st = Array.IndexOf(args, "--selftest");
        var file = st >= 0 ? null : args.FirstOrDefault(a => !a.StartsWith("--"));
        var form = new MainForm(file);
        if (st >= 0) form.SelfTest = args[st + 1];
        var pdf = Array.IndexOf(args, "--pdf");
        if (pdf >= 0) form.SelfTestPdf = args[pdf + 1];
        Application.Run(form);
    }
}
