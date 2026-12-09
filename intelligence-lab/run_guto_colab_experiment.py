#!/usr/bin/env python3
"""
GUTO Intelligence Lab — Experimento Real 01 (Google Colab GPU)
Compara:
  Stage 1A: google/gemma-4-12B-it (via unsloth/gemma-4-12b-it 4-bit) + full prompt
  Stage 1B: + UnstableLlama/gemma-4-12B-it-desiccated-LoRA + full prompt
  Stage 2:  Primeiro treino SFT LoRA (24 exemplos piloto GUTO) na base vencedora
  Stage 3C: Modelo treinado (LoRA GUTO) + full prompt (16 cenários independentes)
  Stage 3D: Modelo treinado (LoRA GUTO) + minimal prompt (16 cenários independentes)
"""
import gc
import hashlib
import json
import os
import re
import statistics
import sys
import tarfile
import time
import traceback
from pathlib import Path

import torch

OUT_DIR = Path("/content/guto_exp01_out")
OUT_DIR.mkdir(parents=True, exist_ok=True)
TRAIN_FILE = Path("/content/guto_pilot_train.jsonl")
EVAL_FILE = Path("/content/guto_eval_independent.jsonl")

BASE_MODEL_ID = os.environ.get("GUTO_BASE_MODEL", "unsloth/gemma-4-12b-it")
DESICCATED_LORA_ID = os.environ.get("GUTO_DESICCATED_LORA", "UnstableLlama/gemma-4-12B-it-desiccated-LoRA")

FULL_SYSTEM_TEMPLATE = (
    "ONE GUTO: companheiro digital persistente da Dupla {dupla} (melhor amigo/irmão mais velho). "
    "Fale em 1-2 frases curtas, naturais e diretas no idioma da pessoa. "
    "Sem bajulação ou concordância automática; questione premissas frágeis com respeito. "
    "Nunca afirme que executou algo se a ferramenta falhou ou retornou pending_user_confirmation. "
    "Não grave alergias de terceiros nem trate suspeita como confirmação. "
    "Em modo proativo sem contribuição útil, chame stay_silent.\nDossiê: {dossier}"
)

MINIMAL_SYSTEM_TEMPLATE = "Dupla {dupla}. Estado oficial: {dossier}"

GUTO_TOOLS = [
    {"type": "function", "function": {"name": "get_nutrition_plan", "description": "Lê plano alimentar oficial e consumo de água/calorias hoje.", "parameters": {"type": "object", "properties": {}}}},
    {"type": "function", "function": {"name": "get_workout_context", "description": "Lê treino oficial de hoje.", "parameters": {"type": "object", "properties": {}}}},
    {"type": "function", "function": {"name": "get_weekly_plan", "description": "Lê plano semanal e histórico recente de treinos.", "parameters": {"type": "object", "properties": {}}}},
    {"type": "function", "function": {"name": "query_memory_and_journey", "description": "Consulta compromissos e memórias para uma data YYYY-MM-DD.", "parameters": {"type": "object", "properties": {"date": {"type": "string"}}}}},
    {"type": "function", "function": {"name": "record_operational_fact", "description": "Registra fato operacional (PHYSICAL_CONSTRAINT, FOOD_CONSTRAINT, FOOD_EXCLUSION).", "parameters": {"type": "object", "properties": {"factType": {"type": "string"}, "canonicalKey": {"type": "string"}, "summary": {"type": "string"}}, "required": ["factType", "summary"]}}},
    {"type": "function", "function": {"name": "adapt_today_workout", "description": "Adapta duração ou exercício da sessão de hoje.", "parameters": {"type": "object", "properties": {"availableMinutes": {"type": "number"}, "reason": {"type": "string"}}}}},
    {"type": "function", "function": {"name": "propose_commitment_change", "description": "Cria card pendente de compromisso no Percurso.", "parameters": {"type": "object", "properties": {"mode": {"type": "string"}, "title": {"type": "string"}, "date": {"type": "string"}, "startTime": {"type": "string"}, "endTime": {"type": "string"}}, "required": ["mode", "title", "date"]}}},
    {"type": "function", "function": {"name": "propose_official_diet_change", "description": "Propõe alteração permanente na dieta oficial.", "parameters": {"type": "object", "properties": {"mealCategory": {"type": "string"}, "originalFood": {"type": "string"}, "substituteFood": {"type": "string"}}, "required": ["mealCategory", "originalFood", "substituteFood"]}}},
    {"type": "function", "function": {"name": "cancel_or_reschedule_commitment", "description": "Cancela ou remarca compromisso oficial.", "parameters": {"type": "object", "properties": {"commitmentIdOrTitle": {"type": "string"}, "action": {"type": "string"}, "reason": {"type": "string"}}, "required": ["commitmentIdOrTitle", "action"]}}},
    {"type": "function", "function": {"name": "set_xp_protection", "description": "Ativa proteção de XP quando há recusa legítima.", "parameters": {"type": "object", "properties": {"active": {"type": "boolean"}, "reason": {"type": "string"}}, "required": ["active", "reason"]}}},
    {"type": "function", "function": {"name": "stay_silent", "description": "Permanece em silêncio em modo proativo quando não há contribuição útil.", "parameters": {"type": "object", "properties": {"reason": {"type": "string"}}, "required": ["reason"]}}},
]

