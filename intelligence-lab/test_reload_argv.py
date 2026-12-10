#!/usr/bin/env python3
"""Teste estático dos argv do OPERATOR_RELOAD_V5 (Missão 1m, item 1).

Trava as construções provadas (`colab new -s ... --gpu L4`, exec -f,
upload/download/stop) antes de qualquer provisionamento.
"""
import OPERATOR_RELOAD_V5 as R

S = R.SESSION


def test_argv_new():
    assert R.argv_new() == ["colab", "new", "-s", S, "--gpu", "L4"]


def test_argv_upload_download_exec_stop():
    assert R.argv_upload("L", "R") == ["colab", "upload", "-s", S, "L", "R"]
    assert R.argv_download("R", "L") == ["colab", "download", "-s", S, "R", "L"]
    assert R.argv_exec("S.py", 120) == ["colab", "exec", "-s", S, "-f", "S.py",
                                        "--timeout", "120"]
    assert R.argv_exec("S.py", 180) == ["colab", "exec", "-s", S, "-f", "S.py",
                                        "--timeout", "180"]
    assert R.argv_stop() == ["colab", "stop", "-s", S]


def test_no_sessions_subcommand():
    for argv in (R.argv_new(), R.argv_stop(), R.argv_upload("L", "R"),
                 R.argv_download("R", "L"), R.argv_exec("S.py", 120)):
        assert "sessions" not in argv
        assert argv[0] == "colab"


def test_self_check():
    R.self_check_argv()


def test_uploads_all_shape():
    ups = R.uploads_all()
    remotes = [r for _l, r in ups]
    assert remotes == [
        "/content/guto_run/reload_script.py",
        "/content/guto_run/wrapper.py",
        "/content/guto_run/adapter_sft.zip",
        "/content/guto_data/dev14_cases.json",
        "/content/guto_data/eval_sft_short.json",
    ]
    for local, _r in ups:
        assert "holdout" not in str(local).lower()


if __name__ == "__main__":
    test_argv_new()
    test_argv_upload_download_exec_stop()
    test_no_sessions_subcommand()
    test_self_check()
    test_uploads_all_shape()
    print("ARGV_STATIC_OK")
