using System;
using System.Linq;

namespace Calcpad.Core
{
    // Autovalores y autovectores de matrices reales NO simétricas (p. ej. K⁻¹·M en análisis modal).
    // Reducción a Hessenberg + QR con desplazamientos (orthes + hqr2), adaptado de JAMA (dominio público).
    internal static class GeneralEigen
    {
        internal static void Solve(double[,] A, out double[] d, out double[] e, out double[,] V)
        {
            int n = A.GetLength(0);
            var H = (double[,])A.Clone();
            V = new double[n, n];
            d = new double[n];
            e = new double[n];
            Orthes(n, H, V);
            Hqr2(n, H, V, d, e);
        }

        private static void Orthes(int n, double[,] H, double[,] V)
        {
            int low = 0, high = n - 1;
            var ort = new double[n];
            for (int m = low + 1; m <= high - 1; m++)
            {
                double scale = 0.0;
                for (int i = m; i <= high; i++) scale += Math.Abs(H[i, m - 1]);
                if (scale != 0.0)
                {
                    double h = 0.0;
                    for (int i = high; i >= m; i--) { ort[i] = H[i, m - 1] / scale; h += ort[i] * ort[i]; }
                    double g = Math.Sqrt(h);
                    if (ort[m] > 0) g = -g;
                    h -= ort[m] * g;
                    ort[m] -= g;
                    for (int j = m; j < n; j++)
                    {
                        double f = 0.0;
                        for (int i = high; i >= m; i--) f += ort[i] * H[i, j];
                        f /= h;
                        for (int i = m; i <= high; i++) H[i, j] -= f * ort[i];
                    }
                    for (int i = 0; i <= high; i++)
                    {
                        double f = 0.0;
                        for (int j = high; j >= m; j--) f += ort[j] * H[i, j];
                        f /= h;
                        for (int j = m; j <= high; j++) H[i, j] -= f * ort[j];
                    }
                    ort[m] = scale * ort[m];
                    H[m, m - 1] = scale * g;
                }
            }
            for (int i = 0; i < n; i++) for (int j = 0; j < n; j++) V[i, j] = i == j ? 1.0 : 0.0;
            for (int m = high - 1; m >= low + 1; m--)
            {
                if (H[m, m - 1] != 0.0)
                {
                    for (int i = m + 1; i <= high; i++) ort[i] = H[i, m - 1];
                    for (int j = m; j <= high; j++)
                    {
                        double g = 0.0;
                        for (int i = m; i <= high; i++) g += ort[i] * V[i, j];
                        g = g / ort[m] / H[m, m - 1];
                        for (int i = m; i <= high; i++) V[i, j] += g * ort[i];
                    }
                }
            }
        }

        private static void Cdiv(double xr, double xi, double yr, double yi, out double cr, out double ci)
        {
            double r, dd;
            if (Math.Abs(yr) > Math.Abs(yi)) { r = yi / yr; dd = yr + r * yi; cr = (xr + r * xi) / dd; ci = (xi - r * xr) / dd; }
            else { r = yr / yi; dd = yi + r * yr; cr = (r * xr + xi) / dd; ci = (r * xi - xr) / dd; }
        }

