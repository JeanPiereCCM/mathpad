using System;
using System.Collections.Generic;
using System.Globalization;

namespace Calcpad.Core
{
    // Visual worksheet API: evaluates regions one by one and returns raw values,
    // so a 2D editor can format results itself (Mathcad-style).
    public sealed class VisualItem
    {
        public string Id { get; set; }
        public string Type { get; set; } = "math";   // math | plot
        public string Expr { get; set; }
        public bool Si { get; set; }
        public string System { get; set; }
        public string[] Ys { get; set; }
        public string X { get; set; }
        public string XMin { get; set; }
        public string XMax { get; set; }
        public int Samples { get; set; } = 200;
        public VisualLine[] Guesses { get; set; }
        public VisualConstraint[] Constraints { get; set; }
        public VisualSolverLine[] Solvers { get; set; }
        public VisualOdeData Ode { get; set; }
        public VisualFileData File { get; set; }
        public VisualGridData Grid { get; set; }
    }

    public sealed class VisualTrace
    {
        public double[] X { get; set; }
        public double[] Y { get; set; }
        public string XUnit { get; set; }
        public string YUnit { get; set; }
        public string Error { get; set; }
    }

    public sealed class VisualOutput
    {
        public string Id { get; set; }
        public bool Ok { get; set; } = true;
        public string Error { get; set; }
        public string Kind { get; set; } = "none";   // none | scalar | vector | matrix | function | plot
        public int Rows { get; set; }
        public int Cols { get; set; }
        public double[] Re { get; set; }
        public double[] Im { get; set; }
        public string[] Units { get; set; }
        public string UnitRem { get; set; }          // resto de unidad que Mathcad añade tras la unidad escrita (m^0.5*s/kg^0.5)
        public List<VisualTrace> Traces { get; set; }
    }

    public sealed class VisualSettings
    {
        public int Degrees { get; set; } = 1;
        public bool Complex { get; set; }
        public string[] Prelude { get; set; }
        public string BaseDir { get; set; }
    }

    public static class VisualEvaluator
    {
        public static List<VisualOutput> Run(IList<VisualItem> items, VisualSettings settings)
        {
            var parser = new MathParser(new MathSettings
            {
                Decimals = 15,
                Degrees = settings.Degrees,
                IsComplex = settings.Complex
            })
            {
                IsCalculation = true,
                ShowWarnings = false
            };
            if (settings.Prelude is not null)
                foreach (var p in settings.Prelude)
                    try { parser.Parse(p); parser.Calculate(); } catch { parser.ResetAfterError(); }

            var outputs = new List<VisualOutput>(items.Count);
            var plotIndex = 0;
            foreach (var item in items)
            {
                if (item.Type == "solve")
                {
                    VisualSolver.Run(parser, item, outputs);
                    continue;
                }
                var o = new VisualOutput { Id = item.Id };
                try
                {
                    if (item.Type == "plot")
                        Plot(parser, item, o, ++plotIndex);
                    else if (item.Type == "ode")
                        VisualOde.Run(parser, item, o);
                    else if (item.Type == "plot3d")
                        VisualPlot3D.Run(parser, item, o, ++plotIndex);
                    else if (item.Type == "file")
                        VisualFiles.Run(parser, item, o, settings.BaseDir);
                    else if (!string.IsNullOrWhiteSpace(item.Expr))
                    {
                        var k = item.Expr.LastIndexOf('|');
                        // "|g": en Mathcad g es la gravedad, no el gramo de Calcpad: se convierte aparte
                        if (k > 0 && item.Expr[(k + 1)..].Trim() == "g")
                            ConvertSeparately(parser, item.Expr, k, o);
                        else
                            try
                            {
                                parser.Parse(item.Expr);
                                parser.Calculate(true);
                                parser.Fill(o);
                            }
                            catch (MathParserException) when (k > 0)
                            {
                                // Mathcad: un 0 sin unidades es compatible con cualquier unidad (matrices con ceros).
                                parser.ResetAfterError();
                                ConvertSeparately(parser, item.Expr, k, o);
                            }
                        if (item.Si || item.System is not null) parser.ToSystem(o, item.System ?? "si");
                    }
                }
                catch (Exception e)
                {
                    o.Ok = false;
                    o.Error = e.Message;
                    parser.ResetAfterError();
                }
                outputs.Add(o);
            }
            return outputs;
        }

        // Evalúa la expresión sin su unidad final y la convierte después (expr|unidad).
        private static void ConvertSeparately(MathParser parser, string expr, int k, VisualOutput o)
        {
            parser.Parse(expr[..k]);
            parser.Calculate(true);
            parser.Fill(o);
            parser.ConvertTo(o, expr[(k + 1)..]);
        }

        private static void Plot(MathParser parser, VisualItem item, VisualOutput o, int index)
        {
            o.Kind = "plot";
            o.Traces = new();
            var hasLimits = !string.IsNullOrWhiteSpace(item.XMin) && !string.IsNullOrWhiteSpace(item.XMax);
            foreach (var y in item.Ys ?? [])
            {
                var t = new VisualTrace();
                try
                {
                    if (hasLimits && !string.IsNullOrWhiteSpace(item.X))
                        SampleFunction(parser, item, y, t, index);
                    else
                        PairVectors(parser, item, y, t);
                }
                catch (Exception e)
                {
                    t.Error = e.Message;
                    parser.ResetAfterError();
                }
                o.Traces.Add(t);
            }
        }

