"""Cria o backend/.env a partir do .env.example, já com uma SECRET_KEY aleatória.

Uso, de dentro da pasta backend/:

    python scripts/create_env.py

Não sobrescreve um .env que já existe. Funciona no Windows, Linux e macOS
e usa só a biblioteca padrão do Python.
"""

import secrets
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
EXAMPLE = BACKEND_DIR / ".env.example"
TARGET = BACKEND_DIR / ".env"


def main() -> int:
    if TARGET.exists():
        print(f"{TARGET} já existe; nada foi alterado.")
        return 0
    if not EXAMPLE.exists():
        print(f"Não encontrei {EXAMPLE}.", file=sys.stderr)
        return 1

    lines = []
    for line in EXAMPLE.read_text(encoding="utf-8").splitlines():
        if line.startswith("SECRET_KEY="):
            line = f"SECRET_KEY={secrets.token_urlsafe(48)}"
        lines.append(line)

    TARGET.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Criado {TARGET} com uma SECRET_KEY aleatória.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
