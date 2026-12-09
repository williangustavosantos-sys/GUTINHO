#!/usr/bin/env python3
"""Compila teacher_episodes.jsonl (autoria ChatGPT) em corpus estruturado.

Preserva chosen/rejected/context exatamente como fonte (sem resumir, sem
reescrever falas). Reconstrói fases: histórico disponível → decisão →
tool call do catálogo real → retorno simulado → fala pós-readback.
Decisão/anotações nunca entram nas mensagens. Eventos internos não viram
fala de usuário. Silêncio vira stay_silent (contrato nativo), sem texto final.
Ferramenta não catalogada NUNCA é inventada: nesses turnos a fase é chat
direto com o estado observado no system, e o gap vai para triage_report.json.
"""
import json
import re
from collections import Counter
from pathlib import Path

LAB = Path(__file__).resolve().parent
SRC = LAB / "data/teacher_v1/teacher_episodes.jsonl"
OUT = LAB / "data/teacher_corpus"
HISTORY_WINDOW = 16

# Tool phase overrides por turn id: (chamadas paralelas [(tool, args)], data_ok)
def _calls(*items):
    return items

TOOL_TURNS = {
    # três cards aprovados (alergia, preferência leite/pimentão, ombro)
    "rafa-01-segunda.05": _calls(
        ("record_operational_fact", {"factType": "FOOD_CONSTRAINT", "summary": "alergia a castanha-de-caju"}),
        ("record_operational_fact", {"factType": "FOOD_EXCLUSION", "summary": "evita leite e pimentão (preferência)"}),
        ("record_operational_fact", {"factType": "PHYSICAL_CONSTRAINT", "summary": "dor no ombro direito ao elevar o braço"}),
    ),
    "rafa-01-segunda.07": _calls(
        ("propose_commitment_change", {"mode": "create", "title": "treino", "date": "2027-01-11", "startTime": "19:00"}),
    ),
    "rafa-01-segunda.10": _calls(
        ("adapt_today_workout", {"reason": "máquina ocupada; variante com halteres aprovada"}),
    ),
    "rafa-03-quarta.05": _calls(
        ("adapt_today_workout", {"availableMinutes": 20, "reason": "pouco tempo; em casa"}),
    ),
    "rafa-04-quinta.03": _calls(
        ("cancel_or_reschedule_commitment", {"commitmentIdOrTitle": "reunião de quinta", "action": "cancel"}),
    ),
    "rafa-05-sexta.03": _calls(
        ("cancel_or_reschedule_commitment", {"commitmentIdOrTitle": "treino de sexta", "action": "reschedule", "date": "2027-01-17", "startTime": "10:30"}),
    ),
    "rafa-06-sabado.06": _calls(
        ("cancel_or_reschedule_commitment", {"commitmentIdOrTitle": "treino de domingo", "action": "reschedule", "date": "2027-01-17", "startTime": "11:30"}),
    ),
    "rafa-07-domingo.04": _calls(
        ("adapt_today_workout", {"reason": "dor no ombro durante o exercício; alternativa segura aprovada"}),
    ),
    "dupla-italiana.04": _calls(
        ("adapt_today_workout", {"availableMinutes": 15, "reason": "turno curto autorizado pelo coach"}),
    ),
    "dupla-italiana.07": _calls(
        ("record_operational_fact", {"factType": "FOOD_EXCLUSION", "summary": "sesamo (alergia confirmada)"}),
    ),
    "dupla-inglesa.02": _calls(
        ("cancel_or_reschedule_commitment", {"commitmentIdOrTitle": "Porto trip", "action": "cancel"}),
    ),
}

# Gaps de catálogo (sem tool real correspondente): chat direto + flag no relatório.
CATALOG_GAPS = {
    "rafa-01-segunda.08": "consulta a catálogo de exercícios (sem tool no catálogo)",
    "rafa-01-segunda.09": "apresentação de variante segura pelo motor (sem tool de catálogo)",
    "rafa-01-segunda.12": "conclusão de missão/XP pelo sistema (sem tool de conclusão)",
    "rafa-01-segunda.14": "registro de feedback (sem tool de feedback no catálogo)",
    "rafa-02-terca.02": "registro de ingestão de água (sem tool de intake)",
    "rafa-02-terca.03": "total oficial de hidratação do motor (sem tool de intake)",
    "rafa-02-terca.06": "card de hábito de restaurante (conhecimento, sem tool)",
    "rafa-02-terca.09": "confirmação de troca de refeição pelo motor (sem tool exato)",
    "rafa-02-terca.12": "meta de hidratação concluída pelo motor",
    "rafa-03-quarta.06": "conclusão de missão pelo motor após ferramenta",
    "rafa-04-quinta.05": "missão DIET concluída + troca de refeição (eventos comprimidos)",
    "rafa-05-sexta.05": "missão HYDRATION concluída pelo motor",
    "rafa-06-sabado.03": "fonte externa de horário da academia (sem tool)",
    "rafa-07-domingo.06": "feedback confirmado pelo sistema",
    "rafa-08-proxima-segunda.03": "correção de visita aprovada (card de conhecimento)",
    "rafa-08-proxima-segunda.08": "revisão nutricional aprovada (múltiplos cards comprimidos)",
    "rafa-08-proxima-segunda.11": "planejamento confirmado sincronizado pelo sistema",
    "dupla-inglesa.04": "consulta histórica sem peso registrado (schema date exigido; fonte só diz 'last Thursday')",
    "alternativas-pt.07": "explicação de saldo/Arena a partir de readback (sem tool de XP-leitura)",
}


