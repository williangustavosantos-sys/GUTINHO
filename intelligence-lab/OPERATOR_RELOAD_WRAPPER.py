import json, os, subprocess, sys, time
env = dict(os.environ)
env["GUTO_DATA_ROOT"] = "/content/guto_data"
env["GUTO_LAB_DIR"] = "/content/guto_run"
log = open("/content/guto_run/reload_stdout.log", "w")
p = subprocess.Popen([sys.executable, "/content/guto_run/reload_script.py"],
                     stdout=log, stderr=subprocess.STDOUT, env=env,
                     start_new_session=True, cwd="/content/guto_run")
open("/content/guto_run/spawn.json", "w").write(
    json.dumps({"pid": p.pid, "started_at": time.time()}))
print("SPAWNED", p.pid, flush=True)
