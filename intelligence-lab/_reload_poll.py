import json, os
_pid = open('/content/guto_run/reload.pid').read().strip()
_p = '/content/guto_run/reload_stdout.log'
_s = open(_p, encoding='utf-8', errors='replace').read() if os.path.exists(_p) else ''
print(json.dumps({'size': len(_s), 'alive': os.path.exists('/proc/' + _pid), 'reload_ok': 'RELOAD_OK' in _s, 'tail': _s[-400:]}))