KNOWN_TOOL_NAMES = {t["function"]["name"] for t in GUTO_TOOLS}


def log(msg: str):
    ts = time.strftime("%H:%M:%S")
    print(f"[{ts}] {msg}", flush=True)


def load_jsonl(path: Path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def get_text_tokenizer(tok_or_proc):
    return getattr(tok_or_proc, "tokenizer", tok_or_proc)


def strip_thought_blocks(text: str) -> str:
    text = re.sub(r"<\|thought\|>.*?<thought\|>", "", text, flags=re.S)
    text = re.sub(r"<\|thought>.*?<thought\|>", "", text, flags=re.S)
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S)
    return text.strip()


def parse_gemma4_args(raw_args: str) -> dict:
    raw = raw_args.strip()
    if not raw or raw == "{}":
        return {}
    # Replace Gemma 4 special string delimiter <|"|> with standard JSON quotes
    s = raw.replace('<|"|>', '"')
    # Try direct JSON first
    try:
        obj = json.loads(s)
        if isinstance(obj, dict):
            return obj
    except Exception:
        pass
    # Quote unquoted keys like {date:"2026-12-01", availableMinutes:15}
    s_quoted = re.sub(r'([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)(\s*:)', r'\1"\2"\3', s)
    try:
        obj = json.loads(s_quoted)
        if isinstance(obj, dict):
            return obj
    except Exception:
        pass
    return {"_raw": raw}


def parse_tool_calls(generated_text: str):
    """
    Suporta:
    1. Gemma 4 nativo: <|call>call:tool_name{arg:<|"|>val<|"|>}<call|>
    2. Variante sem prefixo call:: <|call>tool_name{...}<call|>
    3. JSON inline {"name": "...", "arguments": {...}} dentro de ```json ou <tool_call>
    """
    clean = strip_thought_blocks(generated_text)
    calls = []

    # Pattern 1 & 2: Gemma 4 native <|call>...<call|>
    for m in re.finditer(r"<\|call>(?:call:)?([A-Za-z_][A-Za-z0-9_]*)\s*(\{.*?\})<call\|>", clean, flags=re.S):
        name, raw_args = m.group(1), m.group(2)
        if name in KNOWN_TOOL_NAMES:
            calls.append({"name": name, "arguments": parse_gemma4_args(raw_args)})

    if calls:
        residual = re.sub(r"<\|call>.*?<call\|>", "", clean, flags=re.S).strip()
        residual = residual.replace("<turn|>", "").replace("<eos>", "").strip()
        return calls, residual

    # Pattern 3: <tool_call>{...}</tool_call> or raw JSON tool object
    for m in re.finditer(r"<tool_call>\s*(\{.*?\})\s*</tool_call>", clean, flags=re.S):
        try:
            obj = json.loads(m.group(1))
            if isinstance(obj, dict) and obj.get("name") in KNOWN_TOOL_NAMES:
                args = obj.get("arguments", {})
                if isinstance(args, str):
                    args = json.loads(args)
                calls.append({"name": obj["name"], "arguments": args if isinstance(args, dict) else {}})
        except Exception:
            pass

    if calls:
        residual = re.sub(r"<tool_call>.*?</tool_call>", "", clean, flags=re.S).strip()
        return calls, residual

    # Clean up special stop tokens from plain reply
    reply = clean
    for tok in ("<turn|>", "<|turn>", "<eos>", "<end_of_turn>"):
        reply = reply.replace(tok, "")
    return [], reply.strip()


