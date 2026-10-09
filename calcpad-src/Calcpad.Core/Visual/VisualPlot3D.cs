using System;
using System.Collections.Generic;
using System.Globalization;

namespace Calcpad.Core
{
    // Gráficos 3D y de contorno: z = f(x, y) muestreada en una malla, o una matriz ya calculada.
    public static class VisualPlot3D
    {
        internal static void Run(MathParser parser, VisualItem item, VisualOutput o, int index)
        {
            var g = item.Grid ?? throw new MathParserException("Faltan los datos del gráfico 3D.");
            o.Kind = "plot3d";
            if (string.IsNullOrWhiteSpace(g.X) || string.IsNullOrWhiteSpace(g.Y))
            {
                // una matriz: z(i, j) con x = columna, y = fila
                parser.Parse(g.Z);
                parser.Calculate(true);
                var tbl = parser.ResultTable();
                int rows = tbl.Count, cols = rows > 0 ? tbl[0].Length : 0;
                Fill(o, tbl, Seq(cols), Seq(rows));
                return;
            }
            var fn = "qP3Fn" + index.ToString(CultureInfo.InvariantCulture);
            parser.Parse($"{fn}({g.X}; {g.Y}) = {g.Z}");
            parser.Calculate(false);
            double Num(string expr)
            {
                parser.Parse(expr);
                parser.Calculate(true);
                return parser.ScalarResult().Re;
            }
            double x0 = Num(g.XMin), x1 = Num(g.XMax), y0 = Num(g.YMin), y1 = Num(g.YMax);
            int n = Math.Clamp(g.N, 4, 120);
            var xs = new double[n];
            var ys = new double[n];
            for (int i = 0; i < n; ++i) { xs[i] = x0 + (x1 - x0) * i / (n - 1); ys[i] = y0 + (y1 - y0) * i / (n - 1); }
            parser.SetVariable("qP3X", 0);
            parser.SetVariable("qP3Y", 0);
            parser.Parse($"{fn}(qP3X; qP3Y)");
            var id = parser.WriteEquationToCache(true);
            var z = new List<double[]>(n);
            for (int r = 0; r < n; ++r)
            {
                var row = new double[n];
                for (int c = 0; c < n; ++c)
                {
                    parser.SetVariable("qP3X", xs[c]);
                    parser.SetVariable("qP3Y", ys[r]);
                    try
                    {
                        parser.ReadEquationFromCache(id);
                        parser.Calculate(true, id);
                        row[c] = parser.ScalarResult().Re;
                    }
                    catch { row[c] = double.NaN; parser.ResetAfterError(); }
                }
                z.Add(row);
            }
            Fill(o, z, xs, ys);
        }

        private static double[] Seq(int n)
        {
            var a = new double[n];
            for (int i = 0; i < n; ++i) a[i] = i;
            return a;
        }

        private static void Fill(VisualOutput o, List<double[]> z, double[] xs, double[] ys)
        {
            o.Rows = z.Count;
            o.Cols = z.Count > 0 ? z[0].Length : 0;
            o.Re = new double[o.Rows * o.Cols];
            for (int r = 0; r < o.Rows; ++r)
                for (int c = 0; c < o.Cols; ++c) o.Re[r * o.Cols + c] = c < z[r].Length ? z[r][c] : double.NaN;
            o.Traces = [new VisualTrace { X = xs, Y = ys }];
        }
    }

    public sealed class VisualGridData
    {
        public string Z { get; set; }
        public string X { get; set; }
        public string Y { get; set; }
        public string XMin { get; set; }
        public string XMax { get; set; }
        public string YMin { get; set; }
        public string YMax { get; set; }
        public int N { get; set; } = 40;
    }
}