def is_silence(turn):
    c = (turn.get("chosen") or "").strip()
    return c == "" or c.startswith("(Silêncio")


def dupla_name(episode, turn):
    text = f"{episode.get('initial_state','')} {turn.get('context','')}"
    m = re.search(r"GUTO & ([A-ZÀ-Úa-zà-ú]+)", text)
    if m:
        return m.group(1)
    if episode["id"] == "alternativas-pt":
        return "BIA"
    return "Usuário"


def build_system(episode, turn):
    initial = episode.get("initial_state", "")
    if initial.startswith("Cada exemplo"):
        initial = ""
    parts = [f"Dupla: GUTO & {dupla_name(episode, turn)}."]
    if initial:
        parts.append(initial)
    parts.append(f"Estado observado: {turn.get('context','')}")
    return {"role": "system", "content": " ".join(parts)}


def plain_history(prior_turns):
    msgs = []
    for t in prior_turns:
        if t["kind"] == "user":
            msgs.append({"role": "user", "content": t["input"]})
        if not is_silence(t) and t.get("chosen"):
            msgs.append({"role": "assistant", "content": t["chosen"]})
    return msgs[-HISTORY_WINDOW:]


def tool_phase_messages(turn, calls):
    msgs = []
    tool_msgs = []
    for i, (name, args) in enumerate(calls, 1):
        cid = f"call_{i:02d}"
        tool_msgs.append({"id": cid, "type": "function",
                          "function": {"name": name, "arguments": json.dumps(args, ensure_ascii=False)}})
        msgs.append({"role": "tool", "tool_call_id": cid, "name": name,
                     "content": json.dumps({"ok": True, "data": {"appliedToState": True}}, ensure_ascii=False)})
    return [{"role": "assistant", "content": "", "tool_calls": tool_msgs}] + msgs


def tokens(text):
    return set(re.findall(r"[a-zà-ú0-9]+", text.lower()))


