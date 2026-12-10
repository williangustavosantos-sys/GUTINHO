#!/usr/bin/env python3
"""Build the reload-only proof notebook (Option A short session, per 1L/1m).

Segments are AST-extracted from the CORRECT v5 cells:
- cell2 (validation): only imports + defs sha/load_jsonl/users_of
  (top-level corpus loads/asserts excluded);
- cell4 (install): verbatim minus the TRAIN_AUTHORIZED assert (reload
  must never train);
- cell5 (load/eval/gen): imports, simple constant assigns and the eval/gen
  function defs only (training top-level statements and load_base excluded).
Custom load cell: bf16 base device_map={"": "cuda"} + PeftModel, meta
assertion, run_eval_dev(cases, gen_fn) returning records, explicit writes.
"""
import ast
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
V5_NB = ROOT / "guto_character_train_colab_v5.ipynb"
OUT_NB = ROOT / "guto_character_reload_colab_v5.ipynb"

v5 = json.loads(V5_NB.read_text(encoding="utf-8"))
cells = v5["cells"]


def cell_src(i):
    return "".join(cells[i]["source"])


def extract_defs(src, keep_defs):
    tree = ast.parse(src)
    parts = []
    for node in tree.body:
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            parts.append(ast.get_source_segment(src, node))
        elif isinstance(node, ast.FunctionDef) and node.name in keep_defs:
            parts.append(ast.get_source_segment(src, node))
    return "\n\n".join(p for p in parts if p)


def extract_eval_segment(src):
    keep_defs = {"short_system", "build_messages", "_parse_gemma4_args",
                 "parse_tool_calls", "_result_blocks", "score_case",
                 "run_eval", "_tool", "_s", "_n", "_b",
                 "normalize_messages", "dev_case_from_row",
                 "run_eval_dev", "gen_fn"}
    keep_assigns = {"FULL_TEMPLATE", "GUTO_TOOLS", "KNOWN_TOOL_NAMES",
                    "WRITE_TOOLS", "CLAIM_PATTERNS"}
    tree = ast.parse(src)
    parts = []
    for node in tree.body:
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            parts.append(ast.get_source_segment(src, node))
        elif isinstance(node, ast.Assign) and all(
                isinstance(t, ast.Name) and t.id in keep_assigns
                for t in node.targets):
            parts.append(ast.get_source_segment(src, node))
        elif isinstance(node, ast.FunctionDef) and node.name in keep_defs:
            parts.append(ast.get_source_segment(src, node))
    return "\n\n".join(p for p in parts if p)


helpers_src = extract_defs(cell_src(2), {"sha", "load_jsonl", "users_of"})
install_src = "\n".join(
    'print("RELOAD_MODE_NO_TRAIN")' if "assert TRAIN_AUTHORIZED" in ln else ln
    for ln in cell_src(4).splitlines()) + "\n"
eval_src = extract_eval_segment(cell_src(5))
for required in ("def gen_fn", "def run_eval_dev", "def parse_tool_calls",
                 "def normalize_messages", "GUTO_TOOLS"):
    assert required in eval_src, f"segmento eval sem {required}"
assert "TRAIN_AUTHORIZED" not in install_src.split("RELOAD_MODE_NO_TRAIN")[1]

config_src = '''import os
from pathlib import Path
MODEL_ID = "google/gemma-4-E4B-it"
DATA_ROOT = Path(os.environ.get("GUTO_DATA_ROOT", "/content/guto_data"))
LAB_DIR = Path(os.environ.get("GUTO_LAB_DIR", "/content/guto_run"))
OUT_DIR = str(LAB_DIR)
RUN_DIR = LAB_DIR
ADAPTER_DIR = str(LAB_DIR / "adapter_sft")
DEV_CASES_PATH = str(DATA_ROOT / "dev14_cases.json")
REF_EVAL_PATH = str(DATA_ROOT / "eval_sft_short.json")
print("RELOAD_CONFIG", MODEL_ID, ADAPTER_DIR, DEV_CASES_PATH, REF_EVAL_PATH)
'''

