import os, subprocess, sys
os.environ['GUTO_DATA_ROOT'] = '/content/guto_data'
os.environ['GUTO_LAB_DIR'] = '/content/guto_run'
os.environ.setdefault('PYTORCH_CUDA_ALLOC_CONF', 'expandable_segments:True')
os.environ['PYTHONUNBUFFERED'] = '1'
sys.argv = ['train_v4.py']
_log = open('/content/guto_run/train.log', 'w')
_p = subprocess.Popen([sys.executable, '/content/guto_run/train_v4.py'], stdout=_log, stderr=subprocess.STDOUT, start_new_session=True)
open('/content/guto_run/train.pid', 'w').write(str(_p.pid))
print('DETACHED_PID', _p.pid, flush=True)
