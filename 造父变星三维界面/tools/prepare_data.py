# -*- coding: utf-8 -*-
"""M1 数据管线：Gaia DR3 造父变星 -> 三维界面 JSON

输入：
  ..\\cepheid_data\\gaia_cepheid_dr3_full.csv   (15,021 x 22)
  ..\\cepheid_data\\mw_dcep_pl_distance.csv     (4,328 x 4 : source_id, P_f, d_kpc, region)
输出：
  ..\\data\\cepheid_points.json

坐标口径：分析层保留银道坐标 (l, b, d)；仅渲染层投影为日心银道直角坐标
  X = d cos b cos l （指向银心 l=0）
  Y = d cos b sin l （指向 l=90°）
  Z = d sin b       （指向北银极）
"""
import json
import math
import pathlib
import sys

import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
PROJ = HERE.parent
# 输入目录相对本工程定位：PROJ 为「造父变星三维界面」，其上一级即项目根目录
DATA_IN = PROJ.parent / "cepheid_data"
OUT_JSON = PROJ / "data" / "cepheid_points.json"

# IAU 银道极点常数 (J2000)
RA_G = 192.85948
DEC_G = 27.12825
L_NCP = 122.93192


def equatorial_to_galactic(ra_deg, dec_deg):
    """赤道坐标(deg) -> 银道坐标(deg)，IAU 标准公式，返回 (l, b)。"""
    a = np.radians(np.asarray(ra_deg, dtype=float))
    d = np.radians(np.asarray(dec_deg, dtype=float))
    ag = math.radians(RA_G)
    dg = math.radians(DEC_G)
    sb = np.sin(d) * math.sin(dg) + np.cos(d) * math.cos(dg) * np.cos(a - ag)
    sb = np.clip(sb, -1.0, 1.0)
    b = np.degrees(np.arcsin(sb))
    num = np.cos(d) * np.sin(a - ag)
    den = np.sin(d) * math.cos(dg) - np.cos(d) * math.sin(dg) * np.cos(a - ag)
    l = (L_NCP - np.degrees(np.arctan2(num, den))) % 360.0
    return l, b


def galactic_to_cartesian(l_deg, b_deg, d_kpc):
    l = np.radians(np.asarray(l_deg, dtype=float))
    b = np.radians(np.asarray(b_deg, dtype=float))
    d = np.asarray(d_kpc, dtype=float)
    return d * np.cos(b) * np.cos(l), d * np.cos(b) * np.sin(l), d * np.sin(b)


def r2(x):
    return [round(float(v), 3) for v in x]


def ang_dist(ra1, dec1, ra2, dec2):
    """天球两点角距(deg)，标量参数。"""
    a1, d1, a2, d2 = map(math.radians, (ra1, dec1, ra2, dec2))
    c = math.sin(d1) * math.sin(d2) + math.cos(d1) * math.cos(d2) * math.cos(a1 - a2)
    return math.degrees(math.acos(max(-1.0, min(1.0, c))))


def region_label(ra, dec):
    """按天球圆域划分区域：LMC(r<8°)、SMC(r<5°)、其余为 MW_others。"""
    if ang_dist(ra, dec, 81.9, -69.8) < 8.0:
        return "LMC"
    if ang_dist(ra, dec, 13.2, -72.8) < 5.0:
        return "SMC"
    return "MW_others"


