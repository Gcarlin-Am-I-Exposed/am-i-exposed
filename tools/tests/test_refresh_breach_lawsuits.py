"""Tests for tools/refresh-breach-lawsuits.py. The module's filename has a
hyphen, so it is loaded by path rather than imported. Runnable two ways:
  python3 tools/tests/test_refresh_breach_lawsuits.py   (standalone, no pytest)
  pytest tools/tests/test_refresh_breach_lawsuits.py

The fixture classaction-abc-supply.html is a real classaction.org case page.
Each assertion pins a field against what that page actually states, so a change
to the parser that stops reading the page correctly fails here instead of
publishing a wrong page to a live money site.
"""
import importlib.util
import os

_HERE = os.path.dirname(__file__)
_spec = importlib.util.spec_from_file_location(
    "refresh_breach_lawsuits",
    os.path.join(_HERE, "..", "refresh-breach-lawsuits.py"))
rbl = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(rbl)

_FIXTURE = os.path.join(_HERE, "fixtures", "classaction-abc-supply.html")
_HTML = open(_FIXTURE, encoding="utf-8").read()


def test_index_slug_extraction_keeps_order_and_dedupes():
    h = ('<a href="/data-breach-lawsuits/aarp-november-2026">x</a>'
         '<a href="/data-breach-lawsuits/accenture-december-2026">y</a>'
         '<a href="/data-breach-lawsuits/aarp-november-2026">dup</a>'
         '<a href="/data-breach-lawsuits/">index</a>')
    assert rbl.slugs_del_indice(h) == [
        "aarp-november-2026", "accenture-december-2026"]


def test_company_name_from_title():
    assert rbl.empresa_de_titulo(_HTML) == "ABC Supply"


def test_date_from_slug_and_from_jsonld():
    assert rbl.fecha_de_slug("abc-supply-august-2026") == ("August 2026", 2026)
    assert rbl.fecha_de_slug("no-month-here") == (None, None)
    assert rbl.publicado_de_html(_HTML) == "August 7, 2026"


def test_page_is_detected_as_an_open_investigation():
    assert rbl.es_investigacion(_HTML) is True
    assert rbl.es_investigacion("<p>A finalized settlement fund of $5M.</p>") is False


def test_data_types_come_only_from_the_breach_sentence():
    datos = rbl.datos_de_html(_HTML)
    # The page states: "...impacted Social Security numbers and driver's licenses."
    assert "Social Security Number" in datos
    assert any("Driver's License" in d for d in datos)
    # Nothing it does not state:
    assert "Passport Number" not in datos


def test_affected_count_is_none_when_page_does_not_state_one():
    # ABC Supply's page gives no count; we must not invent one.
    assert rbl.afectados_de_html(_HTML) is None


def test_affected_count_read_when_clearly_stated():
    assert rbl.afectados_de_html(
        "The breach affected approximately 23,517 individuals nationwide.") == 23517


def test_nombre_limpio_rejects_headlines_and_short_names():
    assert rbl.nombre_limpio("Judge Denies Yahoo Settlement") is None
    assert rbl.nombre_limpio("AB") is None
    assert rbl.nombre_limpio("ABC Supply") == "Abc Supply"


def test_full_parse_produces_a_publishable_record():
    reg, motivo = rbl.parsear_caso("abc-supply-august-2026", _HTML)
    assert motivo is None, motivo
    assert reg["empresa"] == "ABC Supply"
    assert reg["url"] == "https://www.classaction.org/data-breach-lawsuits/abc-supply-august-2026"
    assert reg["estado_caso"] == "investigacion abierta"
    assert reg["fecha"] == "August 2026" and reg["anio"] == 2026
    assert reg["publicado"] == "August 7, 2026"
    assert reg["nacional"] is True
    assert reg["afectados"] is None
    assert "Social Security Number" in reg["datos"]
    assert len(reg["desc"]) >= 40
    # Every field the catalogue schema expects is present.
    for k in ("slug", "empresa", "url", "fecha", "anio", "publicado",
              "estado_caso", "datos", "nacional", "desc"):
        assert k in reg


def test_non_investigation_page_is_rejected_not_guessed():
    reg, motivo = rbl.parsear_caso(
        "x-2026", "<title>X Data Breach</title><p>Settlement approved.</p>")
    assert reg is None
    assert "investigaci" in motivo


def _run_standalone():
    fns = [v for k, v in sorted(globals().items())
           if k.startswith("test_") and callable(v)]
    for fn in fns:
        fn()
        print(f"ok  {fn.__name__}")
    print(f"\n{len(fns)} passed")


if __name__ == "__main__":
    _run_standalone()