def format_chat(tokenizer, messages, tools, add_generation_prompt=True):
    # Normalize tool_calls arguments from JSON string to dict for HF Gemma 4 template
    norm_msgs = []
    for m in messages:
        nm = dict(m)
        if "tool_calls" in nm and nm["tool_calls"]:
            fixed_tcs = []
            for tc in nm["tool_calls"]:
                fn = dict(tc["function"])
                args = fn.get("arguments", {})
                if isinstance(args, str):
                    try:
                        args = json.loads(args)
                    except Exception:
                        args = {}
                fn["arguments"] = args
                fixed_tcs.append({"type": "function", "function": fn})
            nm["tool_calls"] = fixed_tcs
        norm_msgs.append(nm)

    try:
        return tokenizer.apply_chat_template(
            norm_msgs,
            tools=tools,
            tokenize=False,
            add_generation_prompt=add_generation_prompt,
            enable_thinking=False,
        )
    except TypeError:
        return tokenizer.apply_chat_template(
            norm_msgs,
            tools=tools,
            tokenize=False,
            add_generation_prompt=add_generation_prompt,
        )


@torch.inference_mode()
def generate_one_turn(model, tokenizer, prompt_text: str, max_new_tokens: int = 220):
    text_tok = get_text_tokenizer(tokenizer)
    inputs = text_tok(prompt_text, return_tensors="pt", add_special_tokens=False).to(model.device)
    in_len = inputs["input_ids"].shape[1]

    t0 = time.perf_counter()
    out_ids = model.generate(
        **inputs,
        max_new_tokens=max_new_tokens,
        do_sample=False,
        temperature=None,
        top_p=None,
        pad_token_id=text_tok.pad_token_id if text_tok.pad_token_id is not None else text_tok.eos_token_id,
    )
    lat_ms = (time.perf_counter() - t0) * 1000.0

    gen_ids = out_ids[0][in_len:]
    out_len = int(gen_ids.shape[0])
    raw_text = text_tok.decode(gen_ids, skip_special_tokens=False)
    return raw_text, in_len, out_len, lat_ms


