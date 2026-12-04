"""The panel is split in browser modules (no build step): each one must import from core.js what it uses.

A name used but not imported only fails in the browser, on the page that uses it: catch it here.
"""

import re
from pathlib import Path

import pytest

FRONTEND = Path(__file__).parent.parent / "custom_components/homestead/frontend"
CORE_IMPORT = re.compile(r"const \{\n(.*?)\} = await import\(`\./core\.js\$\{[A-Za-z_.() ]+\}`\);", re.S)


def _ident(name: str) -> str:
    # The name on its own: not part of a longer word, not a property (x.name), but a spread (...name) is.
    return rf"(?<![\w$])(?<![^.]\.){re.escape(name)}(?![\w$])"


def _core_exports() -> list[str]:
    block = re.search(r"export \{\n(.*?)\};", (FRONTEND / "core.js").read_text(), re.S).group(1)
    return [line.strip().rstrip(",") for line in block.splitlines() if line.strip()]


def _modules() -> list[Path]:
    return sorted(p for p in FRONTEND.glob("*.js") if p.name != "core.js")


def test_core_exports_everything_it_declares() -> None:
    source = (FRONTEND / "core.js").read_text()
    declared = re.findall(r"^(?:async )?(?:function\*?|const|let|class) ([A-Za-z_$][\w$]*)", source, re.M)
    assert sorted(set(declared) - set(_core_exports())) == []


@pytest.mark.parametrize("module", _modules(), ids=lambda p: p.name)
def test_module_imports_what_it_uses(module: Path) -> None:
    source = module.read_text()
    match = CORE_IMPORT.search(source)
    imported = [line.strip().rstrip(",") for line in match.group(1).splitlines()] if match else []
    body = source[match.end() :] if match else source
    if module.name == "styles.js":
        # CSS text is full of words like "round" or "today": only ${…} in the templates count.
        body = " ".join(re.findall(r"\$\{([^}]*)\}", body))
        imported += re.findall(r"const \{ (\w+) \} = await import", source)
    used = [name for name in _core_exports() if re.search(_ident(name), body)]
    assert [name for name in used if name not in imported] == []


def test_panel_loads_every_module() -> None:
    main = (FRONTEND / "homestead-panel.js").read_text()
    for name in re.findall(r"import\(`\./([\w-]+\.js)\$\{V\}`\)", main):
        assert (FRONTEND / name).is_file(), name
