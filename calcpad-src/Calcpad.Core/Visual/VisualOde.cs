using System;
using System.Collections.Generic;

namespace Calcpad.Core
{
    // rkfixed / Rkadapt de Mathcad: integra y' = D(x, y) y deja la tabla [x, y1, y2…] en una variable.
    public static class VisualOde
    {
        internal static void Run(MathParser parser, VisualItem item, VisualOutput o)
        {
            var a = item.Ode ?? throw new MathParserException("Faltan los datos de la ecuación diferencial.");
            RealValue Scalar(string expr)
            {
                parser.Parse(expr);
                parser.Calculate(true);
                return (RealValue)parser.ScalarResult().AsReal();
            }
            var x1 = Scalar(a.X1);
            var x2 = Scalar(a.X2);
            var n = (int)Math.Round(Scalar(a.N).D);
            if (n < 1 || n > 1_000_000) throw new MathParserException("El número de puntos debe estar entre 1 y 1 000 000.");

            parser.Parse(a.Y0);
            parser.Calculate(true);
            var y = parser.ResultAsReals();
            var m = y.Length;

            // la derivada: D(qOdeX; qOdeY)
            parser.SetVariable("qOdeX", x1);
            parser.GetVariableRef("qOdeY").Assign(m == 1 ? y[0] : new Vector((RealValue[])y.Clone()));
            parser.Parse($"{a.Fn}(qOdeX; qOdeY)");
            var fid = parser.WriteEquationToCache(true);

            RealValue[] D(RealValue x, RealValue[] yy)
            {
                parser.SetVariable("qOdeX", x);
                parser.GetVariableRef("qOdeY").Assign(m == 1 ? yy[0] : new Vector((RealValue[])yy.Clone()));
                parser.ReadEquationFromCache(fid);
                parser.Calculate(true, fid);
                var r = parser.ResultAsReals();
                if (r.Length != m) throw new MathParserException($"{a.Fn} debe devolver {m} valor(es), uno por cada incógnita.");
                return r;
            }

            static RealValue[] Add(RealValue[] u, RealValue[] k, RealValue h, double f)
            {
                var r = new RealValue[u.Length];
                for (int i = 0; i < u.Length; ++i) r[i] = u[i] + k[i] * h * f;
                return r;
            }

            var dx = (x2 - x1) * (1.0 / n);
            var rows = new List<(RealValue x, RealValue[] y)> { (x1, y) };
            var adaptive = string.Equals(a.Method, "rkadapt", StringComparison.OrdinalIgnoreCase);
            for (int s = 0; s < n; ++s)
            {
                var x = x1 + dx * s;
                var sub = adaptive ? 8 : 1;          // Rkadapt: pasos internos más finos entre puntos de salida
                var h = dx * (1.0 / sub);
                for (int q = 0; q < sub; ++q)
                {
                    var k1 = D(x, y);
                    var k2 = D(x + h * 0.5, Add(y, k1, h, 0.5));
                    var k3 = D(x + h * 0.5, Add(y, k2, h, 0.5));
                    var k4 = D(x + h, Add(y, k3, h, 1));
                    var ny = new RealValue[m];
                    for (int i = 0; i < m; ++i)
                        ny[i] = y[i] + (k1[i] + k2[i] * 2 + k3[i] * 2 + k4[i]) * h * (1.0 / 6);
                    y = ny;
                    x = x + h;
                }
                rows.Add((x1 + dx * (s + 1), y));
            }

            var mat = new Matrix(rows.Count, m + 1);
            for (int i = 0; i < rows.Count; ++i)
            {
                mat[i, 0] = rows[i].x;
                for (int j = 0; j < m; ++j) mat[i, j + 1] = rows[i].y[j];
            }
            parser.GetVariableRef(item.Id).Assign(mat);
            o.Kind = "none";
        }
    }

    public sealed class VisualOdeData
    {
        public string Y0 { get; set; }
        public string X1 { get; set; }
        public string X2 { get; set; }
        public string N { get; set; }
        public string Fn { get; set; }
        public string Method { get; set; } = "rkfixed";
    }

    public partial class MathParser
    {
        internal RealValue[] ResultAsReals()
        {
            if (_result is IScalarValue s) return [s.AsReal()];
            if (_result is Vector v)
            {
                var a = new RealValue[v.Length];
                for (int i = 0; i < a.Length; ++i) a[i] = v[i];
                return a;
            }
            if (_result is Matrix mt && (mt.ColCount == 1 || mt.RowCount == 1))
            {
                var a = new RealValue[mt.RowCount * mt.ColCount];
                for (int i = 0; i < a.Length; ++i) a[i] = mt.ColCount == 1 ? mt[i, 0] : mt[0, i];
                return a;
            }
            throw new MathParserException("Se esperaba un número o un vector.");
        }
    }
}