        // y depends on a free variable x: wrap it in a temporary function so x stays local.
        private static void SampleFunction(MathParser parser, VisualItem item, string y, VisualTrace t, int index)
        {
            var fn = "qPlotFn" + index.ToString(CultureInfo.InvariantCulture);
            parser.Parse($"{fn}({item.X}) = {y}");
            parser.Calculate(false);
            parser.Parse($"qPlotA = {item.XMin}");
            parser.Calculate(false);
            parser.Parse($"qPlotB = {item.XMax}");
            parser.Calculate(false);
            var n = Math.Clamp(item.Samples, 2, 5000);
            parser.SetVariable("qPlotN", n - 1);
            var xs = new double[n];
            var ys = new double[n];
            Unit xu = null, yu = null;
            for (int k = 0; k < n; ++k)
            {
                parser.SetVariable("qPlotK", k);
                parser.Parse("qPlotA + (qPlotB - qPlotA)*qPlotK/qPlotN");
                parser.Calculate(false);
                var xv = parser.ScalarResult();
                xu ??= xv.Units;
                xs[k] = Convert(xv, xu);
                try
                {
                    parser.Parse($"{fn}(qPlotA + (qPlotB - qPlotA)*qPlotK/qPlotN)");
                    parser.Calculate(false);
                    var yv = parser.ScalarResult();
                    yu ??= yv.Units;
                    ys[k] = Convert(yv, yu);
                }
                catch
                {
                    ys[k] = double.NaN;
                    parser.ResetAfterError();
                }
            }
            t.X = xs; t.Y = ys;
            t.XUnit = xu?.Text; t.YUnit = yu?.Text;
        }

        private static void PairVectors(MathParser parser, VisualItem item, string y, VisualTrace t)
        {
            parser.Parse(y);
            parser.Calculate(true);
            var (yv, yu) = parser.Flatten();
            double[] xv;
            string xu = null;
            if (string.IsNullOrWhiteSpace(item.X))
            {
                xv = new double[yv.Length];
                for (int i = 0; i < xv.Length; ++i) xv[i] = i;
            }
            else
            {
                parser.Parse(item.X);
                parser.Calculate(true);
                (xv, xu) = parser.Flatten();
            }
            var n = Math.Min(xv.Length, yv.Length);
            t.X = xv[..n]; t.Y = yv[..n];
            t.XUnit = xu; t.YUnit = yu;
        }

        private static double Convert(IScalarValue v, Unit target)
        {
            if (v.Units is null || target is null || ReferenceEquals(v.Units, target))
                return v.Re;
            return v.Re * v.Units.ConvertTo(target);
        }
    }

    public partial class MathParser
    {
        public bool IsFunctionDefinition => _functionDefinitionIndex >= 0;

        internal void ResetAfterError()
        {
            _isSolver = 0;
            IsPlotting = false;
            ResetStack();
        }

        internal IScalarValue ScalarResult() => _result as IScalarValue ?? throw new MathParserException("Scalar expected.");

        private static double InUnit(RealValue e, Unit u) =>
            u is null || e.Units is null || ReferenceEquals(e.Units, u) ? e.D : e.D * e.Units.ConvertTo(u);

        internal (double[] values, string unit) Flatten()
        {
            if (_result is IScalarValue s)
                return ([s.Re], s.Units?.Text);
            if (_result is Vector v)
            {
                var a = new double[v.Length];
                Unit u = null;
                for (int i = 0; i < a.Length; ++i)
                {
                    var e = v[i];
                    u ??= e.Units;
                    a[i] = InUnit(e, u);
                }
                return (a, u?.Text);
            }
            if (_result is Matrix m)
            {
                var a = new double[m.RowCount * m.ColCount];
                Unit u = null;
                for (int i = 0, k = 0; i < m.RowCount; ++i)
                    for (int j = 0; j < m.ColCount; ++j, ++k)
                    {
                        var e = m[i, j];
                        u ??= e.Units;
                        a[k] = InUnit(e, u);
                    }
                return (a, u?.Text);
            }
            return ([], null);
        }

        // Results in SI, like Mathcad when no unit is typed after the result.
        internal void ToSystem(VisualOutput o, string system, IList<RealValue> vals = null)
        {
            if (o.Units is null) return;
            for (int k = 0; k < o.Units.Length; ++k)
            {
                var u = vals is null ? UnitAt(k) : vals[k].Units;
                var text = u?.SystemText(system);
                if (text is null || text == u.Text) continue;
                Unit target;
                try { target = UnitsParser.Parse(text, _units, IsUs); }
                catch { continue; }
                var f = u.ConvertTo(target);
                o.Re[k] *= f;
                if (o.Im is not null) o.Im[k] *= f;
                o.Units[k] = target.Text;
            }
        }

