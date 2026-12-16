# -*- coding: utf-8 -*-
"""近距层样本统计：为恒星实体预设选项（色类型 / 绝对星等 / 周期）取真实分布口径。"""
import json
import math
import pathlib
import sys

import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
PROJ = HERE.parent
data = json.loads((PROJ / "data" / "cepheid_points.json").read_text(encoding="utf-8"))
n = data["near"]
P = np.array(n["P"], dtype=float)
G = np.array(n["G"], dtype=float)
d = np.array(n["d"], dtype=float)
bv = np.array(n["bprp"], dtype=float)
M = G - 5 * np.log10(d * 100.0)  # 与 relation.js 同口径

print(f"N={len(P)}")
for name, arr in (("P/d", P), ("M_G/mag", M), ("G/mag", G), ("d/kpc", d), ("BP-RP", bv)):
    q = np.percentile(arr, [0, 5, 25, 50, 75, 95, 100])
    print(f"{name:10s} min={q[0]:.2f} p5={q[1]:.2f} p25={q[2]:.2f} med={q[3]:.2f} "
          f"p75={q[4]:.2f} p95={q[5]:.2f} max={q[6]:.2f}")

# 相关系数
print("\ncorr(M, logP) =", round(float(np.corrcoef(M, np.log10(P))[0, 1]), 3))
print("corr(M, BP-RP) =", round(float(np.corrcoef(M, bv)[0, 1]), 3))
print("corr(logP, BP-RP) =", round(float(np.corrcoef(np.log10(P), bv)[0, 1]), 3))

# 按色指数分段：每段给出 M / P 的代表区间
edges = [0.70, 1.30, 2.00, 3.20, 5.45]
labels = ["蓝白", "黄白", "金黄", "橙红"]
print("\n按 BP-RP 分段：")
for i in range(len(edges) - 1):
    lo, hi = edges[i], edges[i + 1]
    m = (bv >= lo) & (bv < hi if i < len(edges) - 2 else bv <= hi)
    if m.sum() == 0:
        continue
    print(f"  {labels[i]} [{lo:.2f},{hi:.2f}) N={m.sum()} "
          f"bv med={np.median(bv[m]):.2f} | M med={np.median(M[m]):.2f} "
          f"range=({np.percentile(M[m],5):.2f},{np.percentile(M[m],95):.2f}) | "
          f"P med={np.median(P[m]):.2f} range=({np.percentile(P[m],5):.2f},"
          f"{np.percentile(P[m],95):.2f})")

# 按绝对星等分段（越亮 M 越负）
medM = np.median(M)
print("\n按 M 分段：")
for label, cond in (("亮 (M<-2)", M < -2), ("中亮 (-2~-1)", (M >= -2) & (M < -1)),
                     ("暗 (M>=-1)", M >= -1)):
    if cond.sum() == 0:
        continue
    print(f"  {label} N={cond.sum()} M med={np.median(M[cond]):.2f} "
          f"bv med={np.median(bv[cond]):.2f} P med={np.median(P[cond]):.2f}")
