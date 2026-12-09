#!/bin/bash
set -o pipefail
cd "$HOME/Projects/guto-intelligence-lab" || exit 1
printf '\033]0;GUTO - instalar Colab MCP oficial\007'
/opt/homebrew/bin/uv tool install --from git+https://github.com/googlecolab/colab-mcp colab-mcp 2>&1 | tee COLAB_MCP_INSTALL_REAL_20261209.log
rc=${PIPESTATUS[0]}
printf '\nINSTALL_RC=%s\n' "$rc" | tee -a COLAB_MCP_INSTALL_REAL_20261209.log
/opt/homebrew/bin/uv tool list | grep -A1 '^colab-mcp' | tee -a COLAB_MCP_INSTALL_REAL_20261209.log
exit "$rc"
