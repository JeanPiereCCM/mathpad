using System;
using System.Collections.Generic;
using System.Linq;

namespace Calcpad.Core
{
    // Solve block (Mathcad "Given ... find/minerr/maximize/minimize"), with units.
    public sealed class VisualLine
    {
        public string Id { get; set; }
        public string Expr { get; set; }
    }

    public sealed class VisualConstraint
    {
        public string Lhs { get; set; }
        public string Rhs { get; set; }
        public string Op { get; set; } = "=";      // = < > ≤ ≥
    }

    public sealed class VisualSolverLine
    {
        public string Id { get; set; }
        public string Fn { get; set; } = "find";   // find | minerr | maximize | minimize
        public string[] Vars { get; set; }
        public string Objective { get; set; }       // maximize/minimize: function name
        public string[] Targets { get; set; }       // names to assign (one per variable, or one for the whole vector)
        public string Unit { get; set; }
        public string System { get; set; }
    }

    public static class VisualSolver
    {
        internal static void Run(MathParser parser, VisualItem item, List<VisualOutput> outputs)
        {
            foreach (var g in item.Guesses ?? [])
            {
                var o = new VisualOutput { Id = g.Id };
                try
                {
                    parser.Parse(g.Expr);
                    parser.Calculate(true);
                    parser.Fill(o);
                }
                catch (Exception e)
                {
                    o.Ok = false;
                    o.Error = e.Message;
                    parser.ResetAfterError();
                }
                outputs.Add(o);
            }
            foreach (var line in item.Solvers ?? [])
            {
                var o = new VisualOutput { Id = line.Id };
                try
                {
                    Solve(parser, item.Constraints ?? [], line, o);
                }
                catch (Exception e)
                {
                    o.Ok = false;
                    o.Error = e.Message;
                    parser.ResetAfterError();
                }
                outputs.Add(o);
            }
        }

        private sealed class Eq
        {
            internal int L, R;
            internal string Op;
            internal Unit[] Units;
            internal double[] Scale;
        }