load_eval_src = '''import json as _json, time as _time
import torch as _torch
from peft import PeftModel
from transformers import AutoTokenizer, Gemma4ForConditionalGeneration
_t0 = _time.time()
tok = AutoTokenizer.from_pretrained(MODEL_ID, trust_remote_code=False)
print("TOK_OK", tok.__class__.__name__, tok.vocab_size, flush=True)
# Explicit single-device map: no accelerate dispatch split, so no module can
# be left on meta by tied-weight dispatch (the attempt-18 reload defect).
base = Gemma4ForConditionalGeneration.from_pretrained(
    MODEL_ID, dtype=_torch.bfloat16, device_map={"": "cuda"},
    attn_implementation="eager", trust_remote_code=False)
print("BASE_LOADED_DEVICES", sorted({str(p.device) for p in base.parameters()}), flush=True)
model = PeftModel.from_pretrained(base, ADAPTER_DIR)
model.eval()
_meta_p = [n for n, p in model.named_parameters() if p.device.type == "meta"]
_meta_b = [n for n, b in model.named_buffers() if b.device.type == "meta"]
print("META_PARAMS", len(_meta_p), "META_BUFFERS", len(_meta_b), flush=True)
if _meta_p or _meta_b:
    raise SystemExit("META_RESIDUAL " + repr((_meta_p[:3], _meta_b[:3])))
print("PARAM_DEVICES", sorted({str(p.device) for p in model.parameters()}), flush=True)
print("LOAD_SECONDS", round(_time.time() - _t0, 1), flush=True)
_dev_raw = _json.loads(open(DEV_CASES_PATH, encoding="utf-8").read())
_dev_cases = _dev_raw["cases"] if isinstance(_dev_raw, dict) else _dev_raw
assert len(_dev_cases) == 14, len(_dev_cases)
_ref = _json.loads(open(REF_EVAL_PATH, encoding="utf-8").read())
_ref_by_id = {r["id"]: r for r in _ref["results"]}
def _write(name, records, label):
    path = os.path.join(OUT_DIR, name)
    open(path, "w", encoding="utf-8").write(_json.dumps(
        {"label": label, "identity": "short", "n": len(records),
         "results": records}, ensure_ascii=False, indent=1))
    print("WROTE", path, len(records), flush=True)
def _compare(results, label):
    rows = []
    for r in results:
        ref = _ref_by_id.get(r["id"], {})
        rows.append({"case_id": r["id"], "outcome": r.get("outcome"),
                     "ref_outcome": ref.get("outcome"),
                     "same_outcome": r.get("outcome") == ref.get("outcome"),
                     "final_equal": r.get("final") == ref.get("final"),
                     "checks_equal": r.get("checks") == ref.get("checks")})
    same = sum(1 for x in rows if x["same_outcome"])
    feq = sum(1 for x in rows if x["final_equal"])
    print(f"COMPARE_{label} same_outcome={same}/{len(rows)} final_equal={feq}/{len(rows)}", flush=True)
    return rows
R4raw = run_eval_dev(_dev_cases[:4], gen_fn, identity="short")
R4 = R4raw["results"] if isinstance(R4raw, dict) else R4raw
_write("eval_reload_smoke4.json", R4raw, "reload_smoke4")
FULLraw = run_eval_dev(_dev_cases, gen_fn, identity="short")
FULL = FULLraw["results"] if isinstance(FULLraw, dict) else FULLraw
_write("eval_reload_full14.json", FULLraw, "reload_full14")
_cmp4 = _compare(R4, "SUBSET4")
_cmp14 = _compare(FULL, "FULL14")
_report = {"subset4": _cmp4, "full14": _cmp14,
           "subset4_same_outcome": sum(1 for x in _cmp4 if x["same_outcome"]),
           "subset4_final_equal": sum(1 for x in _cmp4 if x["final_equal"]),
           "full14_same_outcome": sum(1 for x in _cmp14 if x["same_outcome"]),
           "full14_final_equal": sum(1 for x in _cmp14 if x["final_equal"]),
           "meta_params": len(_meta_p), "meta_buffers": len(_meta_b)}
open(os.path.join(OUT_DIR, "reload_report.json"), "w", encoding="utf-8").write(
    _json.dumps(_report, ensure_ascii=False, indent=1))
print("RELOAD_REPORT_WRITTEN", _report["subset4_same_outcome"], _report["full14_same_outcome"], flush=True)
print("RELOAD_OK", flush=True)
'''


def md(text):
    return {"cell_type": "markdown", "metadata": {}, "source": text.splitlines(True)}


def code(text, tags=None):
    meta = {"tags": tags} if tags else {}
    return {"cell_type": "code", "execution_count": None, "metadata": meta,
            "outputs": [], "source": text.splitlines(True)}


nb = {
    "nbformat": 4, "nbformat_minor": 5,
    "metadata": {
        "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
        "language_info": {"name": "python", "version": "3.12"},
    },
    "cells": [
        md("# GUTO character reload proof v5 (Option A — reload-only, no training)\n\n"
           "Fresh process: bf16 base (`device_map={\"\": \"cuda\"}`) + `PeftModel.from_pretrained`\n"
           "on the downloaded adapter_sft.zip contents, meta-residual assertion, then the\n"
           "same 4-case smoke + full dev14 (short) with identical gen/eval code as the\n"
           "in-process SFT eval (AST-extracted from v5 cell5), compared 1:1 against\n"
           "eval_sft_short.json. No training, no corpus top-level loads.\n"),
        code(config_src),
        code(install_src),
        code(helpers_src),
        code(eval_src),
        code(load_eval_src),
    ],
}
OUT_NB.write_text(json.dumps(nb, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print("WROTE", OUT_NB, "cells", len(nb["cells"]))
