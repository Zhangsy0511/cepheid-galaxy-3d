# -*- coding: utf-8 -*-
"""Download Gaia DR3 Cepheid catalog (vari_cepheid JOIN gaia_source) as CSV, then quick profile."""
import pathlib
import requests
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
TAP = "https://gea.esac.esa.int/tap-server/tap/sync"
QUERY = (
    "SELECT c.source_id, c.type_best_classification, c.mode_best_classification, "
    "c.pf, c.pf_error, c.p1_o, c.p1_o_error, "
    "c.int_average_g, c.int_average_g_error, "
    "c.int_average_bp, c.int_average_bp_error, "
    "c.int_average_rp, c.int_average_rp_error, "
    "c.peak_to_peak_g, c.metallicity, c.metallicity_error, c.num_clean_epochs_g, "
    "g.ra, g.dec, g.parallax, g.parallax_error, g.ruwe "
    "FROM gaiadr3.vari_cepheid AS c "
    "JOIN gaiadr3.gaia_source AS g ON c.source_id = g.source_id"
)
OUT = HERE / "gaia_cepheid_dr3_full.csv"

params = {"REQUEST": "doQuery", "LANG": "ADQL", "FORMAT": "csv", "QUERY": QUERY}
print("Downloading from Gaia TAP ...")
r = requests.get(TAP, params=params, timeout=600)
print("HTTP", r.status_code)
if r.status_code != 200:
    print(r.text[:3000])
    raise SystemExit(1)

with open(OUT, "wb") as f:
    f.write(r.content)
print("Saved bytes:", len(r.content))

df = pd.read_csv(OUT, encoding="utf-8")
print("shape:", df.shape)
print("\n--- dtypes ---")
print(df.dtypes)
print("\n--- type distribution ---")
print(df["type_best_classification"].value_counts(dropna=False))
print("\n--- mode distribution ---")
print(df["mode_best_classification"].value_counts(dropna=False))
print("\n--- null counts ---")
print(df.isnull().sum())
print("\n--- numeric describe (pf / int_average_g / parallax / metallicity) ---")
print(df[["pf", "int_average_g", "parallax", "metallicity", "peak_to_peak_g"]].describe())
