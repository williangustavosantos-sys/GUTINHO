import json, os, sys, time, subprocess, threading
from pathlib import Path
import colab_g1_watchdog as w
RUN='g1-20261209-d'
CAP=4.82
MARGIN=0.75
ROOT=Path(__file__).resolve().parent
# Limit wall time as well as units, allowing time for stop/collection.
original_budget=w.compute_budget
def bounded_budget(rate_per_hour,cap_units=CAP,margin_units=MARGIN,provisioning_min=0.0,reserve_min=2.0,min_script_min=3.0):
    if rate_per_hour<=0:raise ValueError('unknown rate')
    effective_cap=min(cap_units, rate_per_hour*40/60)
    effective_margin=min(margin_units,effective_cap*0.2)
    return original_budget(rate_per_hour,effective_cap,effective_margin,provisioning_min,reserve_min,min_script_min)
w.compute_budget=bounded_budget
class VisibleRunner(w.SubprocessRunner):
    def __call__(self,cmd,timeout=None):
        print(time.strftime('%H:%M:%S'), 'colab', ' '.join(cmd[1:]),flush=True)
        rc,out,err=super().__call__(cmd,timeout=timeout)
        if out: print(out[-6000:],flush=True)
        if err: print(err[-2000:],file=sys.stderr,flush=True)
        print('RC',rc,flush=True)
        return rc,out,err
class Operator(w.Watchdog):
    def _upload_all(self,session):
        # Headless Colab: explicitly create dirs before using Contents API.
        code="from pathlib import Path\nPath('/content/guto_run').mkdir(parents=True,exist_ok=True)\nPath('/content/guto_data').mkdir(parents=True,exist_ok=True)\nprint('GUTO_REMOTE_DIRS_OK')"
        rc,out,err=self._exec_snippet(session,code,timeout=45)
        if rc or 'GUTO_REMOTE_DIRS_OK' not in out:raise RuntimeError('remote dirs unconfirmed')
        super()._upload_all(session)
        code="import hashlib\nfrom pathlib import Path\nassert hashlib.sha256(Path('/content/guto_data/guto_pilot_train.jsonl').read_bytes()).hexdigest()=='acb7e785b91ed2cb4ed2b6a2f40c9fbfda7d8e25eb73d08e95dc59c5403e9e81'\nassert hashlib.sha256(Path('/content/guto_data/guto_eval_independent.jsonl').read_bytes()).hexdigest()=='71fbb115e0584f92525dd0565d5cb43fae8c7f14c935a4ef9efa0136d2f4776b'\nprint('GUTO_REMOTE_HASHES_OK')"
        rc,out,err=self._exec_snippet(session,code,timeout=45)
        if rc or 'GUTO_REMOTE_HASHES_OK' not in out:raise RuntimeError('remote dataset hashes unconfirmed')
    def _exec_snippet(self,session,code,timeout):
        # Preserve partial per-case checkpoints independently of final downloads.
        if 'runpy.run_path' not in code:return super()._exec_snippet(session,code,timeout)
        done=threading.Event()
        def collect():
            while not done.wait(40):
                for name in ('results_base.json','status.json'):
                    remote=f'/content/guto_run/runs/{RUN}/{name}'
                    local=ROOT/f'g1_live_{RUN}_{name}'
                    tmp=local.with_suffix('.partial')
                    try:
                        p=subprocess.run(self._cmd('download','-s',session,remote,str(tmp)),capture_output=True,text=True,timeout=18)
                        if p.returncode==0:
                            data=json.loads(tmp.read_text()); os.replace(tmp,local)
                            print('CHECKPOINT',name, 'state',data.get('state'), 'records',len(data.get('results',[])),flush=True)
                    except Exception:pass
        t=threading.Thread(target=collect,daemon=True);t.start()
        try:return super()._exec_snippet(session,code,timeout)
        finally:done.set();t.join(timeout=20)
wd=Operator(VisibleRunner(),run_id=RUN,cap_units=CAP,margin_units=MARGIN,drive_mode=False,provisioning_window_sec=180)
wd.report['operator_decision']='User approved 5-unit operational risk; skip separately billable CPU VM and verify uploaded hashes on G1 itself. No training/G2. Checkpoints downloaded periodically; no Drive mount.'
rc=0
try:
    wd.gpu_g1()
    if not wd.report.get('gpu_release_confirmed') or wd.report.get('gpu_exec_failed') or not wd.report.get('within_cap') or wd.report.get('download_results_base.json_rc')!=0:rc=1
except BaseException as e:
    wd.report['aborted']=f'{type(e).__name__}: {e}';rc=1
finally:
    try:wd.report['operator_final_usage']=wd.usage()
    except Exception as e:wd.report['usage_error']=str(e)
    p=ROOT/f'OPERATOR_REPORT_{RUN}.json';p.write_text(json.dumps(wd.report,indent=2,ensure_ascii=False));print('FINAL_REPORT',p,flush=True)
    print(json.dumps(wd.report,indent=2,ensure_ascii=False),flush=True)
sys.exit(rc)