        private static void Hqr2(int nn, double[,] H, double[,] V, double[] d, double[] e)
        {
            int n = nn - 1, low = 0, high = nn - 1;
            double eps = Math.Pow(2.0, -52.0), exshift = 0.0;
            double p = 0, q = 0, r = 0, s = 0, z = 0, t, w, x, y;
            double norm = 0.0;
            for (int i = 0; i < nn; i++)
                for (int j = Math.Max(i - 1, 0); j < nn; j++) norm += Math.Abs(H[i, j]);
            int iter = 0;
            while (n >= low)
            {
                int l = n;
                while (l > low)
                {
                    s = Math.Abs(H[l - 1, l - 1]) + Math.Abs(H[l, l]);
                    if (s == 0.0) s = norm;
                    if (Math.Abs(H[l, l - 1]) < eps * s) break;
                    l--;
                }
                if (l == n)
                {
                    H[n, n] += exshift; d[n] = H[n, n]; e[n] = 0.0; n--; iter = 0;
                }
                else if (l == n - 1)
                {
                    w = H[n, n - 1] * H[n - 1, n];
                    p = (H[n - 1, n - 1] - H[n, n]) / 2.0;
                    q = p * p + w;
                    z = Math.Sqrt(Math.Abs(q));
                    H[n, n] += exshift;
                    H[n - 1, n - 1] += exshift;
                    x = H[n, n];
                    if (q >= 0)
                    {
                        z = p >= 0 ? p + z : p - z;
                        d[n - 1] = x + z;
                        d[n] = d[n - 1];
                        if (z != 0.0) d[n] = x - w / z;
                        e[n - 1] = 0.0; e[n] = 0.0;
                        x = H[n, n - 1];
                        s = Math.Abs(x) + Math.Abs(z);
                        p = x / s; q = z / s;
                        r = Math.Sqrt(p * p + q * q);
                        p /= r; q /= r;
                        for (int j = n - 1; j < nn; j++) { z = H[n - 1, j]; H[n - 1, j] = q * z + p * H[n, j]; H[n, j] = q * H[n, j] - p * z; }
                        for (int i = 0; i <= n; i++) { z = H[i, n - 1]; H[i, n - 1] = q * z + p * H[i, n]; H[i, n] = q * H[i, n] - p * z; }
                        for (int i = low; i <= high; i++) { z = V[i, n - 1]; V[i, n - 1] = q * z + p * V[i, n]; V[i, n] = q * V[i, n] - p * z; }
                    }
                    else
                    {
                        d[n - 1] = x + p; d[n] = x + p; e[n - 1] = z; e[n] = -z;
                    }
                    n -= 2; iter = 0;
                }
                else
                {
                    x = H[n, n]; y = 0.0; w = 0.0;
                    if (l < n) { y = H[n - 1, n - 1]; w = H[n, n - 1] * H[n - 1, n]; }
                    if (iter == 10)
                    {
                        exshift += x;
                        for (int i = low; i <= n; i++) H[i, i] -= x;
                        s = Math.Abs(H[n, n - 1]) + Math.Abs(H[n - 1, n - 2]);
                        x = y = 0.75 * s; w = -0.4375 * s * s;
                    }
                    if (iter == 30)
                    {
                        s = (y - x) / 2.0; s = s * s + w;
                        if (s > 0)
                        {
                            s = Math.Sqrt(s); if (y < x) s = -s;
                            s = x - w / ((y - x) / 2.0 + s);
                            for (int i = low; i <= n; i++) H[i, i] -= s;
                            exshift += s; x = y = w = 0.964;
                        }
                    }
                    if (++iter > 300) throw new MathParserException("No converge el cálculo de autovalores.");
                    int m = n - 2;
                    while (m >= l)
                    {
                        z = H[m, m]; r = x - z; s = y - z;
                        p = (r * s - w) / H[m + 1, m] + H[m, m + 1];
                        q = H[m + 1, m + 1] - z - r - s;
                        r = H[m + 2, m + 1];
                        s = Math.Abs(p) + Math.Abs(q) + Math.Abs(r);
                        p /= s; q /= s; r /= s;
                        if (m == l) break;
                        if (Math.Abs(H[m, m - 1]) * (Math.Abs(q) + Math.Abs(r)) <
                            eps * (Math.Abs(p) * (Math.Abs(H[m - 1, m - 1]) + Math.Abs(z) + Math.Abs(H[m + 1, m + 1])))) break;
                        m--;
                    }
                    for (int i = m + 2; i <= n; i++) { H[i, i - 2] = 0.0; if (i > m + 2) H[i, i - 3] = 0.0; }
                    for (int k = m; k <= n - 1; k++)
                    {
                        bool notlast = k != n - 1;
                        if (k != m)
                        {
                            p = H[k, k - 1]; q = H[k + 1, k - 1]; r = notlast ? H[k + 2, k - 1] : 0.0;
                            x = Math.Abs(p) + Math.Abs(q) + Math.Abs(r);
                            if (x == 0.0) continue;
                            p /= x; q /= x; r /= x;
                        }
                        s = Math.Sqrt(p * p + q * q + r * r);
                        if (p < 0) s = -s;
                        if (s != 0)
                        {
                            if (k != m) H[k, k - 1] = -s * x;
                            else if (l != m) H[k, k - 1] = -H[k, k - 1];
                            p += s; x = p / s; y = q / s; z = r / s; q /= p; r /= p;
                            for (int j = k; j < nn; j++)
                            {
                                p = H[k, j] + q * H[k + 1, j];
                                if (notlast) { p += r * H[k + 2, j]; H[k + 2, j] -= p * z; }
                                H[k, j] -= p * x; H[k + 1, j] -= p * y;
                            }
                            for (int i = 0; i <= Math.Min(n, k + 3); i++)
                            {
                                p = x * H[i, k] + y * H[i, k + 1];
                                if (notlast) { p += z * H[i, k + 2]; H[i, k + 2] -= p * r; }
                                H[i, k] -= p; H[i, k + 1] -= p * q;
                            }
                            for (int i = low; i <= high; i++)
                            {
                                p = x * V[i, k] + y * V[i, k + 1];
                                if (notlast) { p += z * V[i, k + 2]; V[i, k + 2] -= p * r; }
                                V[i, k] -= p; V[i, k + 1] -= p * q;
                            }
                        }
                    }
                }
            }
            if (norm == 0.0) return;
            for (n = nn - 1; n >= 0; n--)
            {
                p = d[n]; q = e[n];
                if (q == 0)
                {
                    int l = n;
                    H[n, n] = 1.0;
                    for (int i = n - 1; i >= 0; i--)
                    {
                        w = H[i, i] - p; r = 0.0;
                        for (int j = l; j <= n; j++) r += H[i, j] * H[j, n];
                        if (e[i] < 0.0) { z = w; s = r; }
                        else
                        {
                            l = i;
                            if (e[i] == 0.0) H[i, n] = w != 0.0 ? -r / w : -r / (eps * norm);
                            else
                            {
                                x = H[i, i + 1]; y = H[i + 1, i];
                                q = (d[i] - p) * (d[i] - p) + e[i] * e[i];
                                t = (x * s - z * r) / q;
                                H[i, n] = t;
                                H[i + 1, n] = Math.Abs(x) > Math.Abs(z) ? (-r - w * t) / x : (-s - y * t) / z;
                            }
                            t = Math.Abs(H[i, n]);
                            if (eps * t * t > 1) for (int j = i; j <= n; j++) H[j, n] /= t;
                        }
                    }
                }
                else if (q < 0)
                {
                    int l = n - 1;
                    if (Math.Abs(H[n, n - 1]) > Math.Abs(H[n - 1, n])) { H[n - 1, n - 1] = q / H[n, n - 1]; H[n - 1, n] = -(H[n, n] - p) / H[n, n - 1]; }
                    else { Cdiv(0.0, -H[n - 1, n], H[n - 1, n - 1] - p, q, out var cr, out var ci); H[n - 1, n - 1] = cr; H[n - 1, n] = ci; }
                    H[n, n - 1] = 0.0; H[n, n] = 1.0;
                    for (int i = n - 2; i >= 0; i--)
                    {
                        double ra = 0, sa = 0, vr, vi;
                        for (int j = l; j <= n; j++) { ra += H[i, j] * H[j, n - 1]; sa += H[i, j] * H[j, n]; }
                        w = H[i, i] - p;
                        if (e[i] < 0.0) { z = w; r = ra; s = sa; }
                        else
                        {
                            l = i;
                            if (e[i] == 0)
                            {
                                Cdiv(-ra, -sa, w, q, out var cr, out var ci); H[i, n - 1] = cr; H[i, n] = ci;
                            }
                            else
                            {
                                x = H[i, i + 1]; y = H[i + 1, i];
                                vr = (d[i] - p) * (d[i] - p) + e[i] * e[i] - q * q;
                                vi = (d[i] - p) * 2.0 * q;
                                if (vr == 0.0 && vi == 0.0) vr = eps * norm * (Math.Abs(w) + Math.Abs(q) + Math.Abs(x) + Math.Abs(y) + Math.Abs(z));
                                Cdiv(x * r - z * ra + q * sa, x * s - z * sa - q * ra, vr, vi, out var cr, out var ci);
                                H[i, n - 1] = cr; H[i, n] = ci;
                                if (Math.Abs(x) > Math.Abs(z) + Math.Abs(q))
                                {
                                    H[i + 1, n - 1] = (-ra - w * H[i, n - 1] + q * H[i, n]) / x;
                                    H[i + 1, n] = (-sa - w * H[i, n] - q * H[i, n - 1]) / x;
                                }
                                else
                                {
                                    Cdiv(-r - y * H[i, n - 1], -s - y * H[i, n], z, q, out var c2r, out var c2i);
                                    H[i + 1, n - 1] = c2r; H[i + 1, n] = c2i;
                                }
                            }
                            t = Math.Max(Math.Abs(H[i, n - 1]), Math.Abs(H[i, n]));
                            if (eps * t * t > 1) for (int j = i; j <= n; j++) { H[j, n - 1] /= t; H[j, n] /= t; }
                        }
                    }
                }
            }
            for (int j = nn - 1; j >= low; j--)
                for (int i = low; i <= high; i++)
                {
                    z = 0.0;
                    for (int k = low; k <= Math.Min(j, high); k++) z += V[i, k] * H[k, j];
                    V[i, j] = z;
                }
        }