        // Mathcad: "g" como unidad es la gravedad (9.80665 m/s²); el gramo es "gm"
        private Unit ParseTargetUnit(string unitText)
        {
            var t = unitText.Trim();
            if (t == "g")
            {
                var u = 9.80665 * UnitsParser.Parse("m/s^2", _units, IsUs);
                u.Text = "g";
                return u;
            }
            return UnitsParser.Parse(t, _units, IsUs);
        }

        internal void ConvertTo(VisualOutput o, string unitText, IList<RealValue> vals = null)
        {
            var target = ParseTargetUnit(unitText);
            for (int k = 0; k < (o.Units?.Length ?? 0); ++k)
            {
                var u = vals is null ? UnitAt(k) : vals[k].Units;
                if (u is null && target.IsAngle)
                {
                    // Mathcad: un número sin unidades es un ángulo en radianes.
                    var f = UnitsParser.Parse("rad", _units, IsUs).ConvertTo(target);
                    o.Re[k] *= f;
                    if (o.Im is not null) o.Im[k] *= f;
                }
                else if (u is null && target.IsDimensionless)
                {
                    var f = 1 / target.GetDimensionlessFactor();
                    o.Re[k] *= f;
                    if (o.Im is not null) o.Im[k] *= f;
                }
                else if (u is null)
                {
                    if (o.Re[k] != 0) throw new MathParserException($"The calculated units \"unitless\" are inconsistent with the target units \"{unitText}\".");
                }
                else
                {
                    // Mathcad completa la unidad: un momento mostrado en "tonnef" sale en tonnef·m
                    string rem = null;
                    var t = Unit.IsConsistent(u, target) ? target : RadianFree(u, target, unitText) ?? CompleteUnit(u, target, out rem)
                        ?? throw new MathParserException($"The calculated units \"{u.Text}\" are inconsistent with the target units \"{unitText}\".");
                    var f = u.ConvertTo(t);
                    o.Re[k] *= f;
                    if (o.Im is not null) o.Im[k] *= f;
                    o.Units[k] = t.Text;
                    if (rem is not null) o.UnitRem = rem;
                    continue;
                }
                o.Units[k] = target.Text;
            }
        }

        // Mathcad: el radián vale 1. "|rad/s" sobre un valor en 1/s (o "|1/s" sobre rad/s) convierte
        // quitando el radián y conserva el rótulo pedido.
        private Unit RadianFree(Unit u, Unit target, string unitText)
        {
            if (!unitText.Contains("rad")) return null;
            var rad = UnitsParser.Parse("rad", _units, IsUs);
            foreach (var t in new[] { Unit.Divide(target, rad, out _, false), Unit.Multiply(target, rad, out _, false) })
            {
                if (t is null || !Unit.IsConsistent(u, t)) continue;
                var r = new Unit(t) { Text = unitText.Trim() };
                return r;
            }
            return null;
        }

        private Unit CompleteUnit(Unit u, Unit target, out string remainder)
        {
            remainder = null;
            try
            {
                var rem = Unit.Divide(u, target, out _, true);
                if (rem is null) return null;
                var remText = rem.SystemText("si");
                var remSi = remText is null ? rem : UnitsParser.Parse(remText, _units, IsUs);
                var full = Unit.Multiply(target, remSi, out _, true);
                if (full is null || !Unit.IsConsistent(u, full)) return null;
                remainder = remSi.Text;
                return full;
            }
            catch { return null; }
        }

        private Unit UnitAt(int k) => _result switch
        {
            IScalarValue s => s.Units,
            Vector v => v[k].Units,
            Matrix m => m[k / m.ColCount, k % m.ColCount].Units,
            _ => null
        };

        internal void Fill(VisualOutput o)
        {
            if (IsFunctionDefinition)
            {
                o.Kind = "function";
                return;
            }
            if (_result is IScalarValue s)
            {
                o.Kind = "scalar";
                o.Rows = o.Cols = 1;
                o.Re = [s.Re];
                o.Im = [s.Im];
                o.Units = [s.Units?.Text];
            }
            else if (_result is Vector v)
            {
                o.Kind = "vector";
                o.Rows = v.Length;
                o.Cols = 1;
                o.Re = new double[v.Length];
                o.Im = new double[v.Length];
                o.Units = new string[v.Length];
                for (int i = 0; i < v.Length; ++i)
                {
                    var e = v[i];
                    o.Re[i] = e.D;
                    o.Units[i] = e.Units?.Text;
                }
            }
            else if (_result is Matrix m)
            {
                o.Kind = "matrix";
                o.Rows = m.RowCount;
                o.Cols = m.ColCount;
                var n = m.RowCount * m.ColCount;
                o.Re = new double[n];
                o.Im = new double[n];
                o.Units = new string[n];
                for (int i = 0, k = 0; i < m.RowCount; ++i)
                    for (int j = 0; j < m.ColCount; ++j, ++k)
                    {
                        var e = m[i, j];
                        o.Re[k] = e.D;
                        o.Units[k] = e.Units?.Text;
                    }
            }
        }
    }
}