        private static void Solve(MathParser parser, VisualConstraint[] constraints, VisualSolverLine line, VisualOutput o)
        {
            var vars = line.Vars ?? [];
            if (vars.Length == 0) throw new MathParserException("Indique las incógnitas: find(x, y…).");
            var x0 = new double[vars.Length];
            var units = new Unit[vars.Length];
            for (int j = 0; j < vars.Length; ++j)
            {
                IScalarValue v;
                try { v = parser.GetVariable(vars[j]); }
                catch { throw new MathParserException($"Falta el valor de prueba de «{vars[j]}» (defínalo arriba, en «Valores de prueba»)."); }
                x0[j] = v.Re;
                units[j] = v.Units;
            }

            var eqs = new List<Eq>();
            foreach (var c in constraints)
            {
                var e = new Eq { Op = c.Op ?? "=" };
                parser.Parse(c.Lhs);
                e.L = parser.WriteEquationToCache(true);
                parser.Parse(c.Rhs);
                e.R = parser.WriteEquationToCache(true);
                eqs.Add(e);
            }

            void Set(double[] x)
            {
                for (int j = 0; j < x.Length; ++j)
                    parser.SetVariable(vars[j], new RealValue(x[j], units[j]));
            }

            IScalarValue Eval(int id)
            {
                parser.ReadEquationFromCache(id);
                parser.Calculate(true, id);
                return parser.ScalarResult();
            }

            // restricciones vectoriales (K·r = R): un residuo por elemento
            RealValue[] EvalAll(int id)
            {
                parser.ReadEquationFromCache(id);
                parser.Calculate(true, id);
                return parser.ResultAsReals();
            }

            // residuals (scaled); inequalities only count when violated
            double[] Residuals(double[] x)
            {
                Set(x);
                var r = new List<double>();
                foreach (var e in eqs)
                {
                    var l = EvalAll(e.L);
                    var rr = EvalAll(e.R);
                    if (l.Length != rr.Length && rr.Length != 1 && l.Length != 1)
                        throw new MathParserException("Los dos lados de la restricción tienen distinto tamaño.");
                    var n = Math.Max(l.Length, rr.Length);
                    for (int k = 0; k < n; ++k)
                    {
                        var a = l[Math.Min(k, l.Length - 1)];
                        var b = rr[Math.Min(k, rr.Length - 1)];
                        var u = e.Units[k];
                        var d = InUnit(a, u) - InUnit(b, u);
                        if (e.Op is "<" or "≤") d = Math.Max(0, d);
                        else if (e.Op is ">" or "≥") d = Math.Min(0, d);
                        r.Add(d / e.Scale[k]);
                    }
                }
                return r.ToArray();
            }

            // escalas desde los valores de prueba, para que cada ecuación pese igual
            Set(x0);
            foreach (var e in eqs)
            {
                var l = EvalAll(e.L);
                var rr = EvalAll(e.R);
                var n = Math.Max(l.Length, rr.Length);
                e.Units = new Unit[n];
                e.Scale = new double[n];
                for (int k = 0; k < n; ++k)
                {
                    var a = l[Math.Min(k, l.Length - 1)];
                    var b = rr[Math.Min(k, rr.Length - 1)];
                    e.Units[k] = a.Units ?? b.Units;
                    e.Scale[k] = Math.Max(Math.Abs(InUnit(a, e.Units[k])) + Math.Abs(InUnit(b, e.Units[k])), 1e-12);
                }
            }

            double[] x;
            double resid;
            var fn = (line.Fn ?? "find").ToLowerInvariant();
            // minerr: mínimos cuadrados sin pesos, como Mathcad (con pesos cambia el óptimo)
            if (fn == "minerr") foreach (var e in eqs) Array.Fill(e.Scale, 1d);
            if (fn is "maximize" or "minimize")
            {
                if (string.IsNullOrEmpty(line.Objective)) throw new MathParserException("Use maximize(f, x…) con el nombre de la función.");
                parser.Parse($"{line.Objective}({string.Join("; ", vars)})");
                var fid = parser.WriteEquationToCache(true);
                Set(x0);
                var f0 = Math.Abs(Eval(fid).Re);
                var fs = f0 > 0 ? f0 : 1;
                var sign = fn == "maximize" ? -1 : 1;
                x = NelderMead(xx =>
                {
                    var r = Residuals(xx);
                    var pen = r.Sum(v => v * v);
                    var f = sign * Eval(fid).Re / fs;
                    return f + 1e6 * pen;
                }, x0);
                resid = Max(Residuals(x));
                if (resid > 1e-4) throw new MathParserException("No se encontró un óptimo que cumpla las restricciones.");
            }
            else
            {
                if (eqs.Count == 0) throw new MathParserException("Escriba al menos una restricción (con = lógico, Ctrl+=).");
                x = LevenbergMarquardt(Residuals, x0, out resid);
                if (fn == "find" && resid > 1e-6)
                {
                    Set(x0);
                    throw new MathParserException("No se encontró solución. Pruebe otros valores de prueba o use minerr.");
                }
            }

            // las incógnitas vuelven a sus valores de prueba; solo cambian las variables asignadas
            Set(x0);
            var sol = new RealValue[vars.Length];
            for (int j = 0; j < vars.Length; ++j)
                sol[j] = new RealValue(x[j], units[j]);

            var targets = line.Targets ?? [];
            if (targets.Length == vars.Length && targets.Length > 1)
                for (int j = 0; j < vars.Length; ++j)
                    parser.SetVariable(targets[j], sol[j]);
            else if (targets.Length == 1)
            {
                if (vars.Length == 1) parser.SetVariable(targets[0], sol[0]);
                else parser.GetVariableRef(targets[0]).Assign(new Vector(sol));
            }

            o.Kind = vars.Length == 1 ? "scalar" : "vector";
            o.Rows = vars.Length;
            o.Cols = 1;
            o.Re = x.ToArray();
            o.Im = new double[x.Length];
            o.Units = units.Select(u => u?.Text).ToArray();
            if (!string.IsNullOrWhiteSpace(line.Unit)) parser.ConvertTo(o, line.Unit, sol);
            else if (line.System is not null) parser.ToSystem(o, line.System, sol);
        }

        private static double InUnit(IScalarValue v, Unit u)
        {
            if (v.Units is null || u is null || ReferenceEquals(v.Units, u)) return v.Re;
            return v.Re * v.Units.ConvertTo(u);
        }

        private static double Max(double[] r) => r.Length == 0 ? 0 : r.Max(Math.Abs);

        private static double[] LevenbergMarquardt(Func<double[], double[]> res, double[] x0, out double resid)
        {
            int n = x0.Length;
            var x = (double[])x0.Clone();
            var r = res(x);
            double f = Dot(r, r), lambda = 1e-3;
            for (int it = 0; it < 300 && Max(r) > 1e-13; ++it)
            {
                int m = r.Length;
                var J = new double[m, n];
                for (int j = 0; j < n; ++j)
                {
                    var h = 1e-7 * Math.Max(Math.Abs(x[j]), Math.Max(Math.Abs(x0[j]), 1e-6));
                    var xp = (double[])x.Clone();
                    xp[j] += h;
                    var rp = res(xp);
                    for (int i = 0; i < m; ++i) J[i, j] = (rp[i] - r[i]) / h;
                }
                var A = new double[n, n];
                var g = new double[n];
                for (int a = 0; a < n; ++a)
                {
                    for (int b = 0; b < n; ++b)
                    {
                        double s = 0;
                        for (int i = 0; i < m; ++i) s += J[i, a] * J[i, b];
                        A[a, b] = s;
                    }
                    double t = 0;
                    for (int i = 0; i < m; ++i) t += J[i, a] * r[i];
                    g[a] = -t;
                }
                bool improved = false;
                for (int tries = 0; tries < 20 && !improved; ++tries)
                {
                    var M = (double[,])A.Clone();
                    for (int a = 0; a < n; ++a) M[a, a] += lambda * Math.Max(A[a, a], 1e-12);
                    var d = SolveLinear(M, (double[])g.Clone());
                    if (d is null) { lambda *= 10; continue; }
                    var xn = new double[n];
                    for (int a = 0; a < n; ++a) xn[a] = x[a] + d[a];
                    double[] rn;
                    try { rn = res(xn); } catch { lambda *= 10; continue; }
                    var fn = Dot(rn, rn);
                    if (fn < f && !double.IsNaN(fn))
                    {
                        x = xn; r = rn; f = fn;
                        lambda = Math.Max(lambda / 3, 1e-12);
                        improved = true;
                    }
                    else lambda *= 4;
                }
                if (!improved) break;
            }
            resid = Max(r);
            return x;
        }

