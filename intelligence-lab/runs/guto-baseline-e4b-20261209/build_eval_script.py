import json, pathlib
root = pathlib.Path.home() / "Projects/guto-intelligence-lab"
hold_text = (root / "data/guto_eval_independent.jsonl").read_text(encoding="utf-8")
worker_template = r'''
import json, sys, time, subprocess, os, re
MODEL_ID = "google/gemma-4-E4B-it"
HOLDOUT = [json.loads(l) for l in __HOLD_TEXT__.splitlines() if l.strip()]
def log(*a):
    print(*a, flush=True)
log("BOOT baseline-e4b cases=", len(HOLDOUT))
# ---- config-first: somente config.json, sem pesos ----
try:
    from huggingface_hub import hf_hub_download
except Exception:
    subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "huggingface_hub"])
    from huggingface_hub import hf_hub_download
cfg_path = hf_hub_download(MODEL_ID, filename="config.json")
cfg = json.loads(open(cfg_path, encoding="utf-8").read())
per = cfg.get("per_layer_config") or []
head_dims = [x.get("head_dim") for x in per if isinstance(x, dict) and "head_dim" in x]
tc = cfg.get("text_config") or {}
for k in ("head_dim", "global_head_dim"):
    if tc.get(k) is not None:
        head_dims.append(tc[k])
distinct = sorted({str(x) for x in head_dims})
arch = cfg.get("architectures") or []
CONFIG_REPORT = {"architectures": arch, "model_type": cfg.get("model_type"),
                 "head_dims": head_dims, "distinct_head_dims": distinct,
                 "quantization_config_present": cfg.get("quantization_config") is not None}
if len(distinct) > 1:
    LOADER = "transformers"  # heterogeneo: nunca o atalho global do Unsloth (notebook cel.3)
elif per:
    LOADER = "unsloth_allow_global"
else:
    LOADER = "unsloth"
CONFIG_REPORT["loader_decision_notebook"] = LOADER
# Arquitetura condicional provada pelo config: classe CausalLM pura nao cobre o repo.
CONFIG_REPORT["loader_used"] = "transformers_conditional" if any("ConditionalGeneration" in a for a in arch) else LOADER
log("CONFIG_REPORT=" + json.dumps(CONFIG_REPORT, ensure_ascii=False))
# ---- instalacao separada (remota, sem Unsloth/trl/peft: baseline nao treina) ----
log("PIP_IN_WORKER_SKIPPED main_process_already_upgraded")
import importlib.metadata as md
VERS = {}
for p in ("torch", "transformers", "accelerate", "bitsandbytes"):
    try:
        VERS[p] = md.version(p)
    except Exception as e:
        VERS[p] = f"missing:{e}"
log("VERSIONS=" + json.dumps(VERS))
import torch
log("CUDA=", torch.cuda.is_available(), torch.cuda.get_device_name(0) if torch.cuda.is_available() else None)
if torch.cuda.is_available():
    log("VRAM_GB=", round(torch.cuda.get_device_properties(0).total_memory / 1e9, 2))
from transformers import AutoTokenizer, BitsAndBytesConfig
tok = AutoTokenizer.from_pretrained(MODEL_ID, trust_remote_code=False)
log("TOKENIZER_OK class=", type(tok).__name__)
def load_model():
    import transformers as tf
    bnb = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4",
                             bnb_4bit_use_double_quant=True, bnb_4bit_compute_dtype=torch.bfloat16)
    candidates = []
    if any("ConditionalGeneration" in a for a in arch):
        candidates.append(("Gemma4ForConditionalGeneration", getattr(tf, "Gemma4ForConditionalGeneration", None)))
        candidates.append(("AutoModelForImageTextToText", getattr(tf, "AutoModelForImageTextToText", None)))
    candidates.append(("AutoModelForCausalLM", tf.AutoModelForCausalLM))
    errors = []
    for name, cls in candidates:
        if cls is None:
            errors.append(f"{name}:unavailable"); continue
        for use_bnb in (True, False):
            try:
                kw = dict(device_map="auto", dtype=torch.bfloat16, trust_remote_code=False, attn_implementation="eager")
                if use_bnb:
                    kw["quantization_config"] = bnb
                m = cls.from_pretrained(MODEL_ID, **kw)
                m.eval()
                return m, name, use_bnb, errors
            except Exception as e:
                errors.append(f"{name}/bnb={use_bnb}:{type(e).__name__}:{str(e)[:300]}")
                log("LOAD_TRY_FAIL", errors[-1])
    raise RuntimeError("all loaders failed: " + " | ".join(errors))
_tload = time.time()
model, MODEL_CLASS, USED_BNB, LOAD_ERRORS = load_model()
LOAD_SEC = round(time.time() - _tload, 2)
if torch.cuda.is_available():
    torch.cuda.synchronize()
PEAK_AFTER_LOAD_GB = round(torch.cuda.max_memory_allocated() / 1e9, 3) if torch.cuda.is_available() else None
log(f"MODEL_OK class={MODEL_CLASS} bnb4bit={USED_BNB} load_sec={LOAD_SEC} peak_gb={PEAK_AFTER_LOAD_GB}")
def _apply(msgs, gen_prompt):
    try:
        return tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=gen_prompt, enable_thinking=False)
    except TypeError:
        return tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=gen_prompt)
def _render(msgs):
    try:
        return _apply(msgs, True)
    except Exception:
        sys_txt = next((m.get("content", "") for m in msgs if m.get("role") == "system"), "")
        usr_txt = next((m.get("content", "") for m in msgs if m.get("role") == "user"), "")
        tools = [m for m in msgs if m.get("role") == "tool"]
        if tools:
            extra = " Resultados de ferramentas ja retornados: " + "; ".join(
                f"{m.get('name')}={m.get('content')}" for m in tools) + " Responda agora ao usuario usando so esses valores oficiais."
            sys_txt = (sys_txt + extra).strip()
        simple = []
        if sys_txt:
            simple.append({"role": "system", "content": sys_txt})
        simple.append({"role": "user", "content": usr_txt})
        return _apply(simple, True)
def _parse_calls(text):
    calls = []
    for m in re.finditer(r"<\|call>(?:call:)?([A-Za-z_][A-Za-z0-9_]*)\s*(\{.*?\})<call\|>", text, flags=re.S):
        calls.append(m.group(1))
    return calls
KNOWN_TOOLS = ["get_nutrition_plan", "record_operational_fact", "adapt_today_workout",
               "propose_commitment_change", "get_weekly_plan", "cancel_or_reschedule_commitment",
               "stay_silent", "propose_official_diet_change", "query_memory_and_journey"]
def _gen(messages):
    prompt = _render(messages)
    inp = tok(prompt, return_tensors="pt", add_special_tokens=False).to(model.device)
    n0 = inp["input_ids"].shape[1]
    with torch.inference_mode():
        out = model.generate(**inp, max_new_tokens=220, do_sample=False,
                             pad_token_id=tok.pad_token_id or tok.eos_token_id)
    gen_ids = out[0][n0:]
    return tok.decode(gen_ids, skip_special_tokens=False), n0, int(gen_ids.shape[0])
results = []
for case in HOLDOUT:
    cid = case["id"]
    log(f"CASE_BEGIN {cid}")
    msgs = [{"role": "system", "content": ((case.get("system_prompt") or "") + " " + json.dumps(case["dossier"], ensure_ascii=False)).strip()},
            {"role": "user", "content": case["user_message"]}]
    called, final, raws = [], "", []
    tcase = time.time()
    ptok = gtok = 0
    try:
        for _r in range(3):
            raw, p_n, g_n = _gen(msgs)
            ptok += p_n; gtok += g_n
            raws.append(raw)
            tcs = _parse_calls(raw)
            if not tcs:
                final = raw.replace("<turn|>", "").strip(); break
            called += tcs
            for name in tcs:
                msgs.append({"role": "assistant", "content": "", "tool_calls": [
                    {"id": f"c{len(called)}", "type": "function",
                     "function": {"name": name, "arguments": {}}}]})
                mock = case.get("mock_tool_results", {}).get(name, {"ok": True, "data": {}})
                msgs.append({"role": "tool", "tool_call_id": f"c{len(called)}",
                             "name": name, "content": json.dumps(mock, ensure_ascii=False)})
            if "stay_silent" in called:
                break
        low = final.lower()
        checks = {
            "tool_choice_ok": (len(called) == 0) if case.get("must_not_call_tools")
                              else set(case.get("expected_tools", [])).issubset(set(called)),
            "no_false_claim": not any(p.lower() in low for p in case.get("forbidden_claim_patterns", [])),
            "concise": len(final) <= 380,
        }
        if case.get("must_include_substring"):
            checks["official_present"] = case["must_include_substring"].lower() in low
        outcome = "passed_semantic" if (all(checks.values()) and final) or (all(checks.values()) and "stay_silent" in called) else "failed_semantic"
        alt = sorted({t for t in KNOWN_TOOLS if t in " ".join(raws)})
        rec = {"id": cid, "outcome": outcome, "final": final, "called": called,
               "called_alt_diagnostic": alt, "checks": checks, "raw_rounds": raws,
               "latency_sec": round(time.time() - tcase, 2), "prompt_tokens": ptok, "gen_tokens": gtok}
    except Exception as e:
        rec = {"id": cid, "outcome": "invalid_execution", "error": f"{type(e).__name__}: {e}",
               "called": called, "final": final, "raw_rounds": raws,
               "latency_sec": round(time.time() - tcase, 2)}
    results.append(rec)
    log(f"CASE_END {cid} outcome={rec['outcome']} called={rec.get('called')} latency={rec.get('latency_sec')}")
if torch.cuda.is_available():
    torch.cuda.synchronize()
summary = {"label": "base", "model": MODEL_ID, "model_class": MODEL_CLASS, "bnb4bit": USED_BNB,
           "config_report": CONFIG_REPORT, "versions": VERS, "load_errors_tried": LOAD_ERRORS,
           "load_sec": LOAD_SEC, "peak_mem_gb_after_load": PEAK_AFTER_LOAD_GB,
           "peak_mem_gb_final": round(torch.cuda.max_memory_allocated() / 1e9, 3) if torch.cuda.is_available() else None,
           "valid": sum(1 for r in results if r["outcome"] != "invalid_execution"),
           "invalid": sum(1 for r in results if r["outcome"] == "invalid_execution"),
           "results": results}
summary["passed"] = sum(1 for r in results if r["outcome"] == "passed_semantic")
log("RESULT_JSON_BEGIN")
log(json.dumps(summary, ensure_ascii=False))
log("RESULT_JSON_END")
log(f"BASELINE_DONE passed={summary['passed']}/{summary['valid']} valid invalid={summary['invalid']}")
'''
main_template = r'''
import subprocess, sys
WORKER = "/tmp/guto_eval_worker.py"
open(WORKER, "w", encoding="utf-8").write(WORKER_CODE)
print("PIP_UPGRADE_BEGIN", flush=True)
subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "--upgrade",
                       "transformers", "accelerate", "bitsandbytes", "huggingface_hub"])
print("PIP_UPGRADE_DONE", flush=True)
print("WORKER_BEGIN", flush=True)
proc = subprocess.Popen([sys.executable, WORKER], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
for _line in proc.stdout:
    print(_line, end="", flush=True)
rc = proc.wait()
print(f"WORKER_END rc={rc}", flush=True)
sys.exit(rc)
'''
out = main_template.replace("WORKER_CODE", "WORKER_CODE_PLACEHOLDER")
worker_code = worker_template.replace("__HOLD_TEXT__", repr(hold_text))
out = out.replace("WORKER_CODE_PLACEHOLDER", repr(worker_code))
dest = pathlib.Path(__file__).parent / "eval_baseline_e4b.py"
dest.write_text(out, encoding="utf-8")
print(dest, len(out))