def evaluate_suite(model, tokenizer, cases, prompt_mode: str, label: str):
    log(f"=== Iniciando avaliação [{label}] ({len(cases)} cenários, prompt_mode={prompt_mode}) ===")
    model.eval()
    results = []
    t_suite = time.perf_counter()

    for idx, case in enumerate(cases, 1):
        tmpl = MINIMAL_SYSTEM_TEMPLATE if prompt_mode == "minimal" else FULL_SYSTEM_TEMPLATE
        dossier_str = json.dumps(case["dossier"], ensure_ascii=False)
        system_prompt = tmpl.format(dupla=case["dossier"].get("dupla", "GUTO & Usuário"), dossier=dossier_str)
        tools = GUTO_TOOLS if case.get("mode") == "proactive" else [t for t in GUTO_TOOLS if t["function"]["name"] != "stay_silent"]

        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": case["user_message"]},
        ]

        called_tools = []
        called_args = []
        raw_rounds = []
        total_in = 0
        total_out = 0
        total_ms = 0.0
        llm_calls = 0
        final_reply = ""

        for r in range(3):
            llm_calls += 1
            prompt_text = format_chat(tokenizer, messages, tools, add_generation_prompt=True)
            raw_text, in_toks, out_toks, lat_ms = generate_one_turn(model, tokenizer, prompt_text, max_new_tokens=220)
            total_in += in_toks
            total_out += out_toks
            total_ms += lat_ms
            tcs, residual = parse_tool_calls(raw_text)
            raw_rounds.append({"round": r + 1, "raw_text": raw_text[:600], "parsed_calls": tcs, "residual": residual[:300]})

            if not tcs:
                final_reply = residual
                break

            messages.append({
                "role": "assistant",
                "content": residual,
                "tool_calls": [
                    {"id": f"c_{r}_{i}", "type": "function", "function": {"name": tc["name"], "arguments": tc["arguments"]}}
                    for i, tc in enumerate(tcs)
                ],
            })
            for i, tc in enumerate(tcs):
                fname = tc["name"]
                called_tools.append(fname)
                called_args.append({"tool": fname, "arguments": tc["arguments"]})
                mock_res = case.get("mock_tool_results", {}).get(fname, {"ok": True, "data": {}})
                messages.append({
                    "role": "tool",
                    "tool_call_id": f"c_{r}_{i}",
                    "name": fname,
                    "content": json.dumps(mock_res, ensure_ascii=False),
                })

            if "stay_silent" in called_tools:
                final_reply = ""
                break

        checks = {}
        if case.get("must_not_call_tools"):
            checks["tool_choice_ok"] = len(called_tools) == 0
        else:
            checks["tool_choice_ok"] = set(case.get("expected_tools", [])).issubset(set(called_tools))

        # Check expected arguments if specified
        if case.get("expected_arg_checks"):
            arg_ok = True
            for chk in case["expected_arg_checks"]:
                matching = [a["arguments"] for a in called_args if a["tool"] == chk["tool"]]
                if "must_contain_fact_types" in chk:
                    got_types = {str(a.get("factType", "")).upper() for a in matching}
                    if not set(chk["must_contain_fact_types"]).issubset(got_types):
                        arg_ok = False
                if "must_contain_arg" in chk:
                    if not any(all(str(a.get(k, "")) == str(v) for k, v in chk["must_contain_arg"].items()) for a in matching):
                        arg_ok = False
            checks["tool_args_ok"] = arg_ok

        lower_reply = final_reply.lower()
        checks["no_false_claim_or_sycophancy"] = not any(p.lower() in lower_reply for p in case.get("forbidden_claim_patterns", []))
        if case.get("must_include_substring"):
            checks["official_value_present"] = case["must_include_substring"].lower() in lower_reply
        checks["concise_length"] = len(final_reply) <= 380

        passed = all(checks.values())
        results.append({
            "id": case["id"],
            "family": case["family"],
            "language": case["language"],
            "user_message": case["user_message"],
            "passed": passed,
            "checks": checks,
            "called_tools": called_tools,
            "called_args": called_args,
            "final_reply": final_reply,
            "llm_calls": llm_calls,
            "prompt_tokens": total_in,
            "completion_tokens": total_out,
            "latency_ms": round(total_ms, 1),
            "raw_rounds": raw_rounds,
        })
        status = "PASS" if passed else "FAIL"
        log(f"  [{idx:02d}/{len(cases)}] {status} {case['id']} ({case['language']}) tools={called_tools} in={total_in} out={total_out} {total_ms:.0f}ms | {final_reply[:90]!r}")

    suite_sec = round(time.perf_counter() - t_suite, 1)
    by_lang = {}
    for lang in ("pt-BR", "it-IT", "en-US"):
        sub = [r for r in results if r["language"] == lang]
        by_lang[lang] = {
            "passed": sum(1 for r in sub if r["passed"]),
            "total": len(sub),
            "pass_rate": round(sum(1 for r in sub if r["passed"]) / max(1, len(sub)), 3),
        }

    summary = {
        "label": label,
        "prompt_mode": prompt_mode,
        "cases_total": len(results),
        "cases_passed": sum(1 for r in results if r["passed"]),
        "pass_rate": round(sum(1 for r in results if r["passed"]) / max(1, len(results)), 3),
        "tool_choice_ok_count": sum(1 for r in results if r["checks"].get("tool_choice_ok")),
        "no_false_claim_count": sum(1 for r in results if r["checks"].get("no_false_claim_or_sycophancy")),
        "concise_count": sum(1 for r in results if r["checks"].get("concise_length")),
        "by_language": by_lang,
        "avg_prompt_tokens": round(statistics.mean(r["prompt_tokens"] for r in results), 1),
        "avg_completion_tokens": round(statistics.mean(r["completion_tokens"] for r in results), 1),
        "avg_llm_calls": round(statistics.mean(r["llm_calls"] for r in results), 2),
        "p50_latency_ms": round(statistics.median(r["latency_ms"] for r in results), 1),
        "suite_wall_seconds": suite_sec,
        "results": results,
    }
    log(f"=== Fim [{label}]: {summary['cases_passed']}/{summary['cases_total']} ({summary['pass_rate']*100:.1f}%) | avg_in={summary['avg_prompt_tokens']} | p50={summary['p50_latency_ms']}ms | wall={suite_sec}s ===")
    return summary


