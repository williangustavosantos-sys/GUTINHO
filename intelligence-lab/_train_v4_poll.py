import os
try:
    _pid = open('/content/guto_run/train.pid').read().strip()
except Exception:
    _pid = ''
try:
    _st = open(f'/proc/{_pid}/stat').read().rsplit(')', 1)[-1].split()[0] if _pid.isdigit() else ''
except Exception:
    _st = ''
print('PID_STATUS', 'ALIVE' if _st and _st != 'Z' else 'DEAD', _pid, _st, flush=True)
try:
    print(open('/content/guto_run/train.log').read()[-6000:], flush=True)
except Exception as _e:
    print('NO_LOG', _e, flush=True)
