"""In schema OpenAPI ra stdout (frontend dùng để sinh kiểu TypeScript).

uv run python -m app.export_openapi > ../frontend/src/lib/api/openapi.json
"""

import json

from app.main import app

if __name__ == "__main__":
    print(json.dumps(app.openapi(), ensure_ascii=False, indent=2))