        // ---- interfaz para Calcpad: misma convención que SymmetricMatrix (count>0 menores, <0 mayores) ----
        private static double[,] ToArray(Matrix M, out Unit unit)
        {
            int n = M.RowCount;
            if (n != M.ColCount) throw Exceptions.MatrixNotSquare();
            var a = new double[n, n];
            unit = null;
            for (int i = 0; i < n; i++)
                for (int j = 0; j < n; j++)
                {
                    var v = M[i, j];
                    if (unit is null && v.Units is not null && v.D != 0) unit = v.Units;
                    a[i, j] = unit is null || v.Units is null || ReferenceEquals(v.Units, unit) ? v.D : v.D * v.Units.ConvertTo(unit);
                }
            return a;
        }

        private static int[] Order(double[] d, int count, out int take)
        {
            int n = d.Length;
            var idx = Enumerable.Range(0, n).ToArray();
            if (count == 0)
            {
                // Mathcad (LAPACK dgeev) devuelve los autovalores de una matriz no simétrica de mayor a menor módulo
                Array.Sort(d.Select(Math.Abs).ToArray(), idx);
                Array.Reverse(idx);
            }
            else
            {
                Array.Sort(d.ToArray(), idx);
                if (count < 0) Array.Reverse(idx);
            }
            take = count == 0 || Math.Abs(count) > n ? n : Math.Abs(count);
            return idx;
        }