def main():
    full = pd.read_csv(DATA_IN / "gaia_cepheid_dr3_full.csv")
    dist = pd.read_csv(DATA_IN / "mw_dcep_pl_distance.csv")
    assert full["source_id"].is_unique, "Gaia 原始目录存在重复 source_id"
    assert dist["source_id"].is_unique, "主层距离表存在重复 source_id"
    full["region"] = [region_label(ra, dec) for ra, dec in zip(full["ra"], full["dec"])]
    assert (full.loc[full["source_id"].isin(dist["source_id"]), "region"] == "MW_others").all(), \
        "测距主样本中混入了非银河系天体"

    merged = dist.merge(full, on="source_id", how="left", validate="one_to_one")
    assert merged["ra"].notna().all(), "主样本存在未能关联的记录"
    assert len(merged) == 4328, f"主样本行数异常: {len(merged)}"

    # 原 G 波段口径距离（表内直读）留作「改正前」对比基线
    md_g = merged["d_kpc"].to_numpy(dtype=float)

    amp = merged["peak_to_peak_g"].to_numpy(dtype=float)
    assert not np.isnan(amp).any(), "主层光变幅度存在缺失"

    # ---- 近距层：高质量视差测距（与报告 884 颗口径一致）----
    near_src = full
    fund = near_src[(near_src["region"] == "MW_others")
                    & (near_src["type_best_classification"] == "DCEP")
                    & (near_src["mode_best_classification"] == "FUNDAMENTAL")]
    good = fund[(fund["ruwe"] < 1.4) & (fund["parallax"] > 0)
                & (fund["parallax"] / fund["parallax_error"] > 5)
                & fund["pf"].notna() & fund["int_average_g"].notna()].copy()
    assert len(good) == 884, f"近距层行数异常: {len(good)}"

    nd_pc = 1000.0 / good["parallax"].to_numpy(dtype=float)
    nd = nd_pc / 1000.0
    nl, nb = equatorial_to_galactic(good["ra"].to_numpy(), good["dec"].to_numpy())
    nx, ny, nz = galactic_to_cartesian(nl, nb, nd)
    namp = good["peak_to_peak_g"].to_numpy(dtype=float)
    namp = np.where(np.isnan(namp), np.nanmedian(amp), namp)
    nbprp_raw = (good["int_average_bp"] - good["int_average_rp"]).to_numpy(dtype=float)
    n_near_fill = int(np.isnan(nbprp_raw).sum())
    nbprp = np.where(np.isnan(nbprp_raw), np.nanmedian(nbprp_raw), nbprp_raw)

    # ---- 校验：LMC / SMC 星群应落在已知银道位置 ----
    chk = full.copy()
    cl, cb = equatorial_to_galactic(chk["ra"].to_numpy(), chk["dec"].to_numpy())
    chk = chk.assign(l=cl, b=cb)
    for name, el, eb in (("LMC", 280.5, -32.9), ("SMC", 302.0, -44.0)):
        sub = chk[chk["region"] == name]
        ml_med = float(np.median(sub["l"]))
        mb_med = float(np.median(sub["b"]))
        dphi = abs(((ml_med - el + 180) % 360) - 180)
        assert dphi < 3.0 and abs(mb_med - eb) < 3.0, \
            f"{name} 银道位置校验失败: l={ml_med:.2f} b={mb_med:.2f} (期望 {el},{eb})"
        print(f"[校验] {name}: N={len(sub)} l_med={ml_med:.2f} b_med={mb_med:.2f}")

    # ---- 幅度映射范围：取 5%~95% 分位，避免极端值压扁点大小 ----
    amp_lo, amp_hi = (float(v) for v in np.percentile(amp, [5, 95]))

    # ---- 周光标定样本（LMC，两模式分开拟合，供演示页泛音对照图）----
    # 口径与报告主层标定一致：LMC、DCEP、G 与周期非空，不加 ruwe 筛选
    # （加 ruwe<1.4 会得到 2,114/1,790，与报告引用的 2,358 颗基频口径不一致）
    # 说明：LMC 各模式近似同距离，可用表观 G + 距离模数换算 M_G；
    #       基频用 pf，一阶泛音用 p1_o（实测泛音周期，不做 fundamentalise）。
    MU_MAG = 18.477
    W_COEF = 1.90   # W = G − 1.90 (BP − RP)，Gaia DR3 造父标定采用的 Wesenheit 定义
    calib = full[(full["region"] == "LMC")
                 & (full["type_best_classification"] == "DCEP")
                 & full["int_average_g"].notna()].copy()
    calib["W"] = (calib["int_average_g"]
                  - W_COEF * (calib["int_average_bp"] - calib["int_average_rp"]))

    def lmc_fit(target_mode, pcol, col, tag):
        s = calib[calib["mode_best_classification"] == target_mode].dropna(subset=[pcol, col])
        lp = np.log10(s[pcol].to_numpy(dtype=float))
        mg = s[col].to_numpy(dtype=float) - MU_MAG
        slope, inter = np.polyfit(lp, mg, 1)
        pred = slope * lp + inter
        r2v = 1.0 - float(np.sum((mg - pred) ** 2)) / float(np.sum((mg - mg.mean()) ** 2))
        residual = mg - pred
        return {
            "tag": tag,
            "n": int(len(s)),
            "period_min": round(float(s[pcol].min()), 3),
            "period_max": round(float(s[pcol].max()), 3),
            "slope": round(float(slope), 6),
            "intercept": round(float(inter), 6),
            "r2": round(r2v, 6),
            "rmse": round(float(np.sqrt(np.mean(residual ** 2))), 6),
            "sigma": round(float(np.std(residual, ddof=2)), 6),
            "sid": [str(v) for v in s["source_id"]],
            "logp": [round(v, 6) for v in lp],
            "mg": [round(v, 6) for v in mg],
        }

    pl_calib = {
        "note": "LMC 标定样本：G 波段与 Wesenheit 双口径，M = 星等 − 18.477；均未做金属丰度改正",
        "fundamental": lmc_fit("FUNDAMENTAL", "pf", "int_average_g", "基频"),
        "overtone": lmc_fit("FIRST_OVERTONE", "p1_o", "int_average_g", "一阶泛音"),
        "w_fundamental": lmc_fit("FUNDAMENTAL", "pf", "W", "基频 W"),
        "w_overtone": lmc_fit("FIRST_OVERTONE", "p1_o", "W", "一阶泛音 W"),
    }
    fit_w_f = pl_calib["w_fundamental"]
    fit_w_o = pl_calib["w_overtone"]
    for f in (fit_w_f, fit_w_o):
        print(f"[W 标定] {f['tag']}: N={f['n']} slope={f['slope']} inter={f['intercept']} R2={f['r2']}")

    # ---- 近距视差样本：同一批恒星、同一距离，分别拟合 G 与 W ----
    # 这样演示页可在相同样本上切换口径；它仍是独立交叉校验，不替代 LMC 主层标定。
    near_logp = np.log10(good["pf"].to_numpy(dtype=float))
    near_w_obs = good["int_average_g"].to_numpy(dtype=float) - W_COEF * nbprp
    near_dist_mod = 5.0 * np.log10(nd * 100.0)

    def near_fit(obs, band):
        m_abs = obs - near_dist_mod
        slope, inter = np.polyfit(near_logp, m_abs, 1)
        pred = slope * near_logp + inter
        residual = m_abs - pred
        r2v = 1.0 - float(np.sum(residual ** 2)) / float(np.sum((m_abs - m_abs.mean()) ** 2))
        return {
            "band": band,
            "n": int(len(m_abs)),
            "slope": round(float(slope), 6),
            "intercept": round(float(inter), 6),
            "r2": round(r2v, 6),
            "rmse": round(float(np.sqrt(np.mean(residual ** 2))), 6),
        }

    near_pl = {
        "note": "884 颗近距基频样本的独立 G/W 拟合；距离均来自视差，不替代 LMC 主层标定",
        "g": near_fit(good["int_average_g"].to_numpy(dtype=float), "G"),
        "w": near_fit(near_w_obs, "W"),
    }
    print(f"[近距 G] {near_pl['g']}")
    print(f"[近距 W] {near_pl['w']}")

    # ---- 主层：Wesenheit 周光测距（消光自消，替代原 G 波段口径）----
    mg_all = merged["int_average_g"].to_numpy(dtype=float)
    bp_all = merged["int_average_bp"].to_numpy(dtype=float)
    rp_all = merged["int_average_rp"].to_numpy(dtype=float)
    color = bp_all - rp_all
    has_color = np.isfinite(color)
    mode_arr = merged["mode_best_classification"].astype(str).to_numpy()
    color_fill = color.copy()
    for mm in ("FUNDAMENTAL", "FIRST_OVERTONE", "MULTI"):
        miss = (mode_arr == mm) & ~has_color
        if miss.any():
            ref = color[(mode_arr == mm) & has_color]
            color_fill[miss] = float(np.nanmedian(ref))
    assert not np.isnan(color_fill).any(), "色指数补值后仍有缺失"
    # 缺 BP/RP 的源用同模式色指数中位补值，此处记录条数供说明页引用
    n_color_fill = int((~has_color).sum())

    W_all = mg_all - W_COEF * color_fill
    pf_all = merged["pf"].to_numpy(dtype=float)
    p1o_all = merged["p1_o"].to_numpy(dtype=float)
    # 多模式源优先用基频周期 + 基频关系；无基频周期时退回一阶泛音周期 + 泛音关系
    use_fund = (mode_arr == "FUNDAMENTAL") | ((mode_arr == "MULTI") & np.isfinite(pf_all))
    per_all = np.where(use_fund, pf_all, p1o_all)
    assert np.isfinite(per_all).all(), "主层周期存在缺失，无法按模式套关系"
    # 保持已发布主层距离口径：标定表展示全精度，主层仍沿用原三位小数参数，避免本次新增分析功能悄悄改写既有距离。
    slope_all = np.where(use_fund, round(fit_w_f["slope"], 3), round(fit_w_o["slope"], 3))
    inter_all = np.where(use_fund, round(fit_w_f["intercept"], 3), round(fit_w_o["intercept"], 3))
    W_pred = slope_all * np.log10(per_all) + inter_all
    mu_all = W_all - W_pred
    md = np.power(10.0, (mu_all - 10.0) / 5.0)

    ml, mb = equatorial_to_galactic(merged["ra"].to_numpy(), merged["dec"].to_numpy())
    mx, my, mz = galactic_to_cartesian(ml, mb, md)
    norm_err = float(np.max(np.abs(np.sqrt(mx**2 + my**2 + mz**2) - md)))
    assert norm_err < 1e-9, f"直角坐标投影不自洽: {norm_err}"
    # 上面是「全精度」投影自洽性，只属于管线内部校验。写进 JSON 的 x/y/z 会被
    # r3()/r2() 截断到 2~3 位小数，因此界面使用者实际能复算出来的是「截断后」的
    # 闭合误差（kpc 量级 1e-3），比全精度值大 9 个数量级。两者必须分别记录，
    # 否则 meta.closure_err 会误导读者以为发布数据有 1e-12 的精度。
    _x3, _y3, _z3 = (np.asarray(r2(v), dtype=float) for v in (mx, my, mz))
    _d3 = np.asarray(r2(md), dtype=float)
    norm_err_out = float(np.max(np.abs(np.sqrt(_x3**2 + _y3**2 + _z3**2) - _d3)))
    assert norm_err_out < 2e-3, f"截断后坐标闭合误差超限: {norm_err_out}"

    # 消光导致的距离膨胀倍数：d_G / d_W，换算成等效 A_G = 5 log10(比值)
    ratio_dg_dw = np.divide(md_g, md, out=np.full_like(md, np.nan), where=md > 0)
    ag_impl = 5.0 * np.log10(ratio_dg_dw)
    ag_med, ag_lo, ag_hi = (float(v) for v in np.nanpercentile(ag_impl, [50, 16, 84]))
    by_mode = {}
    for mm in ("FUNDAMENTAL", "FIRST_OVERTONE", "MULTI"):
        mask = mode_arr == mm
        by_mode[mm] = {
            "n": int(mask.sum()),
            "before_median": round(float(np.median(md_g[mask])), 4),
            "after_median": round(float(np.median(md[mask])), 4),
            "ratio_median": round(float(np.nanmedian(ratio_dg_dw[mask])), 4),
            "ag_median": round(float(np.nanmedian(ag_impl[mask])), 4),
            "low_before": int((md_g[mask] > 100).sum()),
            "low_after": int((md[mask] > 100).sum()),
            "n_color_fill": int(((~has_color) & mask).sum()),
        }
    print(f"[距离] 中位 {float(np.median(md_g)):.2f} → {float(np.median(md)):.2f} kpc；"
          f"比值中位 {float(np.nanmedian(ratio_dg_dw)):.2f}；等效 A_G {ag_med:.2f} mag；"
          f">100 kpc {int((md_g > 100).sum())} → {int((md > 100).sum())} 颗")


    payload = {
        "meta": {
            "dataset": "Gaia DR3 vari_cepheid + gaia_source",
            "coord_note": "分析层为银道坐标(l,b,d)，渲染层投影为日心直角坐标 X/Y/Z",
            "n_main": int(len(merged)),
            "n_near": int(len(good)),
            "closure_err": round(norm_err, 12),
            "closure_err_published": round(norm_err_out, 9),
            "main_distance": "Wesenheit 周光测距（W = G − 1.90(BP−RP)，LMC 两模式标定 + 距离模数18.477校准）",
            "near_distance": "视差测距 1000/parallax",
            "near_pl": near_pl,
            "metallicity_note": "W 只改正消光；0.03–0.13 mag 仅作为距离模数零点敏感性范围，不伪造逐星金属丰度改正",
            "amp_range": [amp_lo, amp_hi],
            "dist_ranges": {
                "main_min": round(float(md.min()), 3),
                "main_med": round(float(np.median(md)), 3),
                "main_max": round(float(md.max()), 3),
                "near_min": round(float(nd.min()), 3),
                "near_med": round(float(np.median(nd)), 3),
                "near_max": round(float(nd.max()), 3),
            },
            "pl_fit": {"slope": pl_calib["fundamental"]["slope"],
                       "intercept": pl_calib["fundamental"]["intercept"] + MU_MAG,
                       "r2": pl_calib["fundamental"]["r2"],
                       "band": f"LMC 基频 {pl_calib['fundamental']['n']:,} 颗（G 波段，未改正）"},
            "reddening": {
                "method": "W = G − 1.90 (BP − RP)",
                "coef": W_COEF,
                "mu_lmc": MU_MAG,
                "n_color": int((has_color).sum()),
                "n_color_fill": n_color_fill,
                "n_near_fill": n_near_fill,
                "ag_median": round(ag_med, 2),
                "ag_p16": round(ag_lo, 2),
                "ag_p84": round(ag_hi, 2),
                "ratio_median": round(float(np.nanmedian(ratio_dg_dw)), 2),
                "dist_before_median": round(float(np.median(md_g)), 2),
                "dist_after_median": round(float(np.median(md)), 2),
                "low_before": int((md_g > 100).sum()),
                "low_after": int((md > 100).sum()),
                "by_mode": by_mode,
                "fit_g": {k: pl_calib[k] for k in ("fundamental", "overtone")},
                "fit_w": {k: pl_calib[k] for k in ("w_fundamental", "w_overtone")},
            },
        },
        "pl_calib": pl_calib,
        "main": {
            "sid": [str(v) for v in merged["source_id"]],
            "l": r2(ml), "b": r2(mb), "d": r2(md), "dg": r2(md_g),
            "x": r2(mx), "y": r2(my), "z": r2(mz),
            "mode": merged["mode_best_classification"].astype(str).tolist(),
            "usefund": [bool(v) for v in use_fund],
            "colfill": [bool(v) for v in (~has_color)],
            "P": r2(merged["P_f"]),
            "Puse": r2(per_all),
            "G": r2(merged["int_average_g"]),
            "bprp": r2(color_fill),
            "bprp_raw": [None if not np.isfinite(v) else round(float(v), 3) for v in color],
            "w": r2(W_all),
            "dd": r2(md_g - md),
            "dratio": r2(ratio_dg_dw),
            "ag": r2(ag_impl),
            "feh": [None if not np.isfinite(v) else round(float(v), 3)
                    for v in merged["metallicity"].to_numpy(dtype=float)],
            "amp": r2(amp),
            "flag": ["low" if v > 100.0 else "ok" for v in md],
        },
        "near": {
            "sid": [str(v) for v in good["source_id"]],
            "l": r2(nl), "b": r2(nb), "d": r2(nd),
            "x": r2(nx), "y": r2(ny), "z": r2(nz),
            "P": r2(good["pf"]),
            "G": r2(good["int_average_g"]),
            "w": r2(near_w_obs),
            "amp": r2(namp),
            "bprp": r2(nbprp),
        },
    }

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        f.write(text)
    # 同一份数据写成 JS 全局变量：file:// 下 <script src> 可用，fetch 会被 CORS 拦截
    out_js = OUT_JSON.with_suffix(".js")
    with open(out_js, "w", encoding="utf-8") as f:
        f.write("window.CEPHEID_DATA = " + text + ";\n")

    size_mb = OUT_JSON.stat().st_size / 1048576.0
    print(f"[完成] {OUT_JSON}  ({size_mb:.2f} MB)")
    print(f"[完成] {out_js.name}  (供 index.html 直接以 <script> 载入)")
    print(f"[统计] 主层 {len(merged)} 颗 | 近距层 {len(good)} 颗")
    print(f"[统计] 主层距离 kpc: min={md.min():.2f} med={np.median(md):.2f} max={md.max():.2f} "
          f"| >100kpc {(md > 100).sum()} 颗")
    print(f"[统计] 近距层距离 kpc: min={nd.min():.2f} med={np.median(nd):.2f} max={nd.max():.2f}")
    print(f"[统计] 幅度映射窗口 p5~p95 = {amp_lo:.3f} ~ {amp_hi:.3f} mag")
    for key in ("fundamental", "overtone"):
        e = pl_calib[key]
        print(f"[统计] PL标定 {e['tag']}: N={e['n']} 原始点={len(e['logp'])} "
              f"M_G={e['slope']}·logP{e['intercept']:+.3f} R2={e['r2']} "
              f"P={e['period_min']}~{e['period_max']} d")
    print(f"[校验] 直角坐标闭合误差（全精度）max={norm_err:.2e} kpc")
    print(f"[校验] 直角坐标闭合误差（写入 JSON 的 3 位小数口径）max={norm_err_out:.2e} kpc")
    print(f"[校验] 银道范围 l: {ml.min():.1f}~{ml.max():.1f}  b: {mb.min():.1f}~{mb.max():.1f}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