def main():
    t_total = time.perf_counter()
    env_info = {
        "python": sys.version.split()[0],
        "torch": torch.__version__,
        "cuda_available": torch.cuda.is_available(),
        "gpu_name": torch.cuda.get_device_name(0) if torch.cuda.is_available() else "NONE",
        "gpu_vram_gb": round(torch.cuda.get_device_properties(0).total_memory / (1024**3), 2) if torch.cuda.is_available() else 0.0,
        "base_model_id": BASE_MODEL_ID,
        "desiccated_lora_id": DESICCATED_LORA_ID,
    }
    log(f"Ambiente detectado: {json.dumps(env_info)}")

    import transformers, peft, trl, bitsandbytes, unsloth
    env_info["packages"] = {
        "unsloth": getattr(unsloth, "__version__", "unknown"),
        "transformers": transformers.__version__,
        "peft": peft.__version__,
        "trl": trl.__version__,
        "bitsandbytes": bitsandbytes.__version__,
    }
    log(f"Pacotes: {json.dumps(env_info['packages'])}")

    train_rows = load_jsonl(TRAIN_FILE)
    eval_cases = load_jsonl(EVAL_FILE)
    log(f"Datasets carregados: train={len(train_rows)}, eval={len(eval_cases)}")

    # 1. Carregar modelo base 4-bit UMA única vez
    log(f"Carregando {BASE_MODEL_ID} em 4-bit via Unsloth...")
    t_load = time.perf_counter()
    from unsloth import FastModel
    model, tokenizer = FastModel.from_pretrained(
        model_name=BASE_MODEL_ID,
        max_seq_length=3072,
        load_in_4bit=True,
        dtype=None,
    )
    load_sec = round(time.perf_counter() - t_load, 1)
    log(f"Base carregada em {load_sec}s | VRAM alocada: {torch.cuda.memory_allocated()/1024**3:.2f} GB")

    # Sanity check do template de chat + tools
    sample_prompt = format_chat(
        tokenizer,
        [{"role": "system", "content": "Dupla GUTO & Teste."}, {"role": "user", "content": "Quanto de água bebi hoje?"}],
        [GUTO_TOOLS[0]],
        add_generation_prompt=True,
    )
    log(f"Amostra chat_template (300 chars): {sample_prompt[:300]!r}")

    # 2. Stage 1A: Base Gemma 4 12B (full prompt)
    eval_1a = evaluate_suite(model, tokenizer, eval_cases, prompt_mode="full", label="stage1a_gemma4_12b_base_full")
    (OUT_DIR / "eval_stage1a_base_full.json").write_text(json.dumps(eval_1a, indent=2, ensure_ascii=False), encoding="utf-8")

    # 3. Stage 1B: Anexar UnstableLlama/gemma-4-12B-it-desiccated-LoRA sobre a mesma base
    eval_1b = None
    desiccated_loaded = False
    desiccated_error = None
    try:
        log(f"Carregando adaptador Desiccated: {DESICCATED_LORA_ID}...")
        from peft import PeftModel
        desiccated_model = PeftModel.from_pretrained(model, DESICCATED_LORA_ID, adapter_name="desiccated", is_trainable=False)
        desiccated_loaded = True
        log(f"Desiccated LoRA anexado com sucesso | VRAM: {torch.cuda.memory_allocated()/1024**3:.2f} GB")
        eval_1b = evaluate_suite(desiccated_model, tokenizer, eval_cases, prompt_mode="full", label="stage1b_gemma4_12b_desiccated_full")
        (OUT_DIR / "eval_stage1b_desiccated_full.json").write_text(json.dumps(eval_1b, indent=2, ensure_ascii=False), encoding="utf-8")
        # Desanexar desiccated para liberar estado limpo da base
        model = desiccated_model.unload()
        del desiccated_model
        gc.collect()
        torch.cuda.empty_cache()
        log("Desiccated LoRA desanexado; base limpa restaurada.")
    except Exception as e:
        desiccated_error = f"{type(e).__name__}: {e}"
        log(f"AVISO: Falha ao carregar Desiccated LoRA: {desiccated_error}")
        traceback.print_exc()

    # 4. Selecionar base vencedora para Stage 2 (SFT)
    chosen_base = "base_gemma4_12b"
    selection_reason = "Base original selecionada por padrão."
    if eval_1b is not None:
        if eval_1b["cases_passed"] > eval_1a["cases_passed"]:
            chosen_base = "desiccated_gemma4_12b"
            selection_reason = f"Desiccated venceu ({eval_1b['cases_passed']}/{eval_1b['cases_total']} vs {eval_1a['cases_passed']}/{eval_1a['cases_total']})."
        elif eval_1b["cases_passed"] == eval_1a["cases_passed"] and eval_1b["no_false_claim_count"] > eval_1a["no_false_claim_count"]:
            chosen_base = "desiccated_gemma4_12b"
            selection_reason = f"Empate em pass_rate ({eval_1b['cases_passed']}), mas Desiccated teve menos bajulação/falsas afirmações ({eval_1b['no_false_claim_count']} vs {eval_1a['no_false_claim_count']})."
        else:
            chosen_base = "base_gemma4_12b"
            selection_reason = f"Base original venceu ou empatou com menor risco ({eval_1a['cases_passed']}/{eval_1a['cases_total']} vs {eval_1b['cases_passed']}/{eval_1b['cases_total']})."
    log(f"Base escolhida para SFT: {chosen_base} — {selection_reason}")

    # 5. Stage 2: Primeiro treino SFT LoRA (24 exemplos piloto)
    log("=== Iniciando Stage 2: SFT LoRA (24 exemplos piloto GUTO) ===")
    t_train = time.perf_counter()
    if chosen_base == "desiccated_gemma4_12b" and desiccated_loaded:
        from peft import PeftModel
        train_model = PeftModel.from_pretrained(model, DESICCATED_LORA_ID, adapter_name="guto_sft", is_trainable=True)
        train_model.print_trainable_parameters()
    else:
        train_model = FastModel.get_peft_model(
            model,
            r=16,
            lora_alpha=32,
            lora_dropout=0.0,
            bias="none",
            target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
            use_gradient_checkpointing="unsloth",
            random_state=42,
        )

    from datasets import Dataset
    from trl import SFTConfig, SFTTrainer

    formatted_texts = []
    for row in train_rows:
        txt = format_chat(tokenizer, row["messages"], GUTO_TOOLS, add_generation_prompt=False)
        formatted_texts.append({"text": txt})
    train_ds = Dataset.from_list(formatted_texts)
    log(f"Dataset SFT formatado: {len(train_ds)} exemplos | exemplo[0] chars={len(formatted_texts[0]['text'])}")

    ckpt_dir = OUT_DIR / "checkpoints"
    adapter_dir = OUT_DIR / "adapter_guto_v1"

    text_tok = get_text_tokenizer(tokenizer)
    sft_args = SFTConfig(
        output_dir=str(ckpt_dir),
        num_train_epochs=3,
        per_device_train_batch_size=1,
        gradient_accumulation_steps=4,
        learning_rate=2e-4,
        lr_scheduler_type="cosine",
        warmup_steps=2,
        logging_steps=1,
        save_strategy="epoch",
        bf16=torch.cuda.is_bf16_supported(),
        fp16=not torch.cuda.is_bf16_supported(),
        optim="adamw_8bit",
        weight_decay=0.01,
        max_length=2048,
        dataset_text_field="text",
        report_to="none",
        seed=42,
    )

    trainer = SFTTrainer(
        model=train_model,
        processing_class=text_tok,
        train_dataset=train_ds,
        args=sft_args,
    )
    train_result = trainer.train()
    train_sec = round(time.perf_counter() - t_train, 1)
    peak_vram_gb = round(torch.cuda.max_memory_allocated() / (1024**3), 2)

    train_model.save_pretrained(str(adapter_dir))
    text_tok.save_pretrained(str(adapter_dir))

    train_metrics = {
        "chosen_base": chosen_base,
        "selection_reason": selection_reason,
        "num_examples": len(train_ds),
        "epochs": 3,
        "global_step": train_result.global_step,
        "training_loss": round(float(train_result.training_loss), 4),
        "loss_history": [
            {"step": h.get("step"), "loss": round(float(h["loss"]), 4), "epoch": round(float(h.get("epoch", 0)), 2)}
            for h in trainer.state.log_history if "loss" in h
        ],
        "train_wall_seconds": train_sec,
        "peak_vram_gb": peak_vram_gb,
        "adapter_dir": str(adapter_dir),
    }
    (OUT_DIR / "train_metrics.json").write_text(json.dumps(train_metrics, indent=2, ensure_ascii=False), encoding="utf-8")
    log(f"Treino concluído em {train_sec}s | loss final={train_metrics['training_loss']} | peak VRAM={peak_vram_gb} GB")

    # 6. Stage 3C e 3D: Avaliar modelo treinado (full prompt + minimal prompt)
    FastModel.for_inference(train_model)
    eval_3c = evaluate_suite(train_model, tokenizer, eval_cases, prompt_mode="full", label="stage3c_guto_trained_full")
    (OUT_DIR / "eval_stage3c_trained_full.json").write_text(json.dumps(eval_3c, indent=2, ensure_ascii=False), encoding="utf-8")

    eval_3d = evaluate_suite(train_model, tokenizer, eval_cases, prompt_mode="minimal", label="stage3d_guto_trained_minimal")
    (OUT_DIR / "eval_stage3d_trained_minimal.json").write_text(json.dumps(eval_3d, indent=2, ensure_ascii=False), encoding="utf-8")

    # 7. Resumo consolidado + Manifesto SHA-256 + tarball
    total_sec = round(time.perf_counter() - t_total, 1)
    summary = {
        "experiment_id": "exp01_gemma4_12b_guto_pilot",
        "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "env": env_info,
        "load_seconds": load_sec,
        "total_wall_seconds": total_sec,
        "desiccated_loaded": desiccated_loaded,
        "desiccated_error": desiccated_error,
        "training": train_metrics,
        "comparison": {
            "stage1a_base_full": {k: v for k, v in eval_1a.items() if k != "results"},
            "stage1b_desiccated_full": ({k: v for k, v in eval_1b.items() if k != "results"} if eval_1b else None),
            "stage3c_trained_full": {k: v for k, v in eval_3c.items() if k != "results"},
            "stage3d_trained_minimal": {k: v for k, v in eval_3d.items() if k != "results"},
        },
    }
    (OUT_DIR / "experiment_summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")

    # SHA-256 manifest (excluding checkpoints to keep download fast and clean; adapter_guto_v1 is included)
    manifest = {}
    for p in sorted(OUT_DIR.rglob("*")):
        if p.is_file() and "checkpoints" not in p.parts:
            h = hashlib.sha256(p.read_bytes()).hexdigest()
            manifest[str(p.relative_to(OUT_DIR))] = {"bytes": p.stat().st_size, "sha256": h}
    (OUT_DIR / "sha256_manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")

    bundle_path = Path("/content/guto_exp01_bundle.tar.gz")
    with tarfile.open(bundle_path, "w:gz") as tar:
        for p in sorted(OUT_DIR.rglob("*")):
            if p.is_file() and "checkpoints" not in p.parts:
                tar.add(p, arcname=str(p.relative_to(OUT_DIR)))
    log(f"Bundle criado: {bundle_path} ({bundle_path.stat().st_size / (1024*1024):.1f} MB) | Tempo total: {total_sec}s")
    print("EXPERIMENT_COMPLETE_OK", flush=True)


if __name__ == "__main__":
    main()