        internal static Vector EigenValues(Matrix M, int count)
        {
            Solve(ToArray(M, out var unit), out var d, out var e, out _);
            if (e.Any(v => Math.Abs(v) > 1e-9 * (1 + d.Max(Math.Abs))))
                throw new MathParserException("La matriz tiene autovalores complejos.");
            var idx = Order(d, count, out var take);
            var r = new RealValue[take];
            for (int i = 0; i < take; i++) r[i] = new RealValue(d[idx[i]], unit);
            return new Vector(r);
        }

        // Filas = autovectores (como Calcpad); combine: primera columna = autovalor.
        internal static Matrix EigenVectors(Matrix M, int count, bool combine)
        {
            Solve(ToArray(M, out var unit), out var d, out var e, out var V);
            if (e.Any(v => Math.Abs(v) > 1e-9 * (1 + d.Max(Math.Abs))))
                throw new MathParserException("La matriz tiene autovalores complejos.");
            int n = d.Length;
            var idx = Order(d, count, out var take);
            var j0 = combine ? 1 : 0;
            var R = new Matrix(take, n + j0);
            for (int i = 0; i < take; i++)
            {
                int c = idx[i];
                double norm = 0;
                for (int k = 0; k < n; k++) norm += V[k, c] * V[k, c];
                norm = Math.Sqrt(norm);
                if (norm == 0) norm = 1;
                for (int k = 0; k < n; k++) R[i, k + j0] = new RealValue(V[k, c] / norm);
                if (combine) R[i, 0] = new RealValue(d[c], unit);
            }
            return R;
        }

        internal static bool IsSymmetric(Matrix M)
        {
            if (M.RowCount != M.ColCount) return false;
            for (int i = 0; i < M.RowCount; i++)
                for (int j = 0; j < i; j++)
                {
                    var a = M[i, j]; var b = M[j, i];
                    var bv = b.Units is null || a.Units is null || ReferenceEquals(a.Units, b.Units) ? b.D : b.D * b.Units.ConvertTo(a.Units);
                    if (Math.Abs(a.D - bv) > 1e-12 * (Math.Abs(a.D) + Math.Abs(bv) + 1e-300)) return false;
                }
            return true;
        }
    }
}
