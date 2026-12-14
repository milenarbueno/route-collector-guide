#!/usr/bin/env bash
set -eu
raiz="$(git rev-parse --show-toplevel)"
printf '#!/usr/bin/env bash\nexec "%s/ferramentas/checar_privado.sh"\n' "$raiz" > "$raiz/.git/hooks/pre-commit"
chmod +x "$raiz/.git/hooks/pre-commit" "$raiz/ferramentas/checar_privado.sh"
echo "Verificação antes de cada commit instalada."
