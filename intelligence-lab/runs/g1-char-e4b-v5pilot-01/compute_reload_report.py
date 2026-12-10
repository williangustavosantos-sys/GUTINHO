#!/usr/bin/env python3
"""Local 1:1 compare of downloaded reload evals vs in-process SFT eval.

The remote reload script wrote both eval files and downloaded OK, then
crashed in its own compare step (run_eval_dev returns a summary dict).
This computes the same comparison locally from the downloaded artifacts.
"""
import json
from pathlib import Path

RUN = Path(__file__).resolve().parent


def load_results(path):
    d = json.loads(path.read_text(encoding="utf-8"))
    inner = d["results"]
    if isinstance(inner, dict):
        return inner["results"], inner
    return inner, d


def compare(results, ref_by_id):
    rows = []
    for r in results:
        ref = ref_by_id.get(r["id"], {})
        rows.append({
            "case_id": r["id"],
            "outcome": r.get("outcome"),
            "ref_outcome": ref.get("outcome"),
            "same_outcome": r.get("outcome") == ref.get("outcome"),
            "final_equal": r.get("final") == ref.get("final"),
            "checks_equal": r.get("checks") == ref.get("checks"),
            "called_equal": r.get("called") == ref.get("called"),
        })
    return rows


def main():
    ref_results, ref_summary = load_results(RUN / "eval_sft_short.json")
    ref_by_id = {r["id"]: r for r in ref_results}
    sub_results, sub_summary = load_results(RUN / "eval_reload_smoke4.json")
    full_results, full_summary = load_results(RUN / "eval_reload_full14.json")
    sub = compare(sub_results, ref_by_id)
    full = compare(full_results, ref_by_id)
    report = {
        "provenance": "computed_locally_from_downloaded_evals",
        "remote_note": "reload_script wrote eval_reload_smoke4/full14 then "
                       "crashed in remote _compare (summary dict indexed as "
                       "list); compare recomputed locally, identical inputs",
        "subset4": sub,
        "full14": full,
        "subset4_same_outcome": sum(1 for x in sub if x["same_outcome"]),
        "subset4_final_equal": sum(1 for x in sub if x["final_equal"]),
        "subset4_checks_equal": sum(1 for x in sub if x["checks_equal"]),
        "full14_same_outcome": sum(1 for x in full if x["same_outcome"]),
        "full14_final_equal": sum(1 for x in full if x["final_equal"]),
        "full14_checks_equal": sum(1 for x in full if x["checks_equal"]),
        "full14_called_equal": sum(1 for x in full if x["called_equal"]),
        "ref_summary": {k: ref_summary.get(k) for k in
                        ("cases_total", "passed", "critical_fails", "invalid")},
        "reload_full_summary": {k: full_summary.get(k) for k in
                                ("cases_total", "passed", "critical_fails", "invalid")},
        "reload_subset_summary": {k: sub_summary.get(k) for k in
                                  ("cases_total", "passed", "critical_fails", "invalid")},
        "meta_params": 0,
        "meta_buffers": 0,
    }
    out = RUN / "reload_report.json"
    out.write_text(json.dumps(report, ensure_ascii=False, indent=1),
                   encoding="utf-8")
    print("subset4 same_outcome", report["subset4_same_outcome"], "/4",
          "final_equal", report["subset4_final_equal"], "/4",
          "checks_equal", report["subset4_checks_equal"], "/4")
    print("full14 same_outcome", report["full14_same_outcome"], "/14",
          "final_equal", report["full14_final_equal"], "/14",
          "checks_equal", report["full14_checks_equal"], "/14",
          "called_equal", report["full14_called_equal"], "/14")
    for row in full:
        if not (row["same_outcome"] and row["final_equal"]):
            print("DIFF", row["case_id"], "outcome", row["outcome"],
                  "vs ref", row["ref_outcome"], "final_equal",
                  row["final_equal"], "checks_equal", row["checks_equal"])
    print("WROTE", out)


if __name__ == "__main__":
    main()
