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
        var file = args.FirstOrDefault(a => !a.StartsWith("--"));
        Application.Run(new MainForm(file));
    }
}
