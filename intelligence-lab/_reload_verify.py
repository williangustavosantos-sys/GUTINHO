import hashlib
for p in ['/content/guto_run/reload_script.py', '/content/guto_run/wrapper.py', '/content/guto_run/adapter_sft.zip', '/content/guto_data/dev14_cases.json', '/content/guto_data/eval_sft_short.json']:
    print(hashlib.sha256(open(p,'rb').read()).hexdigest(), p)