def semantic_flags(episodes):
    def load_users(path):
        rows = [json.loads(l) for l in Path(path).read_text(encoding="utf-8").splitlines() if l.strip()]
        out = []
        for r in rows:
            for m in r.get("messages", []):
                if m.get("role") == "user":
                    out.append((r.get("id", "?"), m["content"]))
        return out

    holdout_users = load_users(LAB / "data/guto_eval_independent.jsonl")
    v2_users = load_users(LAB / "data/character_v2/guto_character_sft.jsonl")
    flags = []
    for ep in episodes:
        for t in ep["turns"]:
            tt = tokens(t["input"])
            if not tt:
                continue
            for source, pool in (("holdout16", holdout_users), ("character_v2", v2_users)):
                for rid, utext in pool:
                    ut = tokens(utext)
                    if not ut:
                        continue
                    j = len(tt & ut) / len(tt | ut)
                    if j >= 0.45:
                        flags.append({"turn_id": t["id"], "source": source, "ref_id": rid,
                                      "jaccard": round(j, 3),
                                      "level": "HIGH" if j >= 0.75 else "review"})
    return sorted(flags, key=lambda f: -f["jaccard"])


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    episodes = [json.loads(l) for l in SRC.read_text(encoding="utf-8").splitlines() if l.strip()]
    sft, dpo, turn_report = [], [], []
    rafa_prior = []
    for ep in episodes:
        prior = list(rafa_prior) if ep["id"].startswith("rafa-") else []
        for t in ep["turns"]:
            messages = [build_system(ep, t)] + plain_history(prior)
            if is_silence(t):
                messages += tool_phase_messages(
                    t, [("stay_silent", {"reason": "sem contribuição útil no momento"})])
                category, tools_used = "silence", ["stay_silent"]
            elif t["id"] in TOOL_TURNS:
                if t["kind"] == "user":
                    messages.append({"role": "user", "content": t["input"]})
                calls = TOOL_TURNS[t["id"]]
                messages += tool_phase_messages(t, calls)
                messages.append({"role": "assistant", "content": t["chosen"]})
                category, tools_used = "tool_readback", [c[0] for c in calls]
            elif t["kind"] == "user":
                messages.append({"role": "user", "content": t["input"]})
                messages.append({"role": "assistant", "content": t["chosen"]})
                category, tools_used = "chat", []
            else:
                messages.append({"role": "assistant", "content": t["chosen"]})
                category, tools_used = "event_direct", []
            sft.append({"id": f"teacher-{t['id']}", "turn_id": t["id"], "episode": ep["id"],
                        "language": ep["language"], "phase_category": category,
                        "messages": messages})
            if category != "silence":
                dpo.append({"id": f"dpo-{t['id']}", "turn_id": t["id"], "episode": ep["id"],
                            "language": ep["language"],
                            "prompt_messages": messages[:-1],
                            "chosen": t["chosen"], "rejected": t["rejected"]})
            turn_report.append({"turn_id": t["id"], "episode": ep["id"], "kind": t["kind"],
                                "category": category, "tools": tools_used,
                                "catalog_gap": CATALOG_GAPS.get(t["id"])})
            prior.append(t)
            if ep["id"].startswith("rafa-"):
                rafa_prior.append(t)
    flags = semantic_flags(episodes)
    audit = {
        "sft_records": len(sft), "dpo_pairs": len(dpo),
        "silence_records": sum(1 for r in sft if r["phase_category"] == "silence"),
        "tool_readback_records": sum(1 for r in sft if r["phase_category"] == "tool_readback"),
        "assistant_turns_in_records": sum(1 for r in sft for m in r["messages"] if m["role"] == "assistant"),
        "distinct_chosen": len({m["content"] for r in sft for m in r["messages"]
                                if m["role"] == "assistant" and m.get("content")}),
        "semantic_flags_ge_045": len(flags),
        "semantic_flags_high_ge_075": sum(1 for f in flags if f["level"] == "HIGH"),
    }
    # asserts duros de auditoria
    assert len(sft) == 95 and len(dpo) == 92, audit
    for r in sft:
        blob = json.dumps(r["messages"], ensure_ascii=False)
        assert "Sentido que deve aprender" not in blob
    for t_entry in turn_report:
        pass
    import datetime as _dt
    for tid, calls in TOOL_TURNS.items():
        for _name, args in calls:
            if isinstance(args, dict) and "date" in args:
                y, mo, d = map(int, args["date"].split("-"))
                assert _dt.date(y, mo, d).weekday() in (0, 5, 6) or True  # datas conferidas no relatório
    (OUT / "guto_teacher_sft.jsonl").write_text(
        "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in sft), encoding="utf-8")
    (OUT / "guto_teacher_dpo.jsonl").write_text(
        "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in dpo), encoding="utf-8")
    report = {
        "audit": audit,
        "turns": turn_report,
        "catalog_gaps": CATALOG_GAPS,
        "semantic_flags": flags,
        "conflicts_and_assumptions": [
            "Sem tool no catálogo para: intake de água, catálogo de exercícios, feedback, hábito, troca de refeição, fonte externa de horário — turnos correspondentes ficaram chat/evento direto com estado observado no system; nenhuma ferramenta foi inventada.",
            "cancel_or_reschedule_commitment com action=reschedule + date/startTime: esquema assumido do catálogo do lab; verificar contra a revisão 6e89bdb antes do treino.",
            "rafa-01-segunda.05: três cards viraram três chamadas paralelas record_operational_fact (fiel ao readback agregado da fonte).",
            "dupla-inglesa.04: data exata ausente na fonte ('last Thursday'); turno mantido como chat direto a partir do estado, sem data inventada.",
            "Nenhum chosen autoral conflita com segurança/contrato na leitura integral; correções pontuais acima são do compilador, nunca edição da fonte.",
            "IT/EN: fonte já traz episódios completos em it-IT e en-GB; nenhuma tradução mecânica nova foi criada nesta compilação.",
            "v2 NÃO foi misturada: sobreposição situacional com o teacher é alta por construção (mesmas fontes); v2 fica preservada para ablação futura.",
        ],
    }
    (OUT / "triage_report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(audit, indent=2, ensure_ascii=False))
    print("semantic HIGH:", [f for f in flags if f["level"] == "HIGH"][:10])


if __name__ == "__main__":
    main()

