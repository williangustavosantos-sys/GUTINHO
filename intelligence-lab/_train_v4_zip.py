import os, shutil
_a = '/content/guto_run/runs/g1-char-e4b-v5pilot-01/adapter_sft'
_m = '/content/guto_run/runs/g1-char-e4b-v5pilot-01/checkpoint_manifest.json'
_files = [f for f in os.listdir(_a) if os.path.isfile(os.path.join(_a, f))] if os.path.isdir(_a) else []
print('ADAPTER_FILES', _files)
if not _files or not os.path.exists(_m):
    print('ZIP_FAIL adapter_vazio_ou_manifest_ausente')
    raise SystemExit(1)
shutil.make_archive('/content/guto_run/adapter_sft', 'zip', '/content/guto_run/runs/g1-char-e4b-v5pilot-01', 'adapter_sft')
print('ZIP_OK')
