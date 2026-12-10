import hashlib, os, zipfile
with zipfile.ZipFile('/content/guto_run/adapter_sft.zip') as z:
    z.extractall('/content/guto_run')
p = '/content/guto_run/adapter_sft/adapter_model.safetensors'
print('ADAPTER_SHA', hashlib.sha256(open(p,'rb').read()).hexdigest())
print('ADAPTER_FILES', sorted(os.listdir('/content/guto_run/adapter_sft')))
print('EXTRACT_OK')
