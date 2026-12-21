"""The fields each service accepts, for the fake Home Assistant of the browser tests (tests/panel).

The panel tests run against a fake HA that would take anything: #97 (a new planned planting refused
with "not a valid option at 'status'") went through. The fake now refuses, like HA, a field a service
does not know and a null where the field takes none. Regenerate after changing a schema:
``python tests/test_service_fields.py``.
"""

import json
import re
from pathlib import Path

from custom_components.homestead import services

FILE = Path(__file__).parent / "panel" / "service_fields.json"


def _fields(schema):
    if hasattr(schema, "validators"):  # vol.All / vol.Any
        for validator in schema.validators:
            found = _fields(validator)
            if found is not None:
                return found
        return None
    if hasattr(schema, "schema") and not isinstance(schema, dict):
        return _fields(schema.schema)
    if not isinstance(schema, dict):
        return None
    out = {}
    for key, validator in schema.items():
        try:
            (validator if callable(validator) else lambda v: v)(None)
            nullable = True
        except Exception:  # noqa: BLE001
            nullable = False
        out[str(key)] = nullable
    return dict(sorted(out.items()))


def service_fields() -> dict[str, dict[str, bool]]:
    """{service: {field: a null is accepted}} from the schemas the services are registered with."""
    source = Path(services.__file__).read_text()
    out = {}
    for name, schema in re.findall(r'\("(\w+)", \w+, (\w+_SCHEMA)', source):
        fields = _fields(getattr(services, schema))
        if fields is not None:
            out[name] = fields
    return dict(sorted(out.items()))


def test_service_fields_up_to_date() -> None:
    assert json.loads(FILE.read_text()) == service_fields(), "run: python tests/test_service_fields.py"


if __name__ == "__main__":
    FILE.write_text(json.dumps(service_fields(), indent=1) + "\n")