        private static double Dot(double[] a, double[] b)
        {
            double s = 0;
            for (int i = 0; i < a.Length; ++i) s += a[i] * b[i];
            return s;
        }

        private static double[] SolveLinear(double[,] A, double[] b)
        {
            int n = b.Length;
            for (int k = 0; k < n; ++k)
            {
                int p = k;
                for (int i = k + 1; i < n; ++i) if (Math.Abs(A[i, k]) > Math.Abs(A[p, k])) p = i;
                if (Math.Abs(A[p, k]) < 1e-300) return null;
                if (p != k)
                {
                    for (int j = 0; j < n; ++j) (A[k, j], A[p, j]) = (A[p, j], A[k, j]);
                    (b[k], b[p]) = (b[p], b[k]);
                }
                for (int i = k + 1; i < n; ++i)
                {
                    var f = A[i, k] / A[k, k];
                    for (int j = k; j < n; ++j) A[i, j] -= f * A[k, j];
                    b[i] -= f * b[k];
                }
            }
            var x = new double[n];
            for (int i = n - 1; i >= 0; --i)
            {
                double s = b[i];
                for (int j = i + 1; j < n; ++j) s -= A[i, j] * x[j];
                x[i] = s / A[i, i];
            }
            return x;
        }

        private static double[] NelderMead(Func<double[], double> f, double[] x0)
        {
            int n = x0.Length;
            var pts = new double[n + 1][];
            var val = new double[n + 1];
            pts[0] = (double[])x0.Clone();
            for (int i = 0; i < n; ++i)
            {
                var p = (double[])x0.Clone();
                p[i] += Math.Abs(p[i]) > 1e-12 ? 0.1 * p[i] : 0.1;
                pts[i + 1] = p;
            }
            for (int i = 0; i <= n; ++i) val[i] = Safe(f, pts[i]);
            for (int it = 0; it < 4000; ++it)
            {
                var order = Enumerable.Range(0, n + 1).OrderBy(i => val[i]).ToArray();
                pts = order.Select(i => pts[i]).ToArray();
                val = order.Select(i => val[i]).ToArray();
                if (Math.Abs(val[n] - val[0]) <= 1e-14 * (Math.Abs(val[0]) + 1e-14)) break;
                var c = new double[n];
                for (int i = 0; i < n; ++i) for (int j = 0; j < n; ++j) c[j] += pts[i][j] / n;
                double[] Lerp(double t) { var p = new double[n]; for (int j = 0; j < n; ++j) p[j] = c[j] + t * (pts[n][j] - c[j]); return p; }
                var xr = Lerp(-1); var fr = Safe(f, xr);
                if (fr < val[0])
                {
                    var xe = Lerp(-2); var fe = Safe(f, xe);
                    if (fe < fr) { pts[n] = xe; val[n] = fe; } else { pts[n] = xr; val[n] = fr; }
                }
                else if (fr < val[n - 1]) { pts[n] = xr; val[n] = fr; }
                else
                {
                    var xc = Lerp(fr < val[n] ? -0.5 : 0.5); var fc = Safe(f, xc);
                    if (fc < Math.Min(fr, val[n])) { pts[n] = xc; val[n] = fc; }
                    else
                        for (int i = 1; i <= n; ++i)
                        {
                            for (int j = 0; j < n; ++j) pts[i][j] = pts[0][j] + 0.5 * (pts[i][j] - pts[0][j]);
                            val[i] = Safe(f, pts[i]);
                        }
                }
            }
            return pts[Array.IndexOf(val, val.Min())];
        }

        private static double Safe(Func<double[], double> f, double[] x)
        {
            try { var v = f(x); return double.IsNaN(v) ? double.MaxValue : v; }
            catch { return double.MaxValue; }
        }
    }
}
