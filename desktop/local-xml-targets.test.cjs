const test = require("node:test");
const assert = require("node:assert/strict");
const { stationFolderNames, acceptXmlTargets } = require("./local-xml-targets.cjs");

test("folder names come from the station name, as online", () => {
  assert.deepEqual(stationFolderNames("Rádio Exemplo FM 99,1"), { full: "radioexemplofm991", candidate: "radioexemplofm" });
  assert.deepEqual(stationFolderNames("Estação Teste"), { full: "estacaoteste", candidate: "estacaoteste" });
  assert.equal(stationFolderNames("  ##  "), null);
});
test("accepts the short folder and its mirror of the same station", () => {
  assert.deepEqual(acceptXmlTargets("Rádio Exemplo FM 99,1", ["radioexemplofm", "radioexemplofm991"]), ["radioexemplofm", "radioexemplofm991"]);
  assert.deepEqual(acceptXmlTargets("Rádio Exemplo FM 99,1", ["radioexemplofm991"]), ["radioexemplofm991"]);
  assert.deepEqual(acceptXmlTargets("Estação Teste", ["estacaoteste", "estacaoteste"]), ["estacaoteste"]);
});
test("refuses folders of another station or paths", () => {
  assert.equal(acceptXmlTargets("Rádio Exemplo FM 99,1", ["outrafm"]), null);
  assert.equal(acceptXmlTargets("Rádio Exemplo FM 99,1", ["radioexemplofm", "..\\outra"]), null);
  assert.equal(acceptXmlTargets("Estação Teste", ["estacaoteste12"]), null);
  assert.equal(acceptXmlTargets("Rádio Exemplo FM 99,1", []), null);
  assert.equal(acceptXmlTargets(null, ["radioexemplofm"]), null);
});
