import hashlib
for p in ['/content/guto_run/train_v4.py', '/content/guto_data/teacher_corpus_v2/sft_train81.jsonl', '/content/guto_data/teacher_corpus_v2/sft_dev14.jsonl', '/content/guto_data/teacher_corpus_v2/dpo_train.jsonl', '/content/guto_data/teacher_corpus_v2/split_manifest.json']:
    print(hashlib.sha256(open(p,'rb').read()).hexdigest(), p)
