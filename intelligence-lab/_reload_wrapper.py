import os, subprocess, sys
os.environ['GUTO_DATA_ROOT'] = '/content/guto_data'
os.environ['GUTO_LAB_DIR'] = '/content/guto_run'
os.environ['PYTHONUNBUFFERED'] = '1'
_log = open('/content/guto_run/reload_stdout.log', 'w')
_p = subprocess.Popen([sys.executable, '/content/guto_run/reload_script.py'], stdout=_log, stderr=subprocess.STDOUT, start_new_session=True, cwd='/content/guto_run')
open('/content/guto_run/reload.pid', 'w').write(str(_p.pid))
print('DETACHED_PID', _p.pid, flush=True)
