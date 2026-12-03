// Alle Tests laufen in der Zeitzone der Zielgruppe, unabhängig vom Rechner (z. B. CI in UTC).
// Muss vor dem Start der Test-Worker gesetzt werden; ein Umstellen in einzelnen Testdateien greift nicht zuverlässig.
module.exports = () => {
  process.env.TZ = 'Europe/Berlin';
};
